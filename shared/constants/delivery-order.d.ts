import type { DeliveryOrderStatusType } from '../types/order-status';
import type { StatusConfig } from './sales-order';
export declare const DELIVERY_ORDER_STATUS_CONFIG: Record<string, StatusConfig>;
export declare const getDeliveryOrderStatusText: (status: DeliveryOrderStatusType) => string;
export declare const getDeliveryOrderStatusColor: (status: DeliveryOrderStatusType) => string;
