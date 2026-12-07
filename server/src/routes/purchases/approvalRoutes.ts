import { NextFunction, Request, Response, Router } from 'express';

import { authMiddleware, requirePermission } from '../../middleware/auth';
import { ApiError } from '../../utils/errors';
import { OrderFulfillmentService } from '../../services/orderFulfillmentService';
import { readExpectedPurchaseOrderNo } from '../../services/purchase/purchaseStateMutationService';

const router = Router();
const orderFulfillmentService = new OrderFulfillmentService();

router.post(
  '/:id/confirm',
  authMiddleware,
  requirePermission('purchases:approve'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const expectedOrderNo = readExpectedPurchaseOrderNo(req.body?.expectedOrderNo);
      const result = await orderFulfillmentService.confirmPurchaseInbound(
        Number(req.params.id),
        { userId: req.user?.userId, username: req.user?.username, ip: req.ip },
        expectedOrderNo,
      );

      const message =
        result.autoDeliveredOrders.length > 0
          ? `入库成功！已自动完成 ${result.autoDeliveredOrders.length} 个关联销售单出库: ${result.autoDeliveredOrders.join(', ')}`
          : '入库成功';

      res.json({
        success: true,
        message,
        autoDeliveredOrders: result.autoDeliveredOrders,
      });
    } catch (error) {
      if (error instanceof ApiError) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      next(error);
    }
  },
);

export default router;
