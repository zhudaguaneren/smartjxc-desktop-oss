import { Router, Request, Response, NextFunction } from 'express';
import { Op } from 'sequelize';
import { authMiddleware, requirePermission } from '../middleware/auth';
import CustomerProductPrice from '../models/CustomerProductPrice';
import Product from '../models/Product';
import Customer from '../models/Customer';

const router = Router();

type CustomerPriceWhere = Record<string | symbol, unknown>;
type CustomerPricePayload = {
  productId: number;
  price: number;
  remark?: string;
};
type CustomerPriceBatchPayload = {
  customerId: number;
  prices: CustomerPricePayload[];
};

// 获取客户的所有专属价格
router.get(
  '/:customerId',
  authMiddleware,
  requirePermission('customers:price'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { customerId } = req.params;
      const { keyword } = req.query;

      const where: CustomerPriceWhere = { customerId };

      const prices = await CustomerProductPrice.findAll({
        where,
        include: [
          {
            model: Product,
            as: 'product',
            attributes: ['id', 'code', 'name', 'unit', 'spec', 'salePrice', 'costPrice'],
            where: keyword
              ? {
                  [Op.or]: [
                    { name: { [Op.like]: `%${keyword}%` } },
                    { code: { [Op.like]: `%${keyword}%` } },
                  ],
                }
              : undefined,
          },
        ],
        order: [['updatedAt', 'DESC']],
      });

      res.json({ success: true, data: prices });
    } catch (error) {
      next(error);
    }
  },
);

// 获取特定商品的客户价格
router.get(
  '/:customerId/:productId',
  authMiddleware,
  requirePermission('customers:price'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { customerId, productId } = req.params;

      const price = await CustomerProductPrice.findOne({
        where: { customerId, productId },
        include: [
          {
            model: Product,
            as: 'product',
            attributes: ['id', 'code', 'name', 'unit', 'spec', 'salePrice'],
          },
        ],
      });

      res.json({ success: true, data: price });
    } catch (error) {
      next(error);
    }
  },
);

// 批量设置客户专属价格
router.post(
  '/',
  authMiddleware,
  requirePermission('customers:price'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { customerId, prices } = req.body as CustomerPriceBatchPayload;

      if (!customerId || !Array.isArray(prices)) {
        return res.status(400).json({ success: false, message: '参数错误' });
      }

      // 验证客户是否存在
      const customer = await Customer.findByPk(customerId);
      if (!customer) {
        return res.status(404).json({ success: false, message: '客户不存在' });
      }

      const results: Array<{ productId: number; price: number; created: boolean | null }> = [];
      for (const item of prices) {
        const { productId, price, remark } = item;

        if (!productId || price === undefined) continue;

        // 使用 upsert 实现新增或更新
        const [, created] = await CustomerProductPrice.upsert({
          customerId,
          productId,
          price,
          remark,
        });

        results.push({ productId, price, created });
      }

      res.json({ success: true, data: results, message: '保存成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 更新单个专属价格
router.put(
  '/:id',
  authMiddleware,
  requirePermission('customers:price'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const { price, remark } = req.body;

      const record = await CustomerProductPrice.findByPk(id);
      if (!record) {
        return res.status(404).json({ success: false, message: '记录不存在' });
      }

      await record.update({ price, remark });

      res.json({ success: true, data: record, message: '更新成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 删除专属价格
router.delete(
  '/:id',
  authMiddleware,
  requirePermission('customers:price'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;

      const record = await CustomerProductPrice.findByPk(id);
      if (!record) {
        return res.status(404).json({ success: false, message: '记录不存在' });
      }

      await record.destroy();

      res.json({ success: true, message: '删除成功' });
    } catch (error) {
      next(error);
    }
  },
);

// 批量删除客户的专属价格
router.delete(
  '/batch/:customerId',
  authMiddleware,
  requirePermission('customers:price'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { customerId } = req.params;
      const { productIds } = req.body;

      if (!Array.isArray(productIds) || productIds.length === 0) {
        return res.status(400).json({ success: false, message: '请选择要删除的商品' });
      }

      const deleted = await CustomerProductPrice.destroy({
        where: {
          customerId,
          productId: { [Op.in]: productIds },
        },
      });

      res.json({ success: true, message: `已删除 ${deleted} 条记录` });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
