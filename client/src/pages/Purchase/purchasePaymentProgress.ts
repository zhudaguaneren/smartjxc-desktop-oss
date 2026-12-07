import Decimal from 'decimal.js';
import type { PurchaseOrderDetailDto, PurchasePaymentSummaryDto } from '@shared/contracts/order-read';

type OrderAmounts = Pick<PurchaseOrderDetailDto, 'totalAmount' | 'paidAmount' | 'returnedAmount' | 'effectiveAmount' | 'pendingAmount'>;
const sum = (values: number[]) => values.reduce((total, value) => total.plus(value), new Decimal(0)).toDecimalPlaces(2).toNumber();

/** 金额本身由服务端确定；这里只汇总同一付款投影并计算展示百分比。 */
export function getPurchasePaymentProgress(order: OrderAmounts, payments: PurchasePaymentSummaryDto[] | null) {
  const paid = payments === null ? order.paidAmount : sum(payments.map((payment) => payment.paidAmount));
  const unpaid = payments === null ? order.pendingAmount : sum(payments.map((payment) => payment.pendingAmount));
  const effective = payments === null ? order.effectiveAmount : sum(payments.map((payment) => payment.totalAmount));
  return {
    total: order.totalAmount,
    returnedAmount: order.returnedAmount,
    paid,
    unpaid,
    percent: effective > 0 ? new Decimal(paid).div(effective).times(100).toDecimalPlaces(0).toNumber() : 100,
    canPay: payments !== null && payments.some((payment) => !payment.blocked && payment.pendingAmount > 0),
  };
}

export const halfPaymentAmount = (amount: number): number =>
  new Decimal(amount).div(2).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
