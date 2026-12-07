import type {
  OrderItemReadDto,
  PurchaseOrderDetailDto,
  SalesOrderDetailDto,
} from '../../../shared/contracts/order-read';
import {
  calculateReturnedLineAmount,
  calcOrderEffectiveAmount,
  calcPendingAmount,
  sumMoney,
} from '../utils/financeCalculation';

const finiteNumber = (value: unknown, field: string): number => {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') {
    throw new Error(`单据读取字段 ${field} 不是数字`);
  }
  const result = Number(value);
  if (!Number.isFinite(result)) throw new Error(`单据读取字段 ${field} 不是有限数字`);
  return result;
};

const dateString = (value: unknown, field: string): string => {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  if (typeof value === 'string' && value.trim() && Number.isFinite(Date.parse(value))) return value;
  throw new Error(`单据读取字段 ${field} 不是有效日期`);
};

const nullableDate = (value: unknown, field: string): string | null =>
  value === null || value === undefined ? null : dateString(value, field);

function readItems(
  value: unknown,
): Array<Record<string, unknown> & OrderItemReadDto & { amount: number }> {
  if (!Array.isArray(value)) throw new Error('单据读取缺少明细');
  return value.map((item: Record<string, unknown>) => ({
    ...item,
    id: finiteNumber(item.id, 'items.id'),
    productId: finiteNumber(item.productId, 'items.productId'),
    quantity: finiteNumber(item.quantity, 'items.quantity'),
    price: finiteNumber(item.price, 'items.price'),
    amount: finiteNumber(item.amount, 'items.amount'),
    returnedQty:
      item.returnedQty === null || item.returnedQty === undefined
        ? 0
        : finiteNumber(item.returnedQty, 'items.returnedQty'),
    ...(item.receivedQty === null || item.receivedQty === undefined
      ? {}
      : { receivedQty: finiteNumber(item.receivedQty, 'items.receivedQty') }),
    ...(item.deliveredQty === null || item.deliveredQty === undefined
      ? {}
      : { deliveredQty: finiteNumber(item.deliveredQty, 'items.deliveredQty') }),
  }));
}

/** 保留已有扩展字段和 HTTP 外层，只规范已建立共享契约的读取字段。 */
export function toSalesOrderDetailDto<T extends Record<string, unknown>>(
  row: T,
): Omit<T, keyof SalesOrderDetailDto> & SalesOrderDetailDto {
  return {
    ...row,
    id: finiteNumber(row.id, 'id'),
    orderNo: String(row.orderNo),
    customerId: finiteNumber(row.customerId, 'customerId'),
    status: row.status as SalesOrderDetailDto['status'],
    totalAmount: finiteNumber(row.totalAmount, 'totalAmount'),
    ...(row.receivedAmount === undefined
      ? {}
      : { receivedAmount: finiteNumber(row.receivedAmount, 'receivedAmount') }),
    ...(row.returnedAmount === undefined
      ? {}
      : { returnedAmount: finiteNumber(row.returnedAmount, 'returnedAmount') }),
    ...(row.settlementCostAmount === undefined
      ? {}
      : { settlementCostAmount: finiteNumber(row.settlementCostAmount, 'settlementCostAmount') }),
    createdAt: dateString(row.createdAt, 'createdAt'),
    updatedAt: dateString(row.updatedAt, 'updatedAt'),
    orderDate: nullableDate(row.orderDate, 'orderDate'),
    dueDate: nullableDate(row.dueDate, 'dueDate'),
    items: readItems(row.items),
  };
}

export function toPurchaseOrderDetailDto<T extends Record<string, unknown>>(
  row: T,
): Omit<T, keyof PurchaseOrderDetailDto> & PurchaseOrderDetailDto {
  const items = readItems(row.items);
  const totalAmount = finiteNumber(row.totalAmount, 'totalAmount');
  const paidAmount = finiteNumber(row.paidAmount, 'paidAmount');
  const returnedAmount = sumMoney(
    items.map((item) => calculateReturnedLineAmount(item, item.returnedQty)),
  );
  const effectiveAmount = calcOrderEffectiveAmount(totalAmount, returnedAmount);
  return {
    ...row,
    id: finiteNumber(row.id, 'id'),
    orderNo: String(row.orderNo),
    supplierId: finiteNumber(row.supplierId, 'supplierId'),
    status: row.status as PurchaseOrderDetailDto['status'],
    totalAmount,
    paidAmount,
    returnedAmount,
    effectiveAmount,
    pendingAmount: Math.max(0, calcPendingAmount(effectiveAmount, paidAmount)),
    createdAt: dateString(row.createdAt, 'createdAt'),
    updatedAt: dateString(row.updatedAt, 'updatedAt'),
    dueDate: nullableDate(row.dueDate, 'dueDate'),
    items,
  };
}
