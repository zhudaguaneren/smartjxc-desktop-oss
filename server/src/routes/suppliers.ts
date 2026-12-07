import { NextFunction, Request, Response, Router } from 'express';
import {
  Supplier,
  PurchaseOrder,
  Product,
  SystemConfig,
  Category,
  SupplierCategory,
  ProductSupplier,
} from '../models';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { logAction } from '../utils/logger';
import { Op, fn, col } from 'sequelize';
import {
  expandCategoryIdsWithChildren,
  getRemovedCategoryIds,
  normalizeCategoryIds,
} from './supplierCategorySync';
import {
  SUPPLIER_MASTER_DATA_FIELDS,
  findProtectedMasterDataField,
  getProtectedMasterDataFieldMessage,
  pickMasterDataPayload,
  type SupplierMasterDataPayload,
} from '../utils/masterDataPayload';

const router = Router();
const requireSuppliersView = requirePermission('suppliers:view');

type SupplierWhere = Record<string | symbol, unknown>;
type SupplierWithProducts = Supplier & {
  products?: Product[];
  setProducts?: (productIds: number[]) => Promise<void>;
};
const getCategoryIdsWithChildren = async (categoryIds: number[]): Promise<number[]> => {
  if (categoryIds.length === 0) {
    return [];
  }

  const childCategories = await Category.findAll({
    where: { parentId: categoryIds },
    attributes: ['id'],
  });

  return expandCategoryIdsWithChildren(categoryIds, childCategories);
};

const removeProductsByCategoryIds = async (
  supplierId: number,
  categoryIds: number[],
): Promise<void> => {
  if (categoryIds.length === 0) {
    return;
  }

  const expandedCategoryIds = await getCategoryIdsWithChildren(categoryIds);
  if (expandedCategoryIds.length === 0) {
    return;
  }

  const removedProducts = await Product.findAll({
    where: { categoryId: expandedCategoryIds },
    attributes: ['id'],
  });

  if (removedProducts.length === 0) {
    return;
  }

  await ProductSupplier.destroy({
    where: {
      supplierId,
      productId: removedProducts.map((product) => product.id),
    },
  });
};

const replaceSupplierCategoryBindings = async (
  supplierId: number,
  nextCategoryIds: number[],
): Promise<void> => {
  const oldBindings = await SupplierCategory.findAll({
    where: { supplierId },
  });
  const oldCategoryIds = oldBindings.map((binding) => binding.categoryId);
  const removedCategoryIds = getRemovedCategoryIds(oldCategoryIds, nextCategoryIds);

  await SupplierCategory.destroy({ where: { supplierId } });

  if (nextCategoryIds.length > 0) {
    await SupplierCategory.bulkCreate(
      nextCategoryIds.map((categoryId) => ({
        supplierId,
        categoryId,
      })),
    );
  }

  await removeProductsByCategoryIds(supplierId, removedCategoryIds);
};

// 获取供应商列表
router.get(
  '/',
  authMiddleware,
  requirePermission('suppliers:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { page = 1, pageSize = 10, keyword, status } = req.query;
      const offset = (Number(page) - 1) * Number(pageSize);

      const where: SupplierWhere = {};
      if (keyword) {
        where[Op.or] = [
          { name: { [Op.like]: `%${keyword}%` } },
          { code: { [Op.like]: `%${keyword}%` } },
        ];
      }
      if (status !== undefined) where.status = status;

      const { count, rows } = await Supplier.findAndCountAll({
        where,
        offset,
        limit: Number(pageSize),
        order: [['createdAt', 'DESC']],
      });

      res.json({
        success: true,
        data: { list: rows, total: count, page: Number(page), pageSize: Number(pageSize) },
      });
    } catch (error) {
      next(error);
    }
  },
);

// 获取所有供应商(下拉选择用)
router.get(
  '/all',
  authMiddleware,
  requireSuppliersView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const suppliers = await Supplier.findAll({
        where: { status: 1 },
        order: [['name', 'ASC']],
      });
      res.json({ success: true, data: suppliers });
    } catch (error) {
      next(error);
    }
  },
);

// 搜索供应商
router.get(
  '/search',
  authMiddleware,
  requireSuppliersView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { keyword } = req.query;
      const suppliers = await Supplier.findAll({
        where: {
          status: 1,
          [Op.or]: [
            { name: { [Op.like]: `%${keyword || ''}%` } },
            { code: { [Op.like]: `%${keyword || ''}%` } },
          ],
        },
        limit: 20,
      });
      res.json({ success: true, data: suppliers });
    } catch (error) {
      next(error);
    }
  },
);

// 生成供应商编码
const generateSupplierCode = async (): Promise<string> => {
  // 从系统设置获取前缀
  const prefixConfig = await SystemConfig.findOne({
    where: { configKey: 'code_prefix_supplier' },
  });
  const prefix = prefixConfig?.configValue || 'SUP';

  // 查找使用该前缀的最大编号
  const lastSupplier = await Supplier.findOne({
    where: {
      code: {
        [Op.like]: `${prefix}%`,
      },
    },
    order: [
      [fn('LENGTH', col('code')), 'DESC'],
      ['code', 'DESC'],
    ],
  });

  let nextNumber = 1;
  if (lastSupplier && lastSupplier.code) {
    const regex = new RegExp(`^${prefix}(\\d+)$`);
    const match = lastSupplier.code.match(regex);
    if (match) {
      nextNumber = parseInt(match[1], 10) + 1;
    }
  }

  return `${prefix}${nextNumber.toString().padStart(6, '0')}`;
};

