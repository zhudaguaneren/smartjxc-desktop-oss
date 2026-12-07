import { NextFunction, Request, Response, Router } from 'express';
import { Op, cast, fn, col, literal, type Order, type Transaction } from 'sequelize';
import Decimal from 'decimal.js';
import { body } from 'express-validator';
import Product from '../models/Product';
import Category from '../models/Category';
import StockLog from '../models/StockLog';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import {
  emptyStockWarningSummary,
  readStandaloneSqliteStockTotals,
  readStockSummary,
  readStockWarningSummary,
} from '../services/stockSummaryQueryService';
import { InventoryService } from '../services/InventoryService';
import { validateRequest } from '../middleware/validate';
import {
  parseStockWarningSettings,
  readStockWarningSettings,
  saveStockWarningSettings,
} from '../services/stockWarningSettings';
import { listStockAdjustments } from '../services/stockAdjustmentQueryService';
import { normalizeStockAdjustmentKey } from '../services/stockAdjustmentRules';

const router = Router();
const inventoryService = new InventoryService();
import { authMiddleware, requirePermission } from '../middleware/auth';

type QueryWhere = Record<string | symbol, unknown>;

type StockDistributionRow = {
  categoryName?: string | null;
  stockQty?: string | number | null;
  stockValue?: string | number | null;
};

const toSafeNumber = (value: unknown): number => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
};

const toIsoString = (value: unknown): string => {
  if (value instanceof Date) {
    return value.toISOString();
  }

  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString();
    }
  }

  return new Date(0).toISOString();
};

type AdjustmentProductSnapshot = {
  id: number;
  code: string;
  name: string;
  costPrice: string | null;
};

type AdjustmentLogLike = {
  id: number;
  refId?: number | null;
  refType?: string | null;
  quantity: number | string;
  beforeQty: number | string;
  afterQty: number | string;
  remark?: string | null;
  createdAt?: Date | string | null;
  productId?: number;
  product?: unknown;
  costPriceSnapshot?: string | null;
  amountSnapshot?: string | null;
};

type AdjustmentRecordType = 'profit' | 'loss' | 'damage';

type StockAdjustmentItem = {
  id: number;
  product: AdjustmentProductSnapshot;
  adjustQty: number;
  beforeQty: number;
  afterQty: number;
  reason: string;
  costPrice: string | null;
  amount: string | null;
};

type StockAdjustmentDetail = {
  id: number;
  adjustNo: string;
  type: AdjustmentRecordType;
  totalQty: number;
  totalAmount: string | null;
  amountStatus: 'recorded' | 'unavailable';
  status: 'confirmed';
  remark: string;
  createdAt: string;
  items: StockAdjustmentItem[];
  createdAtMs: number;
};

const buildAdjustNo = (batchId: number): string => `ADJ${batchId}`;
const adjustmentRefTypes = ['adjust', 'adjust:profit', 'adjust:loss', 'adjust:damage'] as const;

const normalizeAdjustmentProduct = (value: unknown): AdjustmentProductSnapshot => {
  if (
    value &&
    typeof value === 'object' &&
    'toJSON' in value &&
    typeof value.toJSON === 'function'
  ) {
    return normalizeAdjustmentProduct(value.toJSON());
  }

  const product = value as Record<string, unknown> | null;
  return {
    id: toSafeNumber(product?.id),
    code: String(product?.code ?? ''),
    name: String(product?.name ?? ''),
    costPrice: null,
  };
};

const getAdjustmentTypeFromLog = (log: AdjustmentLogLike): AdjustmentRecordType => {
  if (log.refType === 'adjust:profit') return 'profit';
  if (log.refType === 'adjust:damage') return 'damage';
  if (log.refType === 'adjust:loss') return 'loss';
  return toSafeNumber(log.quantity) >= 0 ? 'profit' : 'loss';
};

const buildAdjustmentWhere = (extraWhere: QueryWhere = {}): QueryWhere => ({
  type: 'adjust',
  refType: { [Op.in]: adjustmentRefTypes },
  ...extraWhere,
});

const getAdjustmentBatchId = (log: AdjustmentLogLike): number => {
  const refId = toSafeNumber(log.refId);
  return refId > 0 ? refId : toSafeNumber(log.id);
};

