export declare const SalesOrderStatus: {
    readonly DRAFT: "draft";
    readonly IN_PROGRESS: "in_progress";
    readonly COMPLETED: "completed";
    readonly PARTIALLY_RETURNED: "partially_returned";
    readonly FULLY_RETURNED: "fully_returned";
    readonly CANCELLED: "cancelled";
};
export type SalesOrderStatusType = (typeof SalesOrderStatus)[keyof typeof SalesOrderStatus];
export declare const DeliveryStatusType: {
    readonly PENDING: "pending";
    readonly PARTIAL: "partial";
    readonly COMPLETED: "completed";
};
export type DeliveryStatusTypeValue = (typeof DeliveryStatusType)[keyof typeof DeliveryStatusType];
export declare const PurchaseOrderStatus: {
    readonly DRAFT: "draft";
    readonly COMPLETED: "completed";
    readonly PARTIALLY_RETURNED: "partially_returned";
    readonly FULLY_RETURNED: "fully_returned";
    readonly CANCELLED: "cancelled";
};
export type PurchaseOrderStatusType = (typeof PurchaseOrderStatus)[keyof typeof PurchaseOrderStatus];
export declare const DeliveryOrderStatus: {
    readonly PENDING: "pending";
    readonly DELIVERED: "delivered";
    readonly CANCELLED: "cancelled";
};
export type DeliveryOrderStatusType = (typeof DeliveryOrderStatus)[keyof typeof DeliveryOrderStatus];
export declare const QuoteStatus: {
    readonly DRAFT: "draft";
    readonly SENT: "sent";
    readonly ACCEPTED: "accepted";
    readonly REJECTED: "rejected";
    readonly EXPIRED: "expired";
    readonly CANCELLED: "cancelled";
    readonly CONVERTED: "converted";
};
export type QuoteStatusType = (typeof QuoteStatus)[keyof typeof QuoteStatus];
export declare const StockAdjustStatus: {
    readonly DRAFT: "draft";
    readonly CONFIRMED: "confirmed";
    readonly CANCELLED: "cancelled";
};
export type StockAdjustStatusType = (typeof StockAdjustStatus)[keyof typeof StockAdjustStatus];