// 创建供应商
router.post(
  '/',
  authMiddleware,
  requirePermission('suppliers:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const protectedField = findProtectedMasterDataField(req.body);
      if (protectedField) {
        return res.status(400).json({
          success: false,
          message: getProtectedMasterDataFieldMessage(protectedField),
        });
      }

      const rawCategoryIds = req.body?.categoryIds;
      const supplierPayload = pickMasterDataPayload<SupplierMasterDataPayload>(
        req.body,
        SUPPLIER_MASTER_DATA_FIELDS,
      );
      const normalizedCategoryIds =
        rawCategoryIds === undefined ? [] : normalizeCategoryIds(rawCategoryIds);

      if (normalizedCategoryIds === null) {
        return res.status(400).json({ success: false, message: '无效的分类列表' });
      }

      // 自动生成供应商编码
      const code = await generateSupplierCode();
      const supplier = await Supplier.create({
        ...supplierPayload,
        code,
        name: supplierPayload.name as string,
      });

      await replaceSupplierCategoryBindings(supplier.id, normalizedCategoryIds);

      // Log creation
      await logAction(
        req.user?.userId,
        req.user?.username,
        '供应商管理',
        '创建供应商',
        `创建供应商 ${supplier.name} (${supplier.code})`,
        req.ip,
        supplier.id.toString(),
      );

      res.json({ success: true, data: supplier, message: '创建成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 获取供应商供应的商品（从 product_suppliers 读取，用于采购单等）
router.get(
  '/:id/products',
  authMiddleware,
  requireSuppliersView,
  requirePermission('products:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const supplier = await Supplier.findByPk(req.params.id, {
        include: [
          {
            model: Product,
            as: 'products',
            attributes: [
              'id',
              'name',
              'code',
              'spec',
              'unit',
              'costPrice',
              'stockQty',
              'salePrice',
            ],
            through: { attributes: [] },
          },
        ],
      });

      if (!supplier) {
        return res.status(404).json({ success: false, message: '供应商不存在' });
      }

      res.json({
        success: true,
        data: ((supplier as SupplierWithProducts).products || []) as Product[],
      });
    } catch (error) {
      next(error);
    }
  },
);

// 获取供应商绑定的分类
router.get(
  '/:id/categories',
  authMiddleware,
  requireSuppliersView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const supplier = await Supplier.findByPk(req.params.id);
      if (!supplier) {
        return res.status(404).json({ success: false, message: '供应商不存在' });
      }

      const supplierCategories = await SupplierCategory.findAll({
        where: { supplierId: supplier.id },
      });
      const categoryIds = supplierCategories.map((sc) => sc.categoryId);

      const categories =
        categoryIds.length > 0 ? await Category.findAll({ where: { id: categoryIds } }) : [];

      res.json({ success: true, data: categories });
    } catch (error) {
      next(error);
    }
  },
);