const buildStockAdjustmentDetails = (logs: AdjustmentLogLike[]): StockAdjustmentDetail[] => {
  const batches = new Map<number, StockAdjustmentDetail>();

  for (const log of logs) {
    const batchId = getAdjustmentBatchId(log);
    const createdAt = toIsoString(log.createdAt);
    const createdAtMs = new Date(createdAt).getTime();
    const product = normalizeAdjustmentProduct(log.product);
    const adjustQty = toSafeNumber(log.quantity);
    const hasSnapshot = log.costPriceSnapshot != null && log.amountSnapshot != null;
    const costPrice = hasSnapshot ? new Decimal(log.costPriceSnapshot!).toFixed(2) : null;
    const lineAmount = hasSnapshot ? new Decimal(log.amountSnapshot!) : null;
    product.costPrice = costPrice;
    const item: StockAdjustmentItem = {
      id: log.id,
      product: {
        ...product,
        id: product.id || toSafeNumber(log.productId),
      },
      adjustQty,
      beforeQty: toSafeNumber(log.beforeQty),
      afterQty: toSafeNumber(log.afterQty),
      reason: String(log.remark ?? ''),
      costPrice,
      amount: lineAmount?.toFixed(2) ?? null,
    };

    const existing = batches.get(batchId);
    if (!existing) {
      batches.set(batchId, {
        id: batchId,
        adjustNo: buildAdjustNo(batchId),
        type: getAdjustmentTypeFromLog(log),
        totalQty: Math.abs(adjustQty),
        totalAmount: lineAmount?.toFixed(2) ?? null,
        amountStatus: hasSnapshot ? 'recorded' : 'unavailable',
        status: 'confirmed',
        remark: String(log.remark ?? ''),
        createdAt,
        items: [item],
        createdAtMs,
      });
      continue;
    }

    existing.totalQty += Math.abs(adjustQty);
    existing.totalAmount =
      existing.totalAmount !== null && lineAmount !== null
        ? new Decimal(existing.totalAmount).plus(lineAmount).toFixed(2)
        : null;
    if (!hasSnapshot) existing.amountStatus = 'unavailable';
    existing.items.push(item);
    if (!existing.remark && item.reason) {
      existing.remark = item.reason;
    }
    if (createdAtMs > existing.createdAtMs) {
      existing.createdAt = createdAt;
      existing.createdAtMs = createdAtMs;
    }
  }

  return Array.from(batches.values()).sort((left, right) => right.createdAtMs - left.createdAtMs);
};

// 查询与导出共享筛选及排序，确保导出范围与界面一致。
const buildStockProductQuery = (query: Request['query']) => {
  const { keyword, categoryId, stockStatus, sortField, sortOrder } = query;
  const where: QueryWhere = { status: 1 };
  if (typeof keyword === 'string' && keyword) {
    where[Op.or] = [
      { code: { [Op.like]: `%${keyword}%` } },
      { name: { [Op.like]: `%${keyword}%` } },
    ];
  }
  if (typeof categoryId === 'string' && categoryId) where.categoryId = categoryId;
  if (stockStatus === 'zero') {
    where.stockQty = 0;
  } else if (stockStatus === 'warning') {
    where.stockQty = { [Op.gt]: 0 };
    where[Op.and] = literal('stock_qty <= min_stock');
  } else if (stockStatus === 'normal') {
    where[Op.and] = literal('stock_qty > min_stock');
  }
  const allowedSortFields = new Set(['stockQty', 'code', 'name', 'costPrice', 'minStock']);
  const field =
    typeof sortField === 'string' && allowedSortFields.has(sortField) ? sortField : 'stockQty';
  const direction =
    typeof sortOrder === 'string' && ['desc', 'DESC', 'descend'].includes(sortOrder)
      ? 'DESC'
      : 'ASC';
  const sqlite = getBoundStandaloneSqliteSequelize();
  const sort =
    sqlite && field === 'costPrice'
      ? cast(fn('REPLACE', col('Product.cost_price'), '.', ''), 'INTEGER')
      : field;
  const order: Order = sqlite
    ? [
        [sort, direction],
        ['id', 'ASC'],
      ]
    : [[sort, direction]];
  return { where, order };
};

