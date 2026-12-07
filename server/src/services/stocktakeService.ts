import Decimal from 'decimal.js';
import { Op, QueryTypes, Transaction } from 'sequelize';
import sequelize from '../config/database';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import Stocktake from '../models/Stocktake';
import StocktakeItem from '../models/StocktakeItem';
import StockLog from '../models/StockLog';
import type { JwtPayload } from '../middleware/auth';
import type {
  CreateStocktakeInput,
  SaveStocktakeInput,
  StocktakeDto,
  StocktakeItemDto,
  StocktakeListResult,
  StocktakeStatus,
} from '../../../shared/contracts/stocktake.runtime';
import { badRequest, conflict, notFound } from '../utils/errors';
import { logActionStrict } from '../utils/logger';
import { lockProductsInTransactionOrder } from '../utils/transactionLockOrder';
import {
  assertStocktakeSnapshot,
  buildStocktakeAdjustment,
  MAX_STOCKTAKE_ITEMS,
  validateCountedQty,
} from './stocktakeRules';

const activeStatuses: StocktakeStatus[] = ['draft', 'pending'];
const transact = <T>(work: (transaction: Transaction) => Promise<T>) =>
  sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, work);
const iso = (value: Date | string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null;
const optionalAmount = (value: number | string | null | undefined): string | null =>
  value === null || value === undefined ? null : new Decimal(value).toFixed(2);

function toDto(row: Stocktake, items?: StocktakeItem[]): StocktakeDto {
  return {
    ...row.toJSON(),
    totalDifferenceQty: Number(row.totalDifferenceQty),
    totalDifferenceAmount: new Decimal(row.totalDifferenceAmount).toFixed(2),
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
    submittedAt: iso(row.submittedAt),
    approvedAt: iso(row.approvedAt),
    ...(items
      ? {
          items: items.map(
            (item): StocktakeItemDto => ({
              ...item.toJSON(),
              unitCost: optionalAmount(item.unitCost),
              differenceAmount: optionalAmount(item.differenceAmount),
              countedAt: iso(item.countedAt),
              createdAt: iso(item.createdAt)!,
              updatedAt: iso(item.updatedAt)!,
            }),
          ),
        }
      : {}),
  };
}

async function nextNumber(transaction: Transaction): Promise<string> {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const date = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const counterDate = `${date.year}-${date.month}-${date.day}`;
  const prefix = `PD${date.year}${date.month}${date.day}-`;
  const replacements = { orderType: 'stocktake', counterDate };
  const sqlite = getBoundStandaloneSqliteSequelize() === sequelize;
  const now = sqlite ? "strftime('%Y-%m-%d %H:%M:%f +00:00', 'now')" : 'NOW()';
  const insertConflict = sqlite
    ? 'ON CONFLICT (order_type, counter_date) DO NOTHING'
    : 'ON DUPLICATE KEY UPDATE current_counter = current_counter';
  await sequelize.query(
    `INSERT INTO order_counters (order_type, counter_date, current_counter, created_at, updated_at) VALUES (:orderType, :counterDate, 0, ${now}, ${now}) ${insertConflict}`,
    { replacements, transaction },
  );
  const [counter] = await sequelize.query<{ currentCounter: number }>(
    `SELECT current_counter AS currentCounter FROM order_counters WHERE order_type = :orderType AND counter_date = :counterDate${sqlite ? '' : ' FOR UPDATE'}`,
    { replacements, transaction, type: QueryTypes.SELECT },
  );
  const history = await Stocktake.findAll({
    where: { orderNo: { [Op.like]: `${prefix}%` } },
    attributes: ['orderNo'],
    transaction,
  });
  const current =
    Math.max(
      Number(counter.currentCounter),
      ...history.map((row) => Number(row.orderNo.slice(prefix.length)) || 0),
    ) + 1;
  if (!Number.isSafeInteger(current) || current > 2147483647)
    throw badRequest('盘点编号已达到上限');
  await sequelize.query(
    `UPDATE order_counters SET current_counter = :current, updated_at = ${now} WHERE order_type = :orderType AND counter_date = :counterDate`,
    { replacements: { ...replacements, current }, transaction },
  );
  return `${prefix}${String(current).padStart(3, '0')}`;
}

async function latestLogIds(
  productIds: number[],
  transaction: Transaction,
): Promise<Map<number, number>> {
  // 调用方先按商品编号取得库存行锁；一次分组查询保留净零往返流水检测。
  const logs = await sequelize.query<{ productId: number; latestLogId: number }>(
    'SELECT product_id AS productId, MAX(id) AS latestLogId FROM stock_logs WHERE product_id IN (:productIds) GROUP BY product_id',
    { replacements: { productIds }, transaction, type: QueryTypes.SELECT },
  );
  return new Map(logs.map((log) => [Number(log.productId), Number(log.latestLogId)]));
}

async function load(id: number, transaction: Transaction): Promise<Stocktake> {
  const row = await Stocktake.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!row) throw notFound('盘点单不存在');
  return row;
}

