import { NextFunction, Request, Response, Router } from 'express';
import { FinanceLog } from '../../models';
import { authMiddleware, requirePermission } from '../../middleware/auth';
import { FinanceService } from '../../services/FinanceService';
import { buildDateRangeWhere, type QueryWhere } from './financeRouteSupport';

const financeService = new FinanceService();

export const registerFinanceBasicRoutes = (router: Router): void => {
  // 获取财务流水
  router.get(
    '/logs',
    authMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const {
          page = 1,
          pageSize = 10,
          type,
          targetType,
          refType,
          refId,
          targetId,
          startDate,
          endDate,
        } = req.query;
        const offset = (Number(page) - 1) * Number(pageSize);

        const where: QueryWhere = {};
        if (type) where.type = type;
        if (targetType) where.targetType = targetType;
        if (refType) where.refType = refType;
        if (refId) where.refId = refId;
        if (targetId) where.targetId = targetId;

        const logDateRange = buildDateRangeWhere(startDate, endDate);
        if (logDateRange.errorMessage) {
          return res.status(400).json({ success: false, message: logDateRange.errorMessage });
        }
        if (logDateRange.createdAt) {
          where.createdAt = logDateRange.createdAt;
        }

        const { count, rows } = await FinanceLog.findAndCountAll({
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

  // 客户收款
  router.post(
    '/receive',
    authMiddleware,
    requirePermission('sales:receive'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { customerId, amount, remark, salesOrderId, salesOrderIds, paymentMethod } = req.body;
        const result = await financeService.receiveOrdinaryCustomerPayment({
          customerId,
          amount,
          remark,
          salesOrderId,
          salesOrderIds,
          paymentMethod,
          operatorId: req.user?.userId,
          idempotencyKey: req.headers?.['idempotency-key'],
        });

        res.json({ success: true, message: '收款成功', data: result });
      } catch (error) {
        next(error);
      }
    },
  );

  // 供应商付款
  router.post(
    '/pay',
    authMiddleware,
    requirePermission('purchases:pay'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { supplierId, amount, remark, purchaseOrderId, purchaseOrderIds, paymentMethod } =
          req.body;
        const result = await financeService.paySupplier({
          supplierId,
          amount,
          remark,
          purchaseOrderId,
          purchaseOrderIds,
          paymentMethod,
          operatorId: req.user?.userId,
          idempotencyKey: req.headers?.['idempotency-key'],
        });

        res.json({ success: true, message: '付款成功', data: result });
      } catch (error) {
        next(error);
      }
    },
  );

  // 客户退款：真实现金流出，必须绑定销售单
  router.post(
    '/refund-customer',
    authMiddleware,
    requirePermission('finance:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { customerId, salesOrderId, amount, remark, paymentMethod } = req.body;
        const result = await financeService.refundCustomer({
          customerId: Number(customerId),
          salesOrderId: Number(salesOrderId),
          amount,
          remark,
          paymentMethod,
          operatorId: req.user?.userId,
          idempotencyKey: req.headers?.['idempotency-key'],
        });
        if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
        res.json({ success: true, message: '客户退款成功' });
      } catch (error) {
        next(error);
      }
    },
  );

  // 供应商退款：真实现金流入，必须绑定采购单
  router.post(
    '/refund-supplier',
    authMiddleware,
    requirePermission('finance:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { supplierId, purchaseOrderId, amount, remark, paymentMethod } = req.body;
        const result = await financeService.refundSupplier({
          supplierId: Number(supplierId),
          purchaseOrderId: Number(purchaseOrderId),
          amount,
          remark,
          paymentMethod,
          operatorId: req.user?.userId,
          idempotencyKey: req.headers?.['idempotency-key'],
        });
        if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
        res.json({ success: true, message: '供应商退款成功' });
      } catch (error) {
        next(error);
      }
    },
  );

  // 预收款（客户预付款）
  router.post(
    '/prepay-receive',
    authMiddleware,
    requirePermission('finance:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { customerId, amount, remark } = req.body;
        const result = await financeService.recordCustomerPrepayment({
          targetId: customerId,
          amount,
          remark,
          operatorId: req.user?.userId,
          // 专用预收预付 HTTP 入口必须携带请求键；null 交由共享校验器拒绝。
          idempotencyKey: req.headers?.['idempotency-key'] ?? null,
        });

        if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
        res.json({ success: true, message: '预收款成功' });
      } catch (error) {
        next(error);
      }
    },
  );

  // 预付款（供应商预付款）
  router.post(
    '/prepay-pay',
    authMiddleware,
    requirePermission('finance:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { supplierId, amount, remark } = req.body;
        const result = await financeService.recordSupplierPrepayment({
          targetId: supplierId,
          amount,
          remark,
          operatorId: req.user?.userId,
          idempotencyKey: req.headers?.['idempotency-key'] ?? null,
        });

        if (result.replayed) res.setHeader('Idempotency-Replayed', 'true');
        res.json({ success: true, message: '预付款成功' });
      } catch (error) {
        next(error);
      }
    },
  );

  // 更新订单额外费用 (业务费、税金、运费)
  router.put(
    '/sales-orders/:id/extra-costs',
    authMiddleware,
    requirePermission('finance:manage'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const { id } = req.params;
        const { businessFee, taxCost, transportationCost } = req.body;
        await financeService.updateSalesOrderExtraCosts(Number(id), {
          businessFee,
          taxCost,
          transportationCost,
        });

        res.json({ success: true, message: '更新成功' });
      } catch (error) {
        next(error);
      }
    },
  );
};
