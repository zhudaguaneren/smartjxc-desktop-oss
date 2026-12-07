import { NextFunction, Request, Response, Router } from 'express';
import { Op } from 'sequelize';

import { Product, PurchaseItem, PurchaseOrder, Supplier, User } from '../../models';
import { authMiddleware, requirePermission, hasPermission } from '../../middleware/auth';
import { getPurchaseListResult } from '../../services/purchase/purchaseListService';
import { PurchaseOrderDetailResponse } from './shared';

import { getPurchasePaymentSummary } from '../../services/purchase/purchasePaymentSummaryService';
import { toPurchaseOrderDetailDto } from '../../services/orderReadDto';

const router = Router();

router.get(
  '/:id/payment-summary',
  authMiddleware,
  requirePermission('purchases:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (
        !req.user ||
        !['finance:view', 'purchases:pay'].some((permission) =>
          hasPermission(req.user!.role, permission, req.user!.permissions),
        )
      ) {
        return res.status(403).json({ success: false, message: '您没有查看付款信息的权限' });
      }
      res.json({ success: true, data: await getPurchasePaymentSummary(Number(req.params.id)) });
    } catch (error) {
      next(error);
    }
  },
);

type PurchaseHistorySupplier = Pick<Supplier, 'id' | 'name'>;

type PurchaseHistoryOrder = PurchaseOrder & {
  purchaseSupplier?: PurchaseHistorySupplier | null;
};

type PurchaseHistoryItem = PurchaseItem & {
  order?: PurchaseHistoryOrder | null;
};

router.get(
  '/',
  authMiddleware,
  requirePermission('purchases:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await getPurchaseListResult(req.query as Record<string, unknown>);
      res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  '/product-history',
  authMiddleware,
  requirePermission('purchases:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { productId } = req.query;

      if (!productId) {
        return res.status(400).json({ success: false, message: '请选择产品' });
      }

      const product = await Product.findByPk(Number(productId));
      if (!product) {
        return res.status(404).json({ success: false, message: '产品不存在' });
      }

      const purchaseItems = (await PurchaseItem.findAll({
        where: { productId: Number(productId) },
        include: [
          {
            model: PurchaseOrder,
            as: 'order',
            where: { status: { [Op.in]: ['completed', 'partially_returned', 'fully_returned'] } },
            include: [{ model: Supplier, as: 'purchaseSupplier', attributes: ['id', 'name'] }],
          },
        ],
      })) as PurchaseHistoryItem[];

      const supplierMap = new Map<
        number,
        {
          supplierId: number;
          supplierName: string;
          orderIds: Set<number>;
          totalQuantity: number;
          totalAmount: number;
          lastPurchaseDate: Date;
        }
      >();

      for (const item of purchaseItems) {
        const order = item.order;
        const supplier = order?.purchaseSupplier;
        if (!order || !supplier) continue;

        const orderId = Number(order.id);
        const quantity = Number(item.quantity || 0);
        const returnedQty = Number(item.returnedQty || 0);
        const netQuantity = Math.max(0, quantity - returnedQty);
        if (netQuantity <= 0) continue;

        const supplierId = Number(supplier.id);
        const existing = supplierMap.get(supplierId);

        if (existing) {
          existing.orderIds.add(orderId);
          existing.totalQuantity += netQuantity;
          existing.totalAmount += Number(item.price || 0) * netQuantity;
          if (new Date(order.createdAt) > existing.lastPurchaseDate) {
            existing.lastPurchaseDate = new Date(order.createdAt);
          }
        } else {
          supplierMap.set(supplierId, {
            supplierId,
            supplierName: supplier.name,
            orderIds: new Set([orderId]),
            totalQuantity: netQuantity,
            totalAmount: Number(item.price || 0) * netQuantity,
            lastPurchaseDate: new Date(order.createdAt),
          });
        }
      }

      const history = Array.from(supplierMap.values())
        .map((item) => ({
          supplierId: item.supplierId,
          supplierName: item.supplierName,
          purchaseCount: item.orderIds.size,
          totalQuantity: item.totalQuantity,
          totalAmount: item.totalAmount,
          lastPurchaseDate: item.lastPurchaseDate,
        }))
        .sort((a, b) => b.totalAmount - a.totalAmount);

      const totalSuppliers = history.length;
      const totalQuantity = history.reduce((sum, h) => sum + h.totalQuantity, 0);
      const totalAmount = history.reduce((sum, h) => sum + h.totalAmount, 0);

      res.json({
        success: true,
        data: {
          product: {
            id: product.id,
            name: product.name,
            code: product.code,
          },
          totalSuppliers,
          totalQuantity,
          totalAmount,
          history,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  '/:id(\\d+)',
  authMiddleware,
  requirePermission('purchases:view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orderId = Number(req.params.id);
      const order = await PurchaseOrder.findByPk(orderId, {
        include: [
          { model: Supplier, as: 'purchaseSupplier' },
          { model: User, as: 'creator', attributes: ['id', 'username', 'realName'] },
        ],
      });

      if (!order) {
        return res.status(404).json({ success: false, message: '采购单不存在' });
      }

      const [items] = await Promise.all([
        PurchaseItem.findAll({
          where: { orderId },
          include: [
            { model: Product, as: 'product' },
            { model: Supplier, as: 'supplier' },
          ],
          order: [['id', 'ASC']],
        }),
      ]);

      const orderData: PurchaseOrderDetailResponse = {
        ...(order.toJSON() as unknown as PurchaseOrderDetailResponse),
        items: items.map((item) => item.toJSON() as unknown as Record<string, unknown>),
      };

      res.json({ success: true, data: toPurchaseOrderDetailDto(orderData) });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
