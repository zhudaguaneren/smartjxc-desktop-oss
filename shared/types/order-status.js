"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.StockAdjustStatus = exports.QuoteStatus = exports.DeliveryOrderStatus = exports.PurchaseOrderStatus = exports.DeliveryStatusType = exports.SalesOrderStatus = void 0;
// 销售订单状态
exports.SalesOrderStatus = {
    DRAFT: "draft",
    IN_PROGRESS: "in_progress",
    COMPLETED: "completed",
    PARTIALLY_RETURNED: "partially_returned",
    FULLY_RETURNED: "fully_returned",
    CANCELLED: "cancelled",
};
// 销售订单送货状态
exports.DeliveryStatusType = {
    PENDING: "pending",
    PARTIAL: "partial",
    COMPLETED: "completed",
};
// 采购订单状态
exports.PurchaseOrderStatus = {
    DRAFT: "draft",
    COMPLETED: "completed",
    PARTIALLY_RETURNED: "partially_returned",
    FULLY_RETURNED: "fully_returned",
    CANCELLED: "cancelled",
};
// 送货订单状态
exports.DeliveryOrderStatus = {
    PENDING: "pending",
    DELIVERED: "delivered",
    CANCELLED: "cancelled",
};
// 报价单状态
exports.QuoteStatus = {
    DRAFT: "draft",
    SENT: "sent",
    ACCEPTED: "accepted",
    REJECTED: "rejected",
    EXPIRED: "expired",
    CANCELLED: "cancelled",
    CONVERTED: "converted",
};
// 库存调整单状态
exports.StockAdjustStatus = {
    DRAFT: "draft",
    CONFIRMED: "confirmed",
    CANCELLED: "cancelled",
};
