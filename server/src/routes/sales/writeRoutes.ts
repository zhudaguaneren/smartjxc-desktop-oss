import { NextFunction, Request, Response, Router } from 'express';
import { SalesOrder } from '../../models';
import { runInTransaction } from '../../services/transactionService';
import { ApiError, badRequest } from '../../utils/errors';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { OrderService } from '../../services/OrderService';
import { OrderFulfillmentService } from '../../services/orderFulfillmentService';
import {
  attachLinkedPurchaseDraft,
  stripLinkedPurchaseDraftJson,
  omitHistoricalLinkedCostFields,
  toPlainObject,
  validateSalesOrderItems,
  toInteger,
  type CreateSalesOrderPayload,
  type SalesOrderDetailResponse,
  type SalesReturnPayload,
  type SalesReturnResponse,
} from './salesRouteSupport';

import {
  assertNoRetiredSalesPurchaseDraftFields,
  createStandardSalesDraft,
} from '../../services/sales/salesDraftCreation';
import {
  claimMutationRequest,
  completeMutationRequest,
} from '../../services/mutationRequestIdempotency';
import {
  SALES_CREATION_MUTATION_ACTION,
  type CreationMutationResult,
} from '../../services/mutationRequestRules';

const orderService = new OrderService();
const orderFulfillmentService = new OrderFulfillmentService();

