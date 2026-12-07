import Decimal from 'decimal.js';

type MoneyValue = Decimal.Value | null | undefined;

export type FinanceDueOrderInput = {
  id: number;
  orderNo: string;
  effectiveAmount: MoneyValue;
  boundCash: MoneyValue;
  explicitRefunds: MoneyValue;
  legacyAllocated: MoneyValue;
  dueDate?: string | null;
  createdAt?: Date | string | null;
};

export type FinanceDueOrder = {
  id: number;
  orderNo: string;
  effectiveAmount: number;
  boundCash: number;
  explicitRefunds: number;
  legacyAllocated: number;
  dueBeforePrepayment: number;
  prepaymentApplied: number;
  pendingAmount: number;
  dueDate?: string | null;
  createdAt?: Date | string | null;
};

export type FinanceDueAllocationResult = {
  orders: FinanceDueOrder[];
  prepaymentApplied: number;
  remainingPrepayment: number;
  frozen: boolean;
  anomalies: string[];
};

const money = (value: MoneyValue): Decimal => new Decimal(value ?? 0);
const asNumber = (value: Decimal): number =>
  value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();

const timestamp = (value?: Date | string | null): number => {
  if (!value) return Number.MAX_SAFE_INTEGER;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
};

const compareDueOrders = (left: FinanceDueOrderInput, right: FinanceDueOrderInput): number =>
  timestamp(left.dueDate) - timestamp(right.dueDate) ||
  timestamp(left.createdAt) - timestamp(right.createdAt) ||
  left.id - right.id;

export const allocateFinanceDue = (input: {
  orders: FinanceDueOrderInput[];
  prepayment?: MoneyValue;
  frozen?: boolean;
  anomalies?: string[];
}): FinanceDueAllocationResult => {
  let remainingPrepayment = Decimal.max(0, money(input.prepayment));
  let appliedTotal = new Decimal(0);

  const orders = [...input.orders].sort(compareDueOrders).map<FinanceDueOrder>((order) => {
    const dueBeforePrepayment = Decimal.max(
      0,
      money(order.effectiveAmount)
        .minus(money(order.boundCash))
        .plus(money(order.explicitRefunds))
        .minus(money(order.legacyAllocated)),
    );
    const applied = Decimal.min(dueBeforePrepayment, remainingPrepayment);
    remainingPrepayment = remainingPrepayment.minus(applied);
    appliedTotal = appliedTotal.plus(applied);

    return {
      id: order.id,
      orderNo: order.orderNo,
      effectiveAmount: asNumber(money(order.effectiveAmount)),
      boundCash: asNumber(money(order.boundCash)),
      explicitRefunds: asNumber(money(order.explicitRefunds)),
      legacyAllocated: asNumber(money(order.legacyAllocated)),
      dueBeforePrepayment: asNumber(dueBeforePrepayment),
      prepaymentApplied: asNumber(applied),
      pendingAmount: asNumber(dueBeforePrepayment.minus(applied)),
      dueDate: order.dueDate,
      createdAt: order.createdAt,
    };
  });

  return {
    orders,
    prepaymentApplied: asNumber(appliedTotal),
    remainingPrepayment: asNumber(remainingPrepayment),
    frozen: Boolean(input.frozen),
    anomalies: [...(input.anomalies ?? [])],
  };
};
