import type { FinanceDueOrder } from '../../utils/financeDueAllocation';
import { MONEY_EPSILON } from './financeRouteSupport';

export const buildUpcomingFinanceDueDates = (orders: FinanceDueOrder[]) =>
  orders
    .filter((order) => order.pendingAmount > MONEY_EPSILON && order.dueDate)
    .map((order) => ({
      date: order.dueDate as string,
      amount: order.pendingAmount,
      orderNo: order.orderNo,
    }))
    .slice(0, 5);

export const selectPendingFinanceOrders = (orders: FinanceDueOrder[]) =>
  orders
    .filter((order) => order.pendingAmount > MONEY_EPSILON)
    .sort(
      (left, right) =>
        new Date(right.createdAt ?? 0).getTime() - new Date(left.createdAt ?? 0).getTime() ||
        right.id - left.id,
    );
