export interface SalesOrderItemPayload {
  itemId?: number;
  productId: number;
  quantity: number;
  price: number;
  remark?: string;
  itemRemark?: string;
  deliveryAddressId?: number;
  snapshot_branch_name?: string;
  snapshot_contact_person?: string;
  snapshot_contact_phone?: string;
  snapshot_address?: string;
}

export interface CreateSalesOrderPayload {
  customerId: number;
  items: SalesOrderItemPayload[];
  remark?: string;
  snapshot_customer_name?: string;
  snapshot_customer_contact?: string;
  snapshot_customer_phone?: string;
  snapshot_customer_address?: string;
  needSplitDelivery?: boolean;
}

export interface SalesReturnItemPayload {
  itemId?: number;
  productId: number;
  quantity: number;
  reason?: string;
}

export interface SalesReturnPayload {
  items?: SalesReturnItemPayload[];
  reason?: string;
  remark?: string;
}
