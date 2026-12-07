import type { PurchaseOrderStatusType } from "../types/order-status";
import type { StatusConfig } from "./sales-order";
export declare const PURCHASE_ORDER_STATUS_CONFIG: Record<string, StatusConfig>;
export declare const getPurchaseOrderStatusText: (status: PurchaseOrderStatusType) => string;
export declare const getPurchaseOrderStatusColor: (status: PurchaseOrderStatusType) => string;
