import type { SalesOrderStatusType } from "../types/order-status";
export interface StatusConfig {
    text: string;
    color: string;
}
export declare const SALES_ORDER_STATUS_CONFIG: Record<string, StatusConfig>;
export declare const DELIVERY_STATUS_CONFIG: Record<string, StatusConfig>;
export declare const getSalesOrderStatusText: (status: SalesOrderStatusType) => string;
export declare const getSalesOrderStatusColor: (status: SalesOrderStatusType) => string;
