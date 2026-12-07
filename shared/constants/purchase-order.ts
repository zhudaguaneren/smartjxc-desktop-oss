import { PurchaseOrderStatus } from "../types/order-status";
import type { PurchaseOrderStatusType } from "../types/order-status";
import type { StatusConfig } from "./sales-order";

export const PURCHASE_ORDER_STATUS_CONFIG: Record<string, StatusConfig> = {
  [PurchaseOrderStatus.DRAFT]: { text: "草稿", color: "default" },
  [PurchaseOrderStatus.COMPLETED]: { text: "已完成", color: "success" },
  [PurchaseOrderStatus.PARTIALLY_RETURNED]: {
    text: "部分退货",
    color: "warning",
  },
  [PurchaseOrderStatus.FULLY_RETURNED]: { text: "全部退货", color: "error" },
  [PurchaseOrderStatus.CANCELLED]: { text: "已取消", color: "error" },
};

export const getPurchaseOrderStatusText = (
  status: PurchaseOrderStatusType,
): string => {
  return PURCHASE_ORDER_STATUS_CONFIG[status]?.text || status;
};

export const getPurchaseOrderStatusColor = (
  status: PurchaseOrderStatusType,
): string => {
  return PURCHASE_ORDER_STATUS_CONFIG[status]?.color || "default";
};