// 获取供应商绑定分类下的所有商品及其绑定状态（用于前端展示）
router.get(
  '/:id/category-products',
  authMiddleware,
  requireSuppliersView,
  requirePermission('products:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const supplier = await Supplier.findByPk(req.params.id);
      if (!supplier) {
        return res.status(404).json({ success: false, message: '供应商不存在' });
      }

      // 获取绑定的分类
      const supplierCategories = await SupplierCategory.findAll({
        where: { supplierId: supplier.id },
      });
      const categoryIds = supplierCategories.map((sc) => sc.categoryId);

      if (categoryIds.length === 0) {
        return res.json({ success: true, data: { products: [], boundProductIds: [] } });
      }

      const allCategoryIds = await getCategoryIdsWithChildren(categoryIds);

      // 获取这些分类下的所有商品
      const products = await Product.findAll({
        where: { categoryId: allCategoryIds },
        attributes: ['id', 'name', 'code', 'spec', 'unit', 'costPrice', 'categoryId'],
        include: [{ model: Category, as: 'category', attributes: ['id', 'name'] }],
      });

      // 获取已绑定的商品ID
      const boundProducts = await ProductSupplier.findAll({
        where: { supplierId: supplier.id },
      });
      const boundProductIds = boundProducts.map((bp) => bp.productId);

      res.json({
        success: true,
        data: {
          products,
          boundProductIds,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// 设置供应商绑定的分类（默认不自动绑定商品，仅在移除分类时清理无效绑定）
router.post(
  '/:id/categories',
  authMiddleware,
  requirePermission('suppliers:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const supplier = await Supplier.findByPk(req.params.id);
      if (!supplier) {
        return res.status(404).json({ success: false, message: '供应商不存在' });
      }

      const normalizedCategoryIds = normalizeCategoryIds(req.body?.categoryIds);

      if (normalizedCategoryIds === null) {
        return res.status(400).json({ success: false, message: '无效的分类列表' });
      }

      await replaceSupplierCategoryBindings(supplier.id, normalizedCategoryIds);

      res.json({ success: true, message: '关联分类更新成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 切换单个商品的绑定状态
router.post(
  '/:id/toggle-product',
  authMiddleware,
  requirePermission('suppliers:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const supplier = await Supplier.findByPk(req.params.id);
      if (!supplier) {
        return res.status(404).json({ success: false, message: '供应商不存在' });
      }

      const { productId, bound } = req.body;

      if (!productId) {
        return res.status(400).json({ success: false, message: '缺少商品ID' });
      }

      if (bound) {
        // 绑定：插入 product_suppliers
        await ProductSupplier.findOrCreate({
          where: { supplierId: supplier.id, productId },
          defaults: { supplierId: supplier.id, productId },
        });
      } else {
        // 取消绑定：从 product_suppliers 删除
        await ProductSupplier.destroy({
          where: { supplierId: supplier.id, productId },
        });
      }

      res.json({ success: true, message: bound ? '已绑定' : '已取消绑定' });
    } catch (error) {
      next(error);
    }
  },
);

// 设置供应商供应的商品（保留兼容）
router.post(
  '/:id/products',
  authMiddleware,
  requirePermission('suppliers:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const supplier = await Supplier.findByPk(req.params.id);
      if (!supplier) {
        return res.status(404).json({ success: false, message: '供应商不存在' });
      }

      const { productIds } = req.body;

      if (!Array.isArray(productIds)) {
        return res.status(400).json({ success: false, message: '无效的商品列表' });
      }

      await (supplier as SupplierWithProducts).setProducts?.(productIds);

      res.json({ success: true, message: '关联商品更新成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 更新供应商
router.put(
  '/:id',
  authMiddleware,
  requirePermission('suppliers:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const protectedField = findProtectedMasterDataField(req.body);
      if (protectedField) {
        return res.status(400).json({
          success: false,
          message: getProtectedMasterDataFieldMessage(protectedField),
        });
      }

      const supplier = await Supplier.findByPk(req.params.id);
      if (!supplier) {
        return res.status(404).json({ success: false, message: '供应商不存在' });
      }

      const rawCategoryIds = req.body?.categoryIds;
      const supplierPayload = pickMasterDataPayload<SupplierMasterDataPayload>(
        req.body,
        SUPPLIER_MASTER_DATA_FIELDS,
      );
      const normalizedCategoryIds =
        rawCategoryIds === undefined ? undefined : normalizeCategoryIds(rawCategoryIds);

      if (normalizedCategoryIds === null) {
        return res.status(400).json({ success: false, message: '无效的分类列表' });
      }

      await supplier.update(supplierPayload);

      if (normalizedCategoryIds !== undefined) {
        await replaceSupplierCategoryBindings(supplier.id, normalizedCategoryIds);
      }

      // Log update
      await logAction(
        req.user?.userId,
        req.user?.username,
        '供应商管理',
        '更新供应商',
        `更新供应商 ${supplier.name} (${supplier.code})`,
        req.ip,
        supplier.id.toString(),
      );

      res.json({ success: true, data: supplier, message: '更新成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 重算供应商余额
router.post(
  '/:id/recalculate-balance',
  authMiddleware,
  requirePermission('suppliers:manage'),
  (_req: Request, res: Response) =>
    res.status(409).json({
      success: false,
      message: '供应商余额重算功能已停用，请使用只读对账报告核对余额差异',
    }),
);

// 批量重算所有供应商余额
router.post(
  '/recalculate-all-balances',
  authMiddleware,
  requirePermission('suppliers:manage'),
  (_req: Request, res: Response) =>
    res.status(409).json({
      success: false,
      message: '供应商余额重算功能已停用，请使用只读对账报告核对余额差异',
    }),
);

// 删除供应商
router.delete(
  '/:id',
  authMiddleware,
  requirePermission('suppliers:manage'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const supplier = await Supplier.findByPk(req.params.id);
      if (!supplier) {
        return res.status(404).json({ success: false, message: '供应商不存在' });
      }

      // 检查是否有未结清余额（使用容差值避免浮点数精度问题）
      if (Math.abs(supplier.balance) > 0.01) {
        return res.status(400).json({
          success: false,
          message: `该供应商存在未结清余额 ${supplier.balance.toFixed(2)} 元，无法删除`,
        });
      }

      // 检查是否被采购单引用
      const purchaseOrderCount = await PurchaseOrder.count({
        where: { supplierId: supplier.id },
      });
      if (purchaseOrderCount > 0) {
        return res.status(400).json({
          success: false,
          message: '该供应商已被采购单引用，无法删除',
        });
      }

      await supplier.destroy();

      // Log deletion
      await logAction(
        req.user?.userId,
        req.user?.username,
        '供应商管理',
        '删除供应商',
        `删除供应商 ${supplier.name} (${supplier.code})`,
        req.ip,
        supplier.id.toString(),
      );

      res.json({ success: true, message: '删除成功' });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
