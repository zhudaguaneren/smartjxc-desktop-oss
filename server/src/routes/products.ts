import { Router, Request, Response, NextFunction } from 'express';
import {
  Product,
  Category,
  PurchaseItem,
  SalesItem,
  SystemConfig,
  Supplier,
  ProductSupplier,
} from '../models';
import CustomerProductPrice from '../models/CustomerProductPrice';
import { authMiddleware, hasPermission, requirePermission } from '../middleware/auth';
import { logAction } from '../utils/logger';
import { normalizeProductProcurementSettings } from '../utils/productProcurementSettings';
import { buildCustomerPriceMap, mapProductsWithCustomerPrices } from '../utils/productPriceDisplay';
import {
  PRODUCT_MASTER_DATA_FIELDS,
  findProtectedMasterDataField,
  getProtectedMasterDataFieldMessage,
  pickMasterDataPayload,
  type ProductMasterDataPayload,
} from '../utils/masterDataPayload';
import { Op, fn, col } from 'sequelize';
import { query } from 'express-validator';
import { validateRequest } from '../middleware/validate';

const router = Router();
const requireProductsView = requirePermission('products:view');

type ProductWhere = Record<string | symbol, unknown>;
type ProductPlain = ReturnType<Product['toJSON']>;
type SupplierAliasPayload = {
  supplierId: number;
  aliasName: string | null;
  supplierProductCode: string | null;
};
type ProductSupplierView = {
  id: number | string;
  name: string;
  aliasName?: string | null;
  supplierProductCode?: string | null;
};
type ProductWithSupplierAliases = ProductPlain & {
  suppliers?: ProductSupplierView[];
};

const normalizeSupplierAliasText = (value: unknown): string | null => {
  if (value === null || value === undefined) {
    return null;
  }

  const normalized = String(value).trim();
  return normalized ? normalized : null;
};

const normalizeSupplierAliases = (value: unknown): SupplierAliasPayload[] | null | undefined => {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value)) {
    return null;
  }

  const normalizedAliases: SupplierAliasPayload[] = [];

  value.forEach((item) => {
    const supplierId = Number((item as { supplierId?: unknown })?.supplierId);
    if (!Number.isInteger(supplierId) || supplierId <= 0) {
      return;
    }

    normalizedAliases.push({
      supplierId,
      aliasName: normalizeSupplierAliasText((item as { aliasName?: unknown })?.aliasName),
      supplierProductCode: normalizeSupplierAliasText(
        (item as { supplierProductCode?: unknown })?.supplierProductCode,
      ),
    });
  });

  return normalizedAliases;
};

const mapProductSuppliersWithAliasFields = async (product: Product) => {
  const plainProduct = product.toJSON() as ProductWithSupplierAliases;
  const suppliers = Array.isArray(plainProduct.suppliers) ? plainProduct.suppliers : [];
  const supplierIds = suppliers
    .map((supplier) => Number(supplier.id))
    .filter((supplierId) => Number.isInteger(supplierId) && supplierId > 0);

  if (!supplierIds.length) {
    return plainProduct;
  }

  const bindingRows = await ProductSupplier.findAll({
    where: {
      productId: Number(product.id),
      supplierId: { [Op.in]: supplierIds },
    },
    attributes: ['supplierId', 'aliasName', 'supplierProductCode'],
  });

  const bindingMap = new Map(
    bindingRows.map((row) => [
      Number(row.supplierId),
      {
        aliasName: row.aliasName || null,
        supplierProductCode: row.supplierProductCode || null,
      },
    ]),
  );

  return {
    ...plainProduct,
    suppliers: suppliers.map((supplier) => ({
      ...supplier,
      aliasName: bindingMap.get(Number(supplier.id))?.aliasName || null,
      supplierProductCode: bindingMap.get(Number(supplier.id))?.supplierProductCode || null,
    })),
  };
};