// 库存查询
router.get(
  '/query',
  authMiddleware,
  requirePermission('stock:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page = 1, pageSize = 20 } = req.query;
      const offset = (Number(page) - 1) * Number(pageSize);
      const { where, order } = buildStockProductQuery(req.query);

      const list = async (transaction?: Transaction) => {
        const { count, rows } = await Product.findAndCountAll({
          where,
          include: [{ model: Category, as: 'category' }],
          offset,
          limit: Number(pageSize),
          order,
          transaction,
        });
        return { list: rows, total: count };
      };
      const sqlite = getBoundStandaloneSqliteSequelize();
      if (sqlite) {
        const data = await sqlite.transaction({ readOnly: true }, async (transaction) => ({
          ...(await list(transaction)),
          ...(await readStandaloneSqliteStockTotals(transaction)),
        }));
        res.json({ success: true, data });
        return;
      }

      const paged = await list();
      const summary = await readStockSummary();

      // 库存分布（按分类）
      const distribution = await Product.findAll({
        attributes: [
          [col('category.name'), 'categoryName'],
          [fn('SUM', col('stock_qty')), 'stockQty'],
          [fn('SUM', literal('stock_qty * cost_price')), 'stockValue'],
        ],
        include: [{ model: Category, as: 'category', attributes: [] }],
        where: { status: 1 },
        group: [col('Product.category_id')], // Use col('Product.category_id') to explicitly reference the product's categoryId
        raw: true,
      });

      res.json({
        success: true,
        data: {
          ...paged,
          summary,
          distribution: (distribution as StockDistributionRow[]).map((item) => ({
            categoryName: item.categoryName || '未分类',
            stockQty: Number(item.stockQty) || 0,
            stockValue: Number(item.stockValue) || 0,
          })),
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// 库存预警列表
router.get(
  '/warning/list',
  authMiddleware,
  requirePermission('stock:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page = 1, pageSize = 20, keyword, categoryId, level } = req.query;
      const offset = (Number(page) - 1) * Number(pageSize);

      const settings = await readStockWarningSettings();
      if (!settings.enableWarning) {
        res.json({
          success: true,
          data: { list: [], total: 0, summary: emptyStockWarningSummary() },
        });
        return;
      }

      // 阈值使用绑定参数，列表筛选与保存后的预警设置保持一致。
      const where: QueryWhere = {
        status: 1,
        [Op.or]: [
          { stockQty: { [Op.lte]: 0 } },
          literal('stock_qty * 100 <= min_stock * :warningLevel1'),
        ],
      };

      if (keyword) {
        const andClauses = (where[Op.and] as unknown[] | undefined) ?? [];
        andClauses.push({
          [Op.or]: [
            { code: { [Op.like]: `%${keyword}%` } },
            { name: { [Op.like]: `%${keyword}%` } },
          ],
        });
        where[Op.and] = andClauses;
      }
      if (categoryId) {
        where.categoryId = categoryId;
      }

      const summary = await readStockWarningSummary(where, settings);

      // 预警级别筛选
      if (level === 'critical') {
        where.stockQty = { [Op.lte]: 0 };
      } else if (level === 'severe') {
        where.stockQty = { [Op.gt]: 0 };
        const andClauses = (where[Op.and] as unknown[] | undefined) ?? [];
        andClauses.push(literal('stock_qty * 100 <= min_stock * :warningLevel2'));
        where[Op.and] = andClauses;
      } else if (level === 'warning') {
        const andClauses = (where[Op.and] as unknown[] | undefined) ?? [];
        andClauses.push(
          literal(
            'stock_qty > 0 AND stock_qty * 100 > min_stock * :warningLevel2 AND stock_qty * 100 <= min_stock * :warningLevel1',
          ),
        );
        where[Op.and] = andClauses;
      }

      const { count, rows } = await Product.findAndCountAll({
        where,
        include: [{ model: Category, as: 'category' }],
        offset,
        limit: Number(pageSize),
        order: [['stockQty', 'ASC']],
        replacements: {
          warningLevel1: settings.warningLevel1,
          warningLevel2: settings.warningLevel2,
        },
      });

      res.json({ success: true, data: { list: rows, total: count, summary } });
    } catch (error) {
      next(error);
    }
  },
);

// 读取预警设置，缺少持久化记录时使用共享默认值。
router.get(
  '/warning/settings',
  authMiddleware,
  requirePermission('stock:view'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await readStockWarningSettings() });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  '/warning/settings',
  authMiddleware,
  requirePermission('stock:adjust'),
  body().custom((value: unknown) => {
    parseStockWarningSettings(value);
    return true;
  }),
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await saveStockWarningSettings(req.body);
      res.json({ success: true, message: '设置保存成功', data });
    } catch (error) {
      next(error);
    }
  },
);

// 库存流水列表
router.get(
  '/logs',
  authMiddleware,
  requirePermission('stock:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const {
        page = 1,
        pageSize = 20,
        keyword,
        type,
        categoryId,
        productId,
        startDate,
        endDate,
      } = req.query;
      const offset = (Number(page) - 1) * Number(pageSize);

      const where: QueryWhere = {};
      if (type) where.type = type;
      if (productId) where.productId = productId;
      if (startDate || endDate) {
        const createdAt: QueryWhere = {};
        if (startDate) createdAt[Op.gte] = new Date(startDate as string);
        if (endDate) createdAt[Op.lte] = new Date((endDate as string) + ' 23:59:59');
        where.createdAt = createdAt;
      }

      // 商品关键字筛选
      const productWhere: QueryWhere = {};
      if (keyword) {
        productWhere[Op.or] = [
          { code: { [Op.like]: `%${keyword}%` } },
          { name: { [Op.like]: `%${keyword}%` } },
        ];
      }
      if (categoryId) {
        productWhere.categoryId = categoryId;
      }

      const { count, rows } = await StockLog.findAndCountAll({
        where,
        include: [
          {
            model: Product,
            as: 'product',
            where: Object.keys(productWhere).length > 0 ? productWhere : undefined,
            include: [{ model: Category, as: 'category' }],
          },
        ],
        offset,
        limit: Number(pageSize),
        order: [['createdAt', 'DESC']],
      });

      res.json({ success: true, data: { list: rows, total: count } });
    } catch (error) {
      next(error);
    }
  },
);