export const registerSalesWriteRoutes = (router: Router): void => {
  // 创建销售单
  router.post(
    '/',
    authMiddleware,
    requirePermission('sales:create'),
    async (req: Request, res: Response, next: NextFunction) => {
      const idempotencyKey = req.headers?.['idempotency-key'];
      try {
        assertNoRetiredSalesPurchaseDraftFields(req.body);
        const result = await runInTransaction(async (t) => {
          const { request, replay } = await claimMutationRequest<CreationMutationResult>(
            {
              action: SALES_CREATION_MUTATION_ACTION,
              // 创建前尚无销售 ID，摘要以固定正数和原请求体建立。
              targetId: 1,
              operatorId: req.user?.userId,
              idempotencyKey,
              payload: req.body,
            },
            t,
          );
          if (replay) return { kind: 'replayed' as const, replay };

          const order = await createStandardSalesDraft(
            req.body as CreateSalesOrderPayload,
            {
              userId: req.user?.userId,
              username: req.user?.username,
              ip: req.ip,
            },
            t,
          );
          await completeMutationRequest(request, { orderId: order.id, orderNo: order.orderNo }, t);
          return { kind: 'created' as const, order };
        });

        let order: SalesOrder;
        if (result.kind === 'replayed') {
          const { orderId, orderNo, deleted } = result.replay;
          // 先释放占键事务，再读取当前销售身份，避免与删除的头锁倒序。
          const current = deleted ? null : await SalesOrder.findByPk(orderId);
          if (
            !current ||
            current.orderNo !== orderNo ||
            current.createdBy !== req.user?.userId ||
            current.orderType !== 'standard' ||
            current.comprehensiveOrderId != null
          ) {
            throw new ApiError(410, '该请求对应的销售单已删除', 'SALES_CREATE_ORDER_DELETED');
          }
          order = current;
          res.setHeader('Idempotency-Replayed', 'true');
        } else {
          order = result.order;
        }
        res.json({
          success: true,
          data: attachLinkedPurchaseDraft(order.toJSON() as unknown as SalesOrderDetailResponse),
          message: '创建成功',
        });
      } catch (error) {
        if (error instanceof ApiError && (idempotencyKey === undefined || error.statusCode < 500)) {
          return res.status(error.statusCode).json({ success: false, message: error.message });
        }
        if (idempotencyKey !== undefined) {
          return next(
            new ApiError(
              500,
              '销售草稿创建结果未确认',
              'SALES_CREATE_OUTCOME_UNKNOWN',
              true,
              false,
            ),
          );
        }
        next(error);
      }
    },
  );

  // 确认出库或进入分批待送
  router.post(
    '/:id/confirm',
    authMiddleware,
    requirePermission('sales:approve'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const expectedOrderNo: unknown = req.body?.expectedOrderNo;
        if (
          expectedOrderNo !== undefined &&
          (typeof expectedOrderNo !== 'string' ||
            !expectedOrderNo.trim() ||
            Array.from(expectedOrderNo).length > 50)
        ) {
          throw badRequest('销售单号格式无效');
        }
        const result = await orderFulfillmentService.confirmSalesOutbound(
          Number(req.params.id),
          { userId: req.user?.userId, username: req.user?.username, ip: req.ip },
          expectedOrderNo,
        );

        let message = '出库成功';
        if (result.splitDelivery) {
          message = '确认成功，订单进入待送状态，请根据库存情况创建送货单';
        }
        res.json({ success: true, message });
      } catch (error) {
        next(error);
      }
    },
  );

  // 更新销售单（仅草稿状态可修改）
  router.put(
    '/:id',
    authMiddleware,
    requirePermission('sales:create'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        assertNoRetiredSalesPurchaseDraftFields(req.body);
        const { customerId, items, remark, snapshot_customer_address, needSplitDelivery } =
          req.body as CreateSalesOrderPayload;

        const itemValidation = validateSalesOrderItems(items);
        if (!itemValidation.ok) {
          return res.status(400).json({ success: false, message: itemValidation.message });
        }

        const normalizedCustomerId = toInteger(customerId);
        if (normalizedCustomerId === null || normalizedCustomerId <= 0) {
          return res.status(400).json({ success: false, message: '客户ID必须为正整数' });
        }

        const updatedOrder = await orderService.updateSalesDraft(
          Number(req.params.id),
          {
            customerId: normalizedCustomerId,
            items: itemValidation.items,
            remark,
            snapshot_customer_address,
            needSplitDelivery,
          },
          {
            userId: req.user?.userId,
            username: req.user?.username,
            ip: req.ip,
          },
        );

        const data = stripLinkedPurchaseDraftJson(
          toPlainObject(updatedOrder as unknown as SalesOrderDetailResponse),
        );
        res.json({
          success: true,
          data: Array.isArray(data.items)
            ? { ...data, items: data.items.map(omitHistoricalLinkedCostFields) }
            : data,
          message: '修改成功',
        });
      } catch (error) {
        next(error);
      }
    },
  );

  // 作废销售单
  router.post(
    '/:id/cancel',
    authMiddleware,
    requirePermission('sales:approve'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await orderService.cancelSalesOrder(Number(req.params.id), {
          userId: req.user?.userId,
          username: req.user?.username,
          ip: req.ip,
        });

        res.json({ success: true, message: '作废成功' });
      } catch (error) {
        next(error);
      }
    },
  );

  // 销售退货
  router.post(
    '/:id/return',
    authMiddleware,
    requirePermission('sales:return'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { items: returnItems, remark } = req.body as SalesReturnPayload;
        const result = await orderFulfillmentService.returnSalesOrder(Number(req.params.id), {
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
        const responseData: SalesReturnResponse = { success: true, message: '退货成功' };
        if (result.refundAmount > 0) {
          responseData.refundRequired = true;
          responseData.refundAmount = result.refundAmount;
          responseData.message = `退货成功，需退款给客户 ¥${result.refundAmount.toFixed(2)}`;
        }
        res.json(responseData);
      } catch (error: unknown) {
        next(error);
      }
    },
  );

  // 删除销售单（仅草稿状态）
  router.delete(
    '/:id',
    authMiddleware,
    requirePermission('sales:delete'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        await orderService.deleteSalesDraft(Number(req.params.id), {
          userId: req.user?.userId,
          username: req.user?.username,
          ip: req.ip,
        });

        res.json({ success: true, message: '删除成功' });
      } catch (error) {
        next(error);
      }
    },
  );
};
