import {
  calcOrderEffectiveAmount,
  calcPendingAmount,
  calculateReturnedLineAmount,
  sumMoney,
} from './financeCalculation';

type PurchaseAmountItemLike = {
  supplierId?: number | null;
  amount?: number | string | null;
  returnedQty?: number | null;
  quantity?: number | string | null;
  price?: number | string | null;
};

type PurchaseAmountOrderLike = {
  supplierId?: number | null;
  totalAmount?: number | string | null;
  items?: PurchaseAmountItemLike[] | null;
};

export const FINANCIAL_SALES_ORDER_STATUSES = [
  'completed',
  'partially_returned',
  'fully_returned',
] as const;

export const FINANCIAL_PURCHASE_ORDER_STATUSES = [
  'completed',
  'partially_returned',
  'fully_returned',
] as const;

export const FINANCIAL_SALES_ORDER_STATUS_SQL = FINANCIAL_SALES_ORDER_STATUSES.map(
  (status) => `'${status}'`,
).join(', ');

const getPurchaseOrderItems = (order: PurchaseAmountOrderLike): PurchaseAmountItemLike[] =>
  Array.isArray(order.items) ? order.items : [];

export const getPurchaseOrderItemsTotal = (order: PurchaseAmountOrderLike): number =>
  sumMoney(getPurchaseOrderItems(order).map((item) => item.amount));

export const getPurchaseOrderMainSupplierExtraAmount = (order: PurchaseAmountOrderLike): number => {
  const items = getPurchaseOrderItems(order);
  if (!items.length) {
    return 0;
  }

  const extraAmount = calcPendingAmount(order.totalAmount, getPurchaseOrderItemsTotal(order));
  return extraAmount > 0 ? extraAmount : 0;
};

export const getPurchaseOrderSupplierBaseAmount = (
  order: PurchaseAmountOrderLike,
  supplierId: number,
): number => {
  const normalizedSupplierId = Number(supplierId);
  const items = getPurchaseOrderItems(order);

  if (!items.length) {
    return Number(order.supplierId) === normalizedSupplierId ? sumMoney([order.totalAmount]) : 0;
  }

  const supplierItemTotal = sumMoney(
    items
      .filter((item) => Number(item.supplierId ?? order.supplierId) === normalizedSupplierId)
      .map((item) => item.amount),
  );

  if (Number(order.supplierId) === normalizedSupplierId) {
    return sumMoney([supplierItemTotal, getPurchaseOrderMainSupplierExtraAmount(order)]);
  }

  return supplierItemTotal;
};

export const getPurchaseOrderSupplierReturnedAmount = (
  order: PurchaseAmountOrderLike,
  supplierId: number,
): number =>
  sumMoney(
    getPurchaseOrderItems(order)
      .filter((item) => Number(item.supplierId ?? order.supplierId) === Number(supplierId))
      .map((item) => calculateReturnedLineAmount(item, item.returnedQty)),
  );

export const getPurchaseOrderSupplierEffectiveAmount = (
  order: PurchaseAmountOrderLike,
  supplierId: number,
): number =>
  calcOrderEffectiveAmount(
    getPurchaseOrderSupplierBaseAmount(order, supplierId),
    getPurchaseOrderSupplierReturnedAmount(order, supplierId),
  );
