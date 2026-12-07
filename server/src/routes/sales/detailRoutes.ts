import { NextFunction, Request, Response, Router } from 'express';
import { Customer, Product, SalesItem, SalesOrder, Supplier, User } from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { toSalesOrderDetailDto } from '../../services/orderReadDto';
import {
  attachLinkedPurchaseDraft,
  stripSalesItemCostFields,
  type SalesDetailItem,
  type SalesOrderDetailResponse,
} from './salesRouteSupport';

export const registerSalesDetailRoutes = (router: Router): void => {
  // 获取销售单详情
  router.get(
    '/:id',
    authMiddleware,
    requirePermission('sales:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const orderId = Number(req.params.id);
        const order = await SalesOrder.findByPk(orderId, {
          include: [
            { model: Customer, as: 'customer' },
            { model: User, as: 'creator', attributes: ['id', 'username', 'realName'] },
          ],
        });

        if (!order) {
          return res.status(404).json({ success: false, message: '销售单不存在' });
        }

        const items = await SalesItem.findAll({
          where: { orderId },
          include: [
            {
              model: Product,
              as: 'product',
              include: [
                { model: Supplier, as: 'defaultSupplier', attributes: ['id', 'name'] },
                { model: Supplier, as: 'suppliers', attributes: ['id', 'name'] },
              ],
            },
          ],
          order: [['id', 'ASC']],
        });

        const orderData: SalesOrderDetailResponse = {
          ...attachLinkedPurchaseDraft(order.toJSON() as unknown as SalesOrderDetailResponse),
          items: items.map((item) => item.toJSON() as unknown as SalesDetailItem),
        };

        res.json({
          success: true,
          data: toSalesOrderDetailDto(stripSalesItemCostFields(orderData)),
        });
      } catch (error) {
        next(error);
      }
    },
  );
};
