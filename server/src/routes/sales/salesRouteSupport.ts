export * from '../../services/sales/salesDraftRules';
export { generateOrderNo } from '../../services/sales/salesOrderNumberService';
import { SalesOrder, SalesItem, Customer, Product } from '../../models';

export type SalesReturnItemPayload = {
  itemId?: number;
  productId: number;
  quantity: number;
  reason?: string;
};

export type SalesReturnPayload = {
  items?: SalesReturnItemPayload[];
  reason?: string;
  remark?: string;
};

export type SalesDetailProduct = Record<string, unknown> & {
  costPrice?: number | null;
};

export type SalesDetailItem = Record<string, unknown> & {
  snapshot_cost_price?: number | null;
  product?: SalesDetailProduct;
};

export type SalesOrderDetailResponse = Record<string, unknown> & {
  items?: SalesDetailItem[];
};
export type SalesOrderWithItems = SalesOrder & { items?: SalesItem[] };
export type SalesWhere = Record<string | symbol, unknown>;
export type SalesOrderListRow = SalesOrderDetailResponse & { id?: number | string };
export type SalesHistoryOrder = SalesOrder & {
  customer?: Customer | null;
};
export type SalesItemWithOrder = SalesItem & {
  order?: SalesHistoryOrder | null;
};
export type UnpaidOrderItem = SalesItem & {
  product?: Product | null;
};
export type SalesOrderWithCustomerAndItems = SalesOrder & {
  customer?: Customer | null;
  items?: UnpaidOrderItem[];
};
export type UnpaidOrderPaymentStatus = 'paid' | 'unpaid' | 'partial';
export type UnpaidOrderSummary = {
  id: number;
  orderNo: string;
  customerId: number;
  customerName: string;
  totalAmount: number;
  receivedAmount: number;
  unpaidAmount: number;
  paymentStatus: UnpaidOrderPaymentStatus;
  createdAt: Date;
  dueDate: string | null;
  items: Array<{
    productName: string | undefined;
    quantity: number;
    unit: string | undefined;
  }>;
};
export type ReconciliationTransaction = {
  date: Date;
  type: 'sales_order' | 'payment' | 'sales_return';
  documentNo: string;
  debit: number;
  credit: number;
  remark: string;
};

export type SalesReturnResponse = {
  success: true;
  message: string;
  refundRequired?: boolean;
  refundAmount?: number;
};

type JsonLike<T> = {
  toJSON(): T;
};

export const getSalesOrderItems = (order: SalesOrderWithItems | null | undefined): SalesItem[] =>
  Array.isArray(order?.items) ? order.items : [];

export const getSalesOrderItemsWithProduct = (
  order: SalesOrderWithCustomerAndItems | null | undefined,
): UnpaidOrderItem[] => (Array.isArray(order?.items) ? order.items : []);

export const stripLinkedPurchaseDraftJson = <T extends Record<string, unknown>>(
  value: T,
): Omit<T, 'linkedPurchaseDraftJson' | 'linkedPurchaseDraft'> => {
  const rest = { ...value };
  delete rest.linkedPurchaseDraftJson;
  delete rest.linkedPurchaseDraft;
  return rest;
};

// 保持既有导出名供普通创建/修改/详情调用，读响应已不再附带退役采购草稿。
export const attachLinkedPurchaseDraft = stripLinkedPurchaseDraftJson;

const hasToJSON = <T>(value: unknown): value is JsonLike<T> =>
  typeof value === 'object' &&
  value !== null &&
  'toJSON' in value &&
  typeof (value as { toJSON?: unknown }).toJSON === 'function';

export const toPlainObject = <T extends Record<string, unknown>>(value: T | JsonLike<T>): T =>
  hasToJSON<T>(value) ? value.toJSON() : value;

export const omitHistoricalLinkedCostFields = (item: SalesDetailItem): SalesDetailItem => {
  const publicItem = { ...item };
  delete publicItem.historicalLinkedCostAmount;
  delete publicItem.historicalLinkedCostQuantity;
  return publicItem;
};

export const stripSalesItemCostFields = <T extends { items?: SalesDetailItem[] }>(
  orderData: T,
): T => ({
  ...orderData,
  items: Array.isArray(orderData.items)
    ? orderData.items.map((item) => ({
        ...omitHistoricalLinkedCostFields(item),
        snapshot_cost_price: null,
        outboundCostAmount: null,
        product: item.product
          ? {
              ...item.product,
              costPrice: null,
            }
          : item.product,
      }))
    : orderData.items,
});