// 库存调整单列表
router.get(
  '/adjusts',
  authMiddleware,
  requirePermission('stock:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await listStockAdjustments(req.query);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  '/adjusts/:id',
  authMiddleware,
  requirePermission('stock:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const adjustmentId = Number(req.params.id);
      if (!Number.isInteger(adjustmentId) || adjustmentId <= 0) {
        return res.status(400).json({ success: false, message: '库存调整单 ID 无效' });
      }

      let logs = (await StockLog.findAll({
        where: buildAdjustmentWhere({ refId: adjustmentId }),
        include: [
          {
            model: Product,
            as: 'product',
            attributes: ['id', 'code', 'name'],
          },
        ],
        order: [
          ['createdAt', 'DESC'],
          ['id', 'DESC'],
        ],
      })) as unknown as AdjustmentLogLike[];

      if (logs.length === 0) {
        logs = (await StockLog.findAll({
          where: buildAdjustmentWhere({ id: adjustmentId }),
          include: [
            {
              model: Product,
              as: 'product',
              attributes: ['id', 'code', 'name'],
            },
          ],
          order: [
            ['createdAt', 'DESC'],
            ['id', 'DESC'],
          ],
        })) as unknown as AdjustmentLogLike[];
      }

      const [detail] = buildStockAdjustmentDetails(logs);
      if (!detail) {
        return res.status(404).json({ success: false, message: '库存调整历史不存在' });
      }

      const { createdAtMs, ...payload } = detail;
      void createdAtMs;

      res.json({
        success: true,
        data: payload,
      });
    } catch (error) {
      next(error);
    }
  },
);

// 创建库存调整单
router.post(
  '/adjusts',
  authMiddleware,
  requirePermission('stock:adjust'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { remark, items, type, idempotencyKey } = req.body ?? {};
      const requestKey = normalizeStockAdjustmentKey(idempotencyKey);
      const result = await inventoryService.adjustStockBatch({
        type,
        remark,
        items,
        operatorId: req.user!.userId,
        idempotencyKey: requestKey,
      });
      if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
      res.json({
        success: true,
        message: '库存调整成功',
        data: {
          id: result.batchRefId,
          adjustNo: buildAdjustNo(result.batchRefId),
          type: result.type,
          status: 'confirmed',
          totalQty: result.totalQty,
          totalAmount: result.totalAmount,
          amountStatus: result.amountStatus,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// 导出库存
router.get(
  '/export',
  authMiddleware,
  requirePermission('stock:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const products = await Product.findAll({
        ...buildStockProductQuery(req.query),
        include: [{ model: Category, as: 'category' }],
      });

      // 返回全部匹配记录，由前端复用已安装的 ExcelJS 生成工作簿。
      res.json({ success: true, data: products });
    } catch (error) {
      next(error);
    }
  },
);

// 导出库存流水
router.get(
  '/logs/export',
  authMiddleware,
  requirePermission('stock:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { type, productId, startDate, endDate } = req.query;

      const where: QueryWhere = {};
      if (type) where.type = type;
      if (productId) where.productId = productId;
      if (startDate || endDate) {
        const createdAt: QueryWhere = {};
        if (startDate) createdAt[Op.gte] = new Date(startDate as string);
        if (endDate) createdAt[Op.lte] = new Date((endDate as string) + ' 23:59:59');
        where.createdAt = createdAt;
      }

      const logs = await StockLog.findAll({
        where,
        include: [
          {
            model: Product,
            as: 'product',
            include: [{ model: Category, as: 'category' }],
          },
        ],
        order: [['createdAt', 'DESC']],
      });

      res.json({ success: true, data: logs });
    } catch (error) {
      next(error);
    }
  },
);

// 库存重算 - 根据采购入库和销售出库记录重新计算库存
router.post(
  '/recalculate',
  authMiddleware,
  requirePermission('stock:adjust'),
  (_req: Request, res: Response) =>
    res.status(409).json({
      success: false,
      message: '库存重算功能已停用，请使用只读对账报告核对库存差异',
    }),
);

export default router;
