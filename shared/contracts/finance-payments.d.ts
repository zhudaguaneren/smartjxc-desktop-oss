export interface PaymentAllocationResponse {
  allocatedOrders: { orderId: number; orderNo: string; amount: number }[];
  prepaymentAmount: number;
}

export interface PaymentRequest {
  amount: number;
  paymentMethod?: string;
  remark?: string;
}

export interface CustomerPaymentRequest extends PaymentRequest {
  customerId: number;
  salesOrderId?: number;
  /** 与单订单 ID 互斥；空数组自动分摊，超额部分记录预收款。 */
  salesOrderIds?: number[];
}

export interface SupplierPaymentRequest extends PaymentRequest {
  supplierId: number;
  purchaseOrderId?: number;
  /** 与单订单 ID 互斥；空数组自动分摊，超额部分记录预付款。 */
  purchaseOrderIds?: number[];
}
