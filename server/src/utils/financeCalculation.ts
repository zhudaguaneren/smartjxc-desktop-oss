import Decimal from 'decimal.js';

type NumericLike = number | string | null | undefined;

export type PaymentAllocationOrder = {
  id: number;
  effectiveAmount: NumericLike;
  settledAmount?: NumericLike;
};

export type PaymentAllocation = {
  orderId: number;
  amount: number;
};

export type PaymentAllocationResult = {
  allocations: PaymentAllocation[];
  unallocatedAmount: number;
};

const toDecimal = (value: NumericLike): Decimal => new Decimal(value ?? 0);

const toMoneyNumber = (value: Decimal): number =>
  value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();

export const calcOrderEffectiveAmount = (
  totalAmount: NumericLike,
  returnedAmount: NumericLike,
): number => toMoneyNumber(toDecimal(totalAmount).minus(toDecimal(returnedAmount)));

export const calcPendingAmount = (
  effectiveAmount: NumericLike,
  settledAmount: NumericLike,
): number => toMoneyNumber(toDecimal(effectiveAmount).minus(toDecimal(settledAmount)));

export const calcReceivableBalance = (
  currentBalance: NumericLike,
  amount: NumericLike,
  isReturn: boolean,
): number => {
  const balance = toDecimal(currentBalance);
  const delta = toDecimal(amount);
  return toMoneyNumber(isReturn ? balance.minus(delta) : balance.plus(delta));
};

export const calcBalanceAfterPayment = (currentBalance: NumericLike, amount: NumericLike): number =>
  toMoneyNumber(toDecimal(currentBalance).minus(toDecimal(amount)));

export const calcBalanceAfterReturn = (currentBalance: NumericLike, amount: NumericLike): number =>
  calcReceivableBalance(currentBalance, amount, true);

export const sumMoney = (values: NumericLike[]): number =>
  toMoneyNumber(values.reduce((total, value) => total.plus(toDecimal(value)), new Decimal(0)));

export const minMoney = (left: NumericLike, right: NumericLike): number =>
  toMoneyNumber(Decimal.min(toDecimal(left), toDecimal(right)));

export const calcWeightedCostPrice = (input: {
  beforeQty: NumericLike;
  beforeCostPrice: NumericLike;
  inQty: NumericLike;
  inPrice: NumericLike;
}): number => {
  const beforeQty = toDecimal(input.beforeQty);
  const inQty = toDecimal(input.inQty);
  const inPrice = toDecimal(input.inPrice);

  if (beforeQty.lte(0)) {
    return toMoneyNumber(inPrice);
  }

  const totalQty = beforeQty.plus(inQty);
  if (totalQty.lte(0)) {
    return toMoneyNumber(inPrice);
  }

  const weightedCost = beforeQty
    .mul(toDecimal(input.beforeCostPrice))
    .plus(inQty.mul(inPrice))
    .div(totalQty);

  return toMoneyNumber(weightedCost);
};

export const calcRefundDue = (input: {
  receivedAmount: NumericLike;
  totalAmount: NumericLike;
  returnedAmount: NumericLike;
}): number => {
  const remainingEffectiveAmount = Decimal.max(
    0,
    toDecimal(input.totalAmount).minus(toDecimal(input.returnedAmount)),
  );
  const refundDue = toDecimal(input.receivedAmount).minus(remainingEffectiveAmount);
  return refundDue.gt(0) ? toMoneyNumber(refundDue) : 0;
};

export const calcProfitRate = (salesAmount: NumericLike, costAmount: NumericLike): number => {
  const sales = toDecimal(salesAmount);
  if (sales.lte(0)) {
    return 0;
  }

  return toMoneyNumber(sales.minus(toDecimal(costAmount)).div(sales).mul(100));
};

// 成交单价与明细 DECIMAL(10,2) 一致，必须先舍入单价再计算金额。
export const normalizeUnitPrice = (price: NumericLike): number => toMoneyNumber(toDecimal(price));

export const calculateLineTotal = (price: NumericLike, quantity: NumericLike): number =>
  toMoneyNumber(toDecimal(normalizeUnitPrice(price)).mul(toDecimal(quantity)));

export const calculateItemsTotal = (
  items: { price: NumericLike; quantity: NumericLike }[],
): number => sumMoney(items.map((item) => calculateLineTotal(item.price, item.quantity)));

// 按原成交行金额分摊累计退货，消除历史单价舍入和分次退货的分币误差。
export const calculateReturnedLineAmount = (
  item: { amount?: NumericLike; quantity?: NumericLike; price?: NumericLike },
  returnedQuantity: NumericLike,
): number => {
  const quantity = toDecimal(item.quantity);
  const returned = Decimal.max(0, toDecimal(returnedQuantity));
  if (quantity.gt(0) && item.amount !== null && item.amount !== undefined) {
    return toMoneyNumber(
      Decimal.max(0, toDecimal(item.amount)).mul(Decimal.min(returned, quantity)).div(quantity),
    );
  }
  return calculateLineTotal(item.price, returned.toNumber());
};

export const allocatePaymentToOrders = (input: {
  amount: NumericLike;
  explicitOrderId?: number;
  orders: PaymentAllocationOrder[];
}): PaymentAllocationResult => {
  let remainingAmount = toDecimal(input.amount);
  const allocations: PaymentAllocation[] = [];

  const ordered = [...input.orders];
  if (input.explicitOrderId !== undefined) {
    ordered.sort((left, right) => {
      if (left.id === input.explicitOrderId) return -1;
      if (right.id === input.explicitOrderId) return 1;
      return 0;
    });
  }

  for (const order of ordered) {
    if (remainingAmount.lte(0)) {
      break;
    }

    const pendingAmount = toDecimal(calcPendingAmount(order.effectiveAmount, order.settledAmount));
    if (pendingAmount.lte(0)) {
      continue;
    }

    const allocatedAmount = Decimal.min(remainingAmount, pendingAmount);
    allocations.push({ orderId: order.id, amount: toMoneyNumber(allocatedAmount) });
    remainingAmount = remainingAmount.minus(allocatedAmount);
  }

  return {
    allocations,
    unallocatedAmount: toMoneyNumber(remainingAmount),
  };
};
