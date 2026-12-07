import type { SalesOrderStatusType, PurchaseOrderStatusType } from '../types/order-status.types';

/** 读取接口金额使用有限 JSON number；业务计算和两位舍入在服务端完成。 */
export interface OrderItemReadDto {
  id: number;
  productId: number;
  quantity: number;
  price: number;
  amount?: number;
  returnedQty?: number;
}

export interface SalesOrderReadDto {
  id: number;
  orderNo: string;
  customerId: number;
  status: SalesOrderStatusType;
  totalAmount: number;
  receivedAmount?: number;
  returnedAmount?: number;
  settlementCostAmount?: number;
  pendingAmount?: number;
  /** 日期为 ISO 字符串或 YYYY-MM-DD；没有业务日期明确返回 null。 */
  orderDate?: string | null;
  dueDate?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface SalesOrderDetailDto extends SalesOrderReadDto {
  createdAt: string;
  updatedAt: string;
  orderDate: string | null;
  dueDate: string | null;
  items: OrderItemReadDto[];
}

export interface PurchaseOrderReadDto {
  id: number;
  orderNo: string;
  supplierId: number;
  status: PurchaseOrderStatusType;
  totalAmount: number;
  paidAmount: number;
  pendingAmount?: number;
  returnedAmount?: number;
  effectiveAmount?: number;
  dueDate?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseOrderDetailDto extends PurchaseOrderReadDto {
  returnedAmount: number;
  effectiveAmount: number;
  pendingAmount: number;
  dueDate: string | null;
  items: Array<OrderItemReadDto & { amount: number }>;
}

/** 与付款命令相同的供应商账务投影；不能用订单表头已付金额替代。 */
export interface PurchasePaymentSummaryDto {
  supplierId: number;
  supplierName: string;
  paymentTerms: number;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  blocked: boolean;
}
