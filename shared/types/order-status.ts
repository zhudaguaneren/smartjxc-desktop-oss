// 销售订单状态
export const SalesOrderStatus = {
  DRAFT: "draft",
  IN_PROGRESS: "in_progress",
  COMPLETED: "completed",
  PARTIALLY_RETURNED: "partially_returned",
  FULLY_RETURNED: "fully_returned",
  CANCELLED: "cancelled",
} as const;

export type SalesOrderStatusType =
  (typeof SalesOrderStatus)[keyof typeof SalesOrderStatus];

// 销售订单送货状态
export const DeliveryStatusType = {
  PENDING: "pending",
  PARTIAL: "partial",
  COMPLETED: "completed",
} as const;

export type DeliveryStatusTypeValue =
  (typeof DeliveryStatusType)[keyof typeof DeliveryStatusType];

// 采购订单状态
export const PurchaseOrderStatus = {
  DRAFT: "draft",
  COMPLETED: "completed",
  PARTIALLY_RETURNED: "partially_returned",
  FULLY_RETURNED: "fully_returned",
  CANCELLED: "cancelled",
} as const;

export type PurchaseOrderStatusType =
  (typeof PurchaseOrderStatus)[keyof typeof PurchaseOrderStatus];

// 送货订单状态
export const DeliveryOrderStatus = {
  PENDING: "pending",
  DELIVERED: "delivered",
  CANCELLED: "cancelled",
} as const;

export type DeliveryOrderStatusType =
  (typeof DeliveryOrderStatus)[keyof typeof DeliveryOrderStatus];

// 报价单状态
export const QuoteStatus = {
  DRAFT: "draft",
  SENT: "sent",
  ACCEPTED: "accepted",
  REJECTED: "rejected",
  EXPIRED: "expired",
  CANCELLED: "cancelled",
  CONVERTED: "converted",
} as const;

export type QuoteStatusType = (typeof QuoteStatus)[keyof typeof QuoteStatus];

// 库存调整单状态
export const StockAdjustStatus = {
  DRAFT: "draft",
  CONFIRMED: "confirmed",
  CANCELLED: "cancelled",
} as const;

export type StockAdjustStatusType =
  (typeof StockAdjustStatus)[keyof typeof StockAdjustStatus];
