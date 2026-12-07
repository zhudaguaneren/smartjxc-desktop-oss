import type { StockAdjustStatusType } from '../types/order-status';
import type { StatusConfig } from './sales-order';
export declare const STOCK_ADJUST_STATUS_CONFIG: Record<string, StatusConfig>;
export declare const STOCK_ADJUST_TYPE_CONFIG: Record<string, StatusConfig>;
export declare const getStockAdjustStatusText: (status: StockAdjustStatusType) => string;
export declare const getStockAdjustStatusColor: (status: StockAdjustStatusType) => string;
