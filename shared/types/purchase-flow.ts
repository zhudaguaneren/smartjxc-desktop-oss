export interface SupplierBindingOption {
  id: number;
  name: string;
}

export interface PurchaseOrderItemPayload {
  purchaseItemId?: number;
  productId: number;
  quantity: number;
  price: number;
  supplierId?: number;
  taxRate?: number;
}

export interface CreatePurchasePayload {
  supplierId?: number;
  items: PurchaseOrderItemPayload[];
  remark?: string;
  paymentTerms?: string;
  dueDate?: string | null;
  otherFees?: number | string;
}

export interface PurchaseReturnItemPayload {
  itemId?: number;
  productId: number;
  quantity: number;
  reason?: string;
  remark?: string;
}

export interface PurchaseReturnPayload {
  items?: PurchaseReturnItemPayload[];
  reason?: string;
  remark?: string;
}
