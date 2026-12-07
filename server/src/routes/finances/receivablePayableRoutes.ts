import { NextFunction, Request, Response, Router } from 'express';

import { authMiddleware, requirePermission } from '../../middleware/auth';
import { financeAccountBalanceService } from '../../services/financeAccountBalanceService';
import { allocateFinanceDue } from '../../utils/financeDueAllocation';
import {
  MONEY_EPSILON,
  parsePositiveInt,
  resolvePurchaseDueDateFromSupplierTerms,
} from './financeRouteSupport';
import { buildUpcomingFinanceDueDates, selectPendingFinanceOrders } from './financeDuePresentation';

const statusOf = (balance: number, positive: 'receivable' | 'payable') =>
  balance > MONEY_EPSILON ? positive : balance < -MONEY_EPSILON ? 'prepaid' : 'clear';

const matchesKeyword = (
  item: { name: string; code: string; phone?: string },
  keyword: unknown,
): boolean => {
  if (!keyword) return true;
  const normalized = String(keyword).trim().toLowerCase();
  return [item.name, item.code, item.phone]
    .filter((value): value is string => Boolean(value))
    .some((value) => value.toLowerCase().includes(normalized));
};

const matchesStatus = (
  balance: number,
  status: unknown,
  positive: 'receivable' | 'payable',
): boolean => !status || statusOf(balance, positive) === status;

export const registerFinanceReceivablePayableRoutes = (router: Router): void => {
  router.get(
    '/receivable-stats',
    authMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const report = await financeAccountBalanceService.getCustomerBalances();
        const list = report.list
          .filter((item) => matchesKeyword(item, req.query.keyword))
          .filter((item) => matchesStatus(item.netBalance, req.query.status, 'receivable'))
          .map((item) => {
            const due = allocateFinanceDue({
              orders: item.orders,
              prepayment: item.prepayment,
              frozen: item.frozen,
              anomalies: item.anomalies,
            });
            const upcomingDueDates = buildUpcomingFinanceDueDates(due.orders);
            return {
              id: item.id,
              code: item.code,
              name: item.name,
              shortName: item.shortName ?? '',
              contact: item.contact ?? '',
              phone: item.phone ?? '',
              salesTotal: item.orderEffectiveAmount,
              receivedTotal: item.boundCash - item.explicitRefunds + item.legacyAllocated,
              balance: item.netBalance,
              status: statusOf(item.netBalance, 'receivable'),
              earliestDueDate: upcomingDueDates[0]?.date,
              upcomingDueDates,
              boundCash: item.boundCash,
              explicitRefunds: item.explicitRefunds,
              legacyAllocated: item.legacyAllocated,
              prepayment: item.prepayment,
              recordedBalance: item.recordedBalance,
              fieldDifference: item.fieldDifference,
              frozen: item.frozen,
              anomalies: item.anomalies,
            };
          })
          .sort((left, right) => right.balance - left.balance);

        res.json({
          success: true,
          data: {
            list,
            total: list.length,
            stats: {
              customerCount: report.summary.subjectCount,
              totalReceivable: report.summary.positiveBalance,
              hasReceivableCount: report.list.filter((item) => item.netBalance > MONEY_EPSILON)
                .length,
              frozenCount: report.summary.frozenCount,
            },
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/payable-stats',
    authMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const report = await financeAccountBalanceService.getSupplierBalances();
        const list = report.list
          .filter((item) => matchesKeyword(item, req.query.keyword))
          .filter((item) => matchesStatus(item.netBalance, req.query.status, 'payable'))
          .map((item) => {
            const due = allocateFinanceDue({
              orders: item.orders.map((order) => ({
                ...order,
                dueDate: resolvePurchaseDueDateFromSupplierTerms(order, item.paymentTerms),
              })),
              prepayment: item.prepayment,
              frozen: item.frozen,
              anomalies: item.anomalies,
            });
            const upcomingDueDates = buildUpcomingFinanceDueDates(due.orders);
            return {
              id: item.id,
              code: item.code,
              name: item.name,
              contact: item.contact ?? '',
              phone: item.phone ?? '',
              paymentTerms: item.paymentTerms,
              purchaseTotal: item.orderEffectiveAmount,
              paidTotal: item.boundCash - item.explicitRefunds + item.legacyAllocated,
              returnTotal: item.explicitRefunds,
              balance: item.netBalance,
              earliestDueDate: upcomingDueDates[0]?.date,
              upcomingDueDates,
              status: statusOf(item.netBalance, 'payable'),
              boundCash: item.boundCash,
              explicitRefunds: item.explicitRefunds,
              legacyAllocated: item.legacyAllocated,
              prepayment: item.prepayment,
              recordedBalance: item.recordedBalance,
              fieldDifference: item.fieldDifference,
              frozen: item.frozen,
              anomalies: item.anomalies,
            };
          })
          .sort((left, right) => right.balance - left.balance);

        res.json({
          success: true,
          data: {
            list,
            total: list.length,
            stats: {
              supplierCount: report.summary.subjectCount,
              totalPayable: report.summary.positiveBalance,
              hasPayableCount: report.list.filter((item) => item.netBalance > MONEY_EPSILON).length,
              frozenCount: report.summary.frozenCount,
            },
          },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/customer-orders/:customerId',
    authMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const customerId = parsePositiveInt(req.params.customerId);
        if (!customerId) return res.status(400).json({ success: false, message: '无效的客户ID' });
        const account = (
          await financeAccountBalanceService.getCustomerBalances({ targetId: customerId })
        ).list[0];
        if (!account) return res.json({ success: true, data: [] });
        const due = allocateFinanceDue({
          orders: account.orders,
          prepayment: account.prepayment,
          frozen: account.frozen,
          anomalies: account.anomalies,
        });
        res.json({
          success: true,
          data: selectPendingFinanceOrders(due.orders).map((order) => ({
            ...order,
            totalAmount: order.effectiveAmount,
            receivedAmount: order.boundCash - order.explicitRefunds + order.legacyAllocated,
            status: account.orders.find((source) => source.id === order.id)?.status,
          })),
          reconciliation: { frozen: due.frozen, anomalies: due.anomalies },
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/supplier-orders/:supplierId',
    authMiddleware,
    requirePermission('finance:view'),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const supplierId = parsePositiveInt(req.params.supplierId);
        if (!supplierId) return res.status(400).json({ success: false, message: '无效的供应商ID' });
        const account = (
          await financeAccountBalanceService.getSupplierBalances({ targetId: supplierId })
        ).list[0];
        if (!account) return res.json({ success: true, data: [] });
        const due = allocateFinanceDue({
          orders: account.orders.map((order) => ({
            ...order,
            dueDate: resolvePurchaseDueDateFromSupplierTerms(order, account.paymentTerms),
          })),
          prepayment: account.prepayment,
          frozen: account.frozen,
          anomalies: account.anomalies,
        });
        res.json({
          success: true,
          data: selectPendingFinanceOrders(due.orders).map((order) => ({
            ...order,
            totalAmount: order.effectiveAmount,
            paidAmount: order.boundCash - order.explicitRefunds + order.legacyAllocated,
            returnedAmount: order.explicitRefunds,
            originalTotal: order.effectiveAmount,
            status: account.orders.find((source) => source.id === order.id)?.status,
          })),
          reconciliation: { frozen: due.frozen, anomalies: due.anomalies },
        });
      } catch (error) {
        next(error);
      }
    },
  );
};
