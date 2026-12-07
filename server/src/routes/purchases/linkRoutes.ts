import { NextFunction, Request, Response, Router } from 'express';

import { PurchaseItem } from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { logAction } from '../../utils/logger';
import { ApiError } from '../../utils/errors';
import { runInTransaction } from '../../services/transactionService';
import { markPurchaseCreationRequestDeleted } from '../../services/mutationRequestIdempotency';
import { OrderFulfillmentService } from '../../services/orderFulfillmentService';
import {
  beginLockedPurchaseStateMutation,
  isPurchaseStateMutationHttpError,
  readExpectedPurchaseOrderNo,
} from '../../services/purchase/purchaseStateMutationService';
import { PurchaseReturnPayload } from './shared';

const router = Router();
const orderFulfillmentService = new OrderFulfillmentService();

router.post(
  '/:id/return',
  authMiddleware,
  requirePermission('purchases:return'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { items: returnItems, remark } = req.body as PurchaseReturnPayload;
      const result = await orderFulfillmentService.returnPurchaseOrder(Number(req.params.id), {
        actor: {
          userId: req.user?.userId,
          username: req.user?.username,
          ip: req.ip,
        },
        items: returnItems,
        remark,
        idempotencyKey: req.headers?.['idempotency-key'],
      });

      if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
      res.json({ success: true, message: '退货成功' });
    } catch (error: unknown) {
      next(error);
    }
  },
);

router.delete(
  '/:id',
  authMiddleware,
  requirePermission('purchases:delete'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const expectedOrderNo = readExpectedPurchaseOrderNo(req.body?.expectedOrderNo);
      await runInTransaction(async (transaction) => {
        const locked = await beginLockedPurchaseStateMutation({
          transaction,
          orderId: Number(req.params.id),
          expectedOrderNo,
          allowedStatuses: ['draft'],
          invalidStatusMessage: () => '只有草稿状态的采购单可以删除',
        });
        const { order } = locked;
        await markPurchaseCreationRequestDeleted(order, transaction);
        await PurchaseItem.destroy({
          where: { orderId: order.id },
          transaction,
        });

        await order.destroy({ transaction });

        await logAction(
          req.user?.userId,
          req.user?.username,
          '订单管理',
          '删除采购单',
          `删除采购单 ${order.orderNo}`,
          req.ip,
          order.id.toString(),
          'success',
          transaction,
        );
      });
      res.json({ success: true, message: '删除成功' });
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      if (isPurchaseStateMutationHttpError(error)) {
        return res.status(error.status).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

export default router;
