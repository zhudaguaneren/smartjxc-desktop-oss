import { SalesOrderStatus, DeliveryStatusType } from "../types/order-status";
import type {
  SalesOrderStatusType,
  DeliveryStatusTypeValue,
} from "../types/order-status";

export interface StatusConfig {
  text: string;
  color: string;
}

// 销售订单状态配置
export const SALES_ORDER_STATUS_CONFIG: Record<string, StatusConfig> = {
  [SalesOrderStatus.DRAFT]: { text: "草稿", color: "default" },
  [SalesOrderStatus.IN_PROGRESS]: { text: "进行中", color: "cyan" },
  [SalesOrderStatus.COMPLETED]: { text: "已完成", color: "success" },
  [SalesOrderStatus.PARTIALLY_RETURNED]: { text: "部分退货", color: "warning" },
  [SalesOrderStatus.FULLY_RETURNED]: { text: "全部退货", color: "error" },
  [SalesOrderStatus.CANCELLED]: { text: "已取消", color: "error" },
};

// 送货状态配置
export const DELIVERY_STATUS_CONFIG: Record<string, StatusConfig> = {
  [DeliveryStatusType.PENDING]: { text: "待送货", color: "default" },
  [DeliveryStatusType.PARTIAL]: { text: "部分送货", color: "warning" },
  [DeliveryStatusType.COMPLETED]: { text: "送货完成", color: "success" },
};

export const getSalesOrderStatusText = (
  status: SalesOrderStatusType,
): string => {
  return SALES_ORDER_STATUS_CONFIG[status]?.text || status;
};

export const getSalesOrderStatusColor = (
  status: SalesOrderStatusType,
): string => {
  return SALES_ORDER_STATUS_CONFIG[status]?.color || "default";
};
