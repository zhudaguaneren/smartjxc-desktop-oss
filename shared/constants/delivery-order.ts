import { DeliveryOrderStatus } from '../types/order-status';
import type { DeliveryOrderStatusType } from '../types/order-status';
import type { StatusConfig } from './sales-order';

export const DELIVERY_ORDER_STATUS_CONFIG: Record<string, StatusConfig> = {
  [DeliveryOrderStatus.PENDING]: { text: '待送货', color: 'processing' },
  [DeliveryOrderStatus.DELIVERED]: { text: '已送达', color: 'success' },
  [DeliveryOrderStatus.CANCELLED]: { text: '已取消', color: 'error' },
};

export const getDeliveryOrderStatusText = (status: DeliveryOrderStatusType): string => {
  return DELIVERY_ORDER_STATUS_CONFIG[status]?.text || status;
};

export const getDeliveryOrderStatusColor = (status: DeliveryOrderStatusType): string => {
  return DELIVERY_ORDER_STATUS_CONFIG[status]?.color || 'default';
};
