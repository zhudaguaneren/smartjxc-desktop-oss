import { StockAdjustStatus } from '../types/order-status';
import type { StockAdjustStatusType } from '../types/order-status';
import type { StatusConfig } from './sales-order';

export const STOCK_ADJUST_STATUS_CONFIG: Record<string, StatusConfig> = {
  [StockAdjustStatus.DRAFT]: { text: '草稿', color: 'default' },
  [StockAdjustStatus.CONFIRMED]: { text: '已确认', color: 'success' },
  [StockAdjustStatus.CANCELLED]: { text: '已取消', color: 'error' },
};

export const STOCK_ADJUST_TYPE_CONFIG: Record<string, StatusConfig> = {
  profit: { text: '盘盈', color: 'success' },
  loss: { text: '盘亏', color: 'warning' },
  damage: { text: '报损', color: 'error' },
};

export const getStockAdjustStatusText = (status: StockAdjustStatusType): string => {
  return STOCK_ADJUST_STATUS_CONFIG[status]?.text || status;
};

export const getStockAdjustStatusColor = (status: StockAdjustStatusType): string => {
  return STOCK_ADJUST_STATUS_CONFIG[status]?.color || 'default';
};