async function loadItems(id: number, transaction: Transaction): Promise<StocktakeItem[]> {
  return StocktakeItem.findAll({
    where: { stocktakeId: id },
    order: [['productId', 'ASC']],
    transaction,
  });
}

function checkVersion(row: Stocktake, version: number): void {
  if (row.version !== version)
    throw conflict('盘点单已被其他人更新，请刷新后重试', 'STOCKTAKE_VERSION_CONFLICT');
}

function checkStatus(row: Stocktake, allowed: StocktakeStatus[]): void {
  if (!allowed.includes(row.status))
    throw conflict('当前盘点状态不允许此操作', 'STOCKTAKE_INVALID_STATUS');
}

async function audit(
  transaction: Transaction,
  row: Stocktake,
  user: JwtPayload,
  action: string,
  detail?: unknown,
): Promise<void> {
  await logActionStrict(
    transaction,
    user.userId,
    user.username,
    '库存盘点',
    action,
    JSON.stringify({ orderNo: row.orderNo, version: row.version, detail }),
    undefined,
    String(row.id),
  );
}

export const stocktakeService = {
  async list(query: {
    page: number;
    pageSize: number;
    keyword?: string;
    status?: StocktakeStatus;
  }): Promise<StocktakeListResult> {
    const { count, rows } = await Stocktake.findAndCountAll({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.keyword
          ? {
              [Op.or]: [
                { orderNo: { [Op.like]: `%${query.keyword}%` } },
                { title: { [Op.like]: `%${query.keyword}%` } },
              ],
            }
          : {}),
      },
      order: [['id', 'DESC']],
      limit: query.pageSize,
      offset: (query.page - 1) * query.pageSize,
    });
    return {
      items: rows.map((row) => toDto(row)),
      total: count,
      page: query.page,
      pageSize: query.pageSize,
    };
  },

  async get(id: number): Promise<StocktakeDto> {
    return sequelize.transaction(async (transaction) => {
      const row = await Stocktake.findByPk(id, { transaction });
      if (!row) throw notFound('盘点单不存在');
      return toDto(row, await loadItems(id, transaction));
    });
  },

  async create(input: CreateStocktakeInput, user: JwtPayload): Promise<StocktakeDto> {
    if (
      !input.productIds.length ||
      input.productIds.length > MAX_STOCKTAKE_ITEMS ||
      new Set(input.productIds).size !== input.productIds.length
    )
      throw badRequest(`请选择不重复的盘点商品，每单最多${MAX_STOCKTAKE_ITEMS}项`);
    const id = await transact(async (transaction) => {
      const orderNo = await nextNumber(transaction);
      const products = await lockProductsInTransactionOrder(input.productIds, transaction);
      if (
        products.length !== input.productIds.length ||
        products.some((product) => product.status !== 1)
      )
        throw badRequest('盘点商品不存在或已停用');
      const overlap = await StocktakeItem.findOne({
        where: { productId: { [Op.in]: input.productIds } },
        include: [
          {
            model: Stocktake,
            as: 'stocktake',
            required: true,
            where: { status: { [Op.in]: activeStatuses } },
          },
        ],
        transaction,
      });
      if (overlap)
        throw conflict(
          `商品 ${overlap.productName} 已有进行中的盘点，请先完成或取消原盘点单`,
          'STOCKTAKE_PRODUCT_BUSY',
        );
      const row = await Stocktake.create(
        {
          orderNo,
          title: input.title.trim(),
          remark: input.remark?.trim() || null,
          createdBy: user.userId,
        },
        { transaction },
      );
      const snapshotLogIds = await latestLogIds(
        products.map((product) => product.id),
        transaction,
      );
      await StocktakeItem.bulkCreate(
        products.map((product) => ({
          stocktakeId: row.id,
          productId: product.id,
          productCode: product.code,
          productName: product.name,
          unit: product.unit || null,
          bookQty: product.stockQty,
          snapshotLogId: snapshotLogIds.get(product.id) || 0,
        })),
        { transaction, validate: true },
      );
      await audit(transaction, row, user, '创建盘点', { productIds: input.productIds });
      return row.id;
    });
    return this.get(id);
  },

  async save(id: number, input: SaveStocktakeInput, user: JwtPayload): Promise<StocktakeDto> {
    await transact(async (transaction) => {
      const row = await load(id, transaction);
      checkVersion(row, input.version);
      checkStatus(row, ['draft']);
      const items = await loadItems(id, transaction);
      if (
        input.items.length !== items.length ||
        new Set(input.items.map((item) => item.productId)).size !== items.length
      )
        throw badRequest('请完整提交盘点明细，且商品不得重复');
      const incoming = new Map(input.items.map((item) => [item.productId, item]));
      if (items.some((item) => !incoming.has(item.productId)))
        throw badRequest('盘点商品与原单不一致');
      const products = await lockProductsInTransactionOrder(
        items.map((item) => item.productId),
        transaction,
      );
      const byId = new Map(products.map((product) => [product.id, product]));
      const snapshotLogIds = await latestLogIds(
        items.map((item) => item.productId),
        transaction,
      );
      const changes: Array<{
        productId: number;
        countedQty: number | null;
        reason: string | null;
      }> = [];
      for (const item of items) {
        const update = incoming.get(item.productId)!;
        const countedQty = validateCountedQty(update.countedQty);
        const reason = update.reason?.trim() || null;
        if (item.countedQty === countedQty && item.reason === reason) continue;
        const product = byId.get(item.productId);
        if (!product) throw badRequest('盘点商品不存在');
        // 原计数不变时只补充差异原因，不改变已经确认的实盘时点。
        if (countedQty !== null && item.countedQty !== countedQty)
          assertStocktakeSnapshot(
            item.bookQty,
            item.snapshotLogId,
            product.stockQty,
            snapshotLogIds.get(product.id) || 0,
          );
        const countChanged = item.countedQty !== countedQty;
        await item.update(
          {
            countedQty,
            reason,
            ...(countChanged
              ? {
                  countedAt: countedQty === null ? null : new Date(),
                  countedBy: countedQty === null ? null : user.userId,
                }
              : {}),
          },
          { transaction },
        );
        changes.push({ productId: item.productId, countedQty, reason });
      }
      await row.update(
        {
          version: row.version + 1,
          ...(input.remark !== undefined ? { remark: input.remark.trim() || null } : {}),
        },
        { transaction },
      );
      // 单条日志 details 为 TEXT，分批保留完整明细，避免大量中文原因使合法录入回滚。
      const batches = Math.max(1, Math.ceil(changes.length / 10));
      for (let index = 0; index < batches; index += 1) {
        await audit(transaction, row, user, '保存实盘', {
          part: index + 1,
          totalParts: batches,
          remark: row.remark,
          items: changes.slice(index * 10, (index + 1) * 10),
        });
      }
    });
    return this.get(id);
  },

  async act(
    id: number,
    action: 'submit' | 'confirm' | 'reject' | 'cancel' | 'refresh',
    version: number,
    user: JwtPayload,
    reason?: string,
  ): Promise<StocktakeDto> {
    await transact(async (transaction) => {
      const row = await load(id, transaction);
      // 已确认单据的重试只返回原结果，不再次改库存或写流水。
      if (action === 'confirm' && row.status === 'confirmed') return;
      checkVersion(row, version);
      const items = await loadItems(id, transaction);
      if (action === 'submit') {
        checkStatus(row, ['draft']);
        if (!items.length || items.some((item) => item.countedQty === null || !item.countedAt))
          throw badRequest('请录入全部商品的实盘数量');
        if (items.some((item) => item.countedQty !== item.bookQty && !item.reason?.trim()))
          throw badRequest('盘盈盘亏商品必须填写差异原因');
        await row.update(
          {
            status: 'pending',
            version: row.version + 1,
            submittedBy: user.userId,
            submittedAt: new Date(),
            reviewRemark: null,
          },
          { transaction },
        );
      } else if (action === 'confirm') {
        checkStatus(row, ['pending']);
        const products = await lockProductsInTransactionOrder(
          items.map((item) => item.productId),
          transaction,
        );
        const byId = new Map(products.map((product) => [product.id, product]));
        const plans = items.map((item) => {
          const product = byId.get(item.productId);
          if (!product || item.countedQty === null || !item.countedAt)
            throw badRequest('盘点明细不完整，无法入账');
          if (item.countedQty !== item.bookQty && !item.reason?.trim())
            throw badRequest('盘点差异原因缺失');
          return {
            item,
            product,
            beforeQty: product.stockQty,
            ...buildStocktakeAdjustment(
              item.bookQty,
              item.countedQty,
              product.stockQty,
              product.costPrice,
            ),
          };
        });
        const totalQty = plans.reduce((sum, plan) => sum + plan.differenceQty, 0);
        const amount = plans.reduce((sum, plan) => sum.plus(plan.differenceAmount), new Decimal(0));
        if (Math.abs(totalQty) > 2147483647 || amount.abs().gte('10000000000000000'))
          throw badRequest('盘点差异合计超出允许范围，请拆分盘点');
        for (const plan of plans) {
          if (plan.differenceQty !== 0) {
            await plan.product.update({ stockQty: plan.afterQty }, { transaction });
            await StockLog.create(
              {
                productId: plan.product.id,
                userId: user.userId,
                type: 'adjust',
                quantity: plan.differenceQty,
                beforeQty: plan.beforeQty,
                afterQty: plan.afterQty,
                refType: 'stocktake',
                refId: row.id,
                remark: `${row.orderNo}：${plan.item.reason || '盘点差异'}`,
              },
              { transaction },
            );
          }
          await plan.item.update(
            {
              unitCost: plan.unitCost,
              differenceAmount: plan.differenceAmount,
              appliedBeforeQty: plan.beforeQty,
              appliedAfterQty: plan.afterQty,
            },
            { transaction },
          );
        }
        await row.update(
          {
            status: 'confirmed',
            version: row.version + 1,
            approvedBy: user.userId,
            approvedAt: new Date(),
            totalDifferenceQty: totalQty,
            totalDifferenceAmount: amount.toFixed(2),
          },
          { transaction },
        );
      } else if (action === 'refresh') {
        checkStatus(row, ['draft']);
        const products = await lockProductsInTransactionOrder(
          items.map((item) => item.productId),
          transaction,
        );
        const byId = new Map(products.map((product) => [product.id, product]));
        const snapshotLogIds = await latestLogIds(
          items.map((item) => item.productId),
          transaction,
        );
        for (const item of items) {
          const product = byId.get(item.productId);
          if (!product) throw badRequest('盘点商品不存在');
          await item.update(
            {
              bookQty: product.stockQty,
              snapshotLogId: snapshotLogIds.get(product.id) || 0,
              countedQty: null,
              countedBy: null,
              countedAt: null,
              reason: null,
            },
            { transaction },
          );
        }
        await row.update({ version: row.version + 1, reviewRemark: null }, { transaction });
      } else {
        if (!reason?.trim())
          throw badRequest(action === 'reject' ? '请填写驳回原因' : '请填写取消原因');
        checkStatus(row, action === 'reject' ? ['pending'] : activeStatuses);
        await row.update(
          {
            status: action === 'reject' ? 'draft' : 'cancelled',
            version: row.version + 1,
            reviewRemark: reason.trim(),
          },
          { transaction },
        );
      }
      await audit(
        transaction,
        row,
        user,
        {
          submit: '提交复核',
          confirm: '确认入账',
          reject: '驳回复盘',
          cancel: '取消盘点',
          refresh: '重取快照',
        }[action],
        { reason },
      );
    });
    return this.get(id);
  },
};
