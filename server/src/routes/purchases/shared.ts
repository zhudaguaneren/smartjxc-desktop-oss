import type { PurchaseItem, PurchaseOrder } from '../../models';

export type CreatePurchaseBody = {
  supplierId?: number;
  items: Array<{
    purchaseItemId?: number;
    productId: number;
    quantity: number;
    price: number;
    supplierId?: number;
    taxRate?: number;
  }>;
  remark?: string;
  paymentTerms?: string;
  dueDate?: string | null;
  otherFees?: number | string;
};

export type PurchaseReturnItemPayload = {
  itemId?: number;
  productId: number;
  quantity: number;
  reason?: string;
  remark?: string;
};

export type PurchaseReturnPayload = {
  items?: PurchaseReturnItemPayload[];
  reason?: string;
  remark?: string;
};

export type PurchaseOrderDetailResponse = Record<string, unknown> & {
  items?: Array<Record<string, unknown>>;
  advanceDeliveryLinks?: Array<Record<string, unknown>>;
};

export type PurchaseOrderWithItems = PurchaseOrder & { items?: PurchaseItem[] };
export const getPurchaseOrderItems = (
  order: PurchaseOrderWithItems | null | undefined,
): PurchaseItem[] => (Array.isArray(order?.items) ? order.items : []);