// 获取商品列表
router.get(
  '/',
  authMiddleware,
  requirePermission('products:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page = 1, pageSize = 10, keyword, categoryId, status } = req.query;
      const offset = (Number(page) - 1) * Number(pageSize);

      const where: ProductWhere = {};
      if (keyword) {
        where[Op.or] = [
          { name: { [Op.like]: `%${keyword}%` } },
          { code: { [Op.like]: `%${keyword}%` } },
        ];
      }
      if (categoryId) where.categoryId = categoryId;
      if (status !== undefined) where.status = status;

      const { count, rows } = await Product.findAndCountAll({
        where,
        include: [
          { model: Category, as: 'category' },
          { model: Supplier, as: 'defaultSupplier', attributes: ['id', 'name'] },
        ],
        offset,
        limit: Number(pageSize),
        order: [['createdAt', 'DESC']],
      });

      res.json({
        success: true,
        data: {
          list: rows,
          total: count,
          page: Number(page),
          pageSize: Number(pageSize),
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// 获取所有商品(下拉选择用)
router.get(
  '/all',
  authMiddleware,
  requireProductsView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { customerId } = req.query;
      const canViewCustomerPrices = req.user?.role
        ? hasPermission(req.user.role, 'customers:price', req.user.permissions)
        : false;
      const products = await Product.findAll({
        where: { status: 1 },
        include: [
          { model: Supplier, as: 'defaultSupplier', attributes: ['id', 'name'] },
          {
            model: Supplier,
            as: 'suppliers',
            attributes: ['id', 'name'],
            through: { attributes: [] },
          },
        ],
        order: [['name', 'ASC']],
      });

      // 如果传入了 customerId，查询客户专属价格
      let customerPriceMap: Record<number, number> = {};
      if (customerId && canViewCustomerPrices) {
        const customerPrices = await CustomerProductPrice.findAll({
          where: {
            customerId: Number(customerId),
            productId: { [Op.in]: products.map((p) => p.id) },
          },
          attributes: ['productId', 'price'],
        });
        customerPriceMap = buildCustomerPriceMap(customerPrices);
      }

      // 合并价格信息
      const result = mapProductsWithCustomerPrices(products, customerId, customerPriceMap);

      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },
);

// 搜索商品(用于选择器)
router.get(
  '/search',
  authMiddleware,
  requireProductsView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { keyword, customerId } = req.query;
      const canViewCustomerPrices = req.user?.role
        ? hasPermission(req.user.role, 'customers:price', req.user.permissions)
        : false;

      const products = await Product.findAll({
        where: {
          status: 1,
          [Op.or]: [
            { name: { [Op.like]: `%${keyword || ''}%` } },
            { code: { [Op.like]: `%${keyword || ''}%` } },
          ],
        },
        include: [
          { model: Supplier, as: 'defaultSupplier', attributes: ['id', 'name'] },
          {
            model: Supplier,
            as: 'suppliers',
            attributes: ['id', 'name'],
            through: { attributes: [] },
          },
        ],
        limit: 20,
      });

      // 如果传入了 customerId，查询客户专属价格
      let customerPriceMap: Record<number, number> = {};
      if (customerId && canViewCustomerPrices) {
        const customerPrices = await CustomerProductPrice.findAll({
          where: {
            customerId: Number(customerId),
            productId: { [Op.in]: products.map((p) => p.id) },
          },
          attributes: ['productId', 'price'],
        });
        customerPriceMap = buildCustomerPriceMap(customerPrices);
      }

      // 合并价格信息
      const result = mapProductsWithCustomerPrices(products, customerId, customerPriceMap);

      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },
);

// 按已选商品取价，避免选择器的 20 条搜索上限遗漏订单明细。
router.get(
  '/by-ids',
  authMiddleware,
  requireProductsView,
  query('ids')
    .isString()
    .bail()
    .custom((value: string) => {
      const ids = value.split(',');
      return (
        ids.length <= 100 &&
        ids.every((id) => /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)))
      );
    })
    .withMessage('商品 ID 必须为逗号分隔的正整数，每批最多 100 个'),
  query('customerId')
    .optional()
    .isString()
    .bail()
    .isInt({ min: 1, max: Number.MAX_SAFE_INTEGER })
    .withMessage('客户 ID 必须为正整数'),
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ids = [...new Set(String(req.query.ids).split(',').map(Number))];
      const products = await Product.findAll({
        attributes: ['id', 'salePrice'],
        where: { id: { [Op.in]: ids }, status: 1 },
      });
      const foundIds = new Set(products.map((product) => Number(product.id)));
      const missingIds = ids.filter((id) => !foundIds.has(id));
      if (missingIds.length > 0) {
        res.status(409).json({
          success: false,
          message: `以下商品不存在或已停用，请移除后重试：${missingIds.join('、')}`,
        });
        return;
      }
      const customerId = req.query.customerId ? Number(req.query.customerId) : undefined;
      const canViewCustomerPrices = req.user?.role
        ? hasPermission(req.user.role, 'customers:price', req.user.permissions)
        : false;
      const prices =
        customerId && canViewCustomerPrices
          ? await CustomerProductPrice.findAll({
              where: { customerId, productId: { [Op.in]: ids } },
              attributes: ['productId', 'price'],
            })
          : [];
      const priceMap = new Map(
        prices.map((price) => [Number(price.productId), Number(price.price)]),
      );
      const data = products.map((product) => {
        const customerPrice = priceMap.get(Number(product.id));
        return {
          id: product.id,
          salePrice: product.salePrice,
          ...(customerPrice !== undefined ? { customerPrice } : {}),
          effectivePrice: customerPrice !== undefined ? customerPrice : Number(product.salePrice),
        };
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

// 生成商品编码
const generateProductCode = async (): Promise<string> => {
  // 从系统设置获取前缀
  const prefixConfig = await SystemConfig.findOne({
    where: { configKey: 'code_prefix_product' },
  });
  const prefix = prefixConfig?.configValue || 'SP';

  // 查找使用该前缀的最大编号
  const lastProduct = await Product.findOne({
    where: {
      code: {
        [Op.like]: `${prefix}%`,
      },
    },
    // 按长度降序，然后按编码降序，确保能找到数值最大的编码（避免 SP10000 排在 SP9999 之前的问题）
    order: [
      [fn('LENGTH', col('code')), 'DESC'],
      ['code', 'DESC'],
    ],
  });

  let nextNumber = 1;
  if (lastProduct && lastProduct.code) {
    // 提取编号部分
    const regex = new RegExp(`^${prefix}(\\d+)$`);
    const match = lastProduct.code.match(regex);
    if (match) {
      nextNumber = parseInt(match[1], 10) + 1;
    }
  }

  // 生成新编码，格式：SP000001, SP000002, ... (6位数字)
  return `${prefix}${nextNumber.toString().padStart(6, '0')}`;
};

// 获取下一个商品编码（用于前端预览）
router.get(
  '/next-code',
  authMiddleware,
  requirePermission('products:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const code = await generateProductCode();
      res.json({ success: true, data: { code } });
    } catch (error) {
      next(error);
    }
  },
);

// 获取商品详情
router.get(
  '/:id',
  authMiddleware,
  requireProductsView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const product = await Product.findByPk(req.params.id, {
        include: [
          { model: Category, as: 'category' },
          { model: Supplier, as: 'defaultSupplier', attributes: ['id', 'name'] },
          {
            model: Supplier,
            as: 'suppliers',
            attributes: ['id', 'name'],
            through: { attributes: [] },
          },
        ],
      });

      if (!product) {
        return res.status(404).json({ success: false, message: '商品不存在' });
      }

      const mappedProduct = await mapProductSuppliersWithAliasFields(product);

      res.json({ success: true, data: mappedProduct });
    } catch (error) {
      next(error);
    }
  },
);

// 创建商品
router.post(
  '/',
  authMiddleware,
  requirePermission('products:create'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const protectedField = findProtectedMasterDataField(req.body);
      if (protectedField) {
        return res.status(400).json({
          success: false,
          message: getProtectedMasterDataFieldMessage(protectedField),
        });
      }

      const productPayload = pickMasterDataPayload<ProductMasterDataPayload>(
        req.body,
        PRODUCT_MASTER_DATA_FIELDS,
      );

      // 自动生成商品编码
      const code = await generateProductCode();
      const productData = {
        ...productPayload,
        ...normalizeProductProcurementSettings(productPayload, { fillDefaults: true }),
        code,
      };

      const product = await Product.create(
        productData as typeof productData & {
          name: string;
          costPrice: number;
          salePrice: number;
        },
      );

      // Log creation
      await logAction(
        req.user?.userId,
        req.user?.username,
        '商品管理',
        '创建商品',
        `创建商品 ${product.name} (编码: ${product.code})`,
        req.ip,
      );

      res.json({ success: true, data: product, message: '创建成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 更新商品
router.put(
  '/:id',
  authMiddleware,
  requirePermission('products:edit'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const protectedField = findProtectedMasterDataField(req.body);
      if (protectedField) {
        return res.status(400).json({
          success: false,
          message: getProtectedMasterDataFieldMessage(protectedField),
        });
      }

      const product = await Product.findByPk(req.params.id);
      if (!product) {
        return res.status(404).json({ success: false, message: '商品不存在' });
      }

      const normalizedSupplierAliases = normalizeSupplierAliases(req.body?.supplierAliases);
      if (normalizedSupplierAliases === null) {
        return res.status(400).json({ success: false, message: '无效的供应商别名列表' });
      }

      let boundRows: ProductSupplier[] = [];
      if (normalizedSupplierAliases !== undefined) {
        boundRows = await ProductSupplier.findAll({
          where: { productId: product.id },
          attributes: ['id', 'supplierId', 'aliasName', 'supplierProductCode', 'productId'],
        });

        const boundSupplierIds = new Set(boundRows.map((row) => Number(row.supplierId)));
        const invalidSupplierIds = normalizedSupplierAliases
          .map((item) => item.supplierId)
          .filter((supplierId) => !boundSupplierIds.has(supplierId));

        if (invalidSupplierIds.length > 0) {
          return res.status(400).json({
            success: false,
            message: '存在未绑定该商品的供应商，无法维护别名',
          });
        }
      }

      const productPayload = pickMasterDataPayload<ProductMasterDataPayload>(
        req.body,
        PRODUCT_MASTER_DATA_FIELDS,
      );
      const updateData = {
        ...productPayload,
        ...normalizeProductProcurementSettings(productPayload),
      };

      await product.update(updateData);

      if (normalizedSupplierAliases !== undefined) {
        const bindingMap = new Map(boundRows.map((row) => [Number(row.supplierId), row]));

        for (const aliasItem of normalizedSupplierAliases) {
          const binding = bindingMap.get(aliasItem.supplierId);
          if (!binding) {
            continue;
          }

          await binding.update({
            aliasName: aliasItem.aliasName,
            supplierProductCode: aliasItem.supplierProductCode,
          });
        }
      }

      // Log update
      await logAction(
        req.user?.userId,
        req.user?.username,
        '商品管理',
        '更新商品',
        `更新商品 ${product.name} (编码: ${product.code})`,
        req.ip,
        product.id.toString(),
      );

      res.json({ success: true, data: product, message: '更新成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 删除商品
router.delete(
  '/:id',
  authMiddleware,
  requirePermission('products:delete'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const product = await Product.findByPk(req.params.id);
      if (!product) {
        return res.status(404).json({ success: false, message: '商品不存在' });
      }

      // 检查是否被采购单引用
      const purchaseItemCount = await PurchaseItem.count({
        where: { productId: product.id },
      });
      if (purchaseItemCount > 0) {
        return res.status(400).json({
          success: false,
          message: '该商品已被采购单引用，无法删除',
        });
      }

      // 检查是否被销售单引用
      const salesItemCount = await SalesItem.count({
        where: { productId: product.id },
      });
      if (salesItemCount > 0) {
        return res.status(400).json({
          success: false,
          message: '该商品已被销售单引用，无法删除',
        });
      }

      await product.destroy();

      // Log deletion
      await logAction(
        req.user?.userId,
        req.user?.username,
        '商品管理',
        '删除商品',
        `删除商品 ${product.name} (编码: ${product.code})`,
        req.ip,
        product.id.toString(),
      );

      res.json({ success: true, message: '删除成功' });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
