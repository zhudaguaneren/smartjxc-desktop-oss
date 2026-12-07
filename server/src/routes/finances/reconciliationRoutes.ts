import { NextFunction, Request, Response, Router } from 'express';
import { requirePermission, standaloneUserAuthMiddleware } from '../../middleware/auth';
import { balanceReconciliationService } from '../../services/balanceReconciliationService';

const parseOptionalTargetId = (value: unknown): number | null | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};

export const registerFinanceReconciliationRoutes = (router: Router): void => {
  router.get(
    '/reconciliation/customers',
    standaloneUserAuthMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const customerId = parseOptionalTargetId(req.query.customerId ?? req.query.targetId);
        if (customerId === null) {
          res.status(400).json({ success: false, message: '目标ID必须为正整数' });
          return;
        }
        const report = await balanceReconciliationService.getCustomerReport({ customerId });
        res.json({ success: true, data: report });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/reconciliation/suppliers',
    standaloneUserAuthMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const supplierId = parseOptionalTargetId(req.query.supplierId ?? req.query.targetId);
        if (supplierId === null) {
          res.status(400).json({ success: false, message: '目标ID必须为正整数' });
          return;
        }
        const report = await balanceReconciliationService.getSupplierReport({ supplierId });
        res.json({ success: true, data: report });
      } catch (error) {
        next(error);
      }
    },
  );
};
