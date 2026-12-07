"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPurchaseOrderStatusColor = exports.getPurchaseOrderStatusText = exports.PURCHASE_ORDER_STATUS_CONFIG = void 0;
const order_status_1 = require("../types/order-status");
exports.PURCHASE_ORDER_STATUS_CONFIG = {
    [order_status_1.PurchaseOrderStatus.DRAFT]: { text: "草稿", color: "default" },
    [order_status_1.PurchaseOrderStatus.COMPLETED]: { text: "已完成", color: "success" },
    [order_status_1.PurchaseOrderStatus.PARTIALLY_RETURNED]: {
        text: "部分退货",
        color: "warning",
    },
    [order_status_1.PurchaseOrderStatus.FULLY_RETURNED]: { text: "全部退货", color: "error" },
    [order_status_1.PurchaseOrderStatus.CANCELLED]: { text: "已取消", color: "error" },
};
const getPurchaseOrderStatusText = (status) => {
    return exports.PURCHASE_ORDER_STATUS_CONFIG[status]?.text || status;
};
exports.getPurchaseOrderStatusText = getPurchaseOrderStatusText;
const getPurchaseOrderStatusColor = (status) => {
    return exports.PURCHASE_ORDER_STATUS_CONFIG[status]?.color || "default";
};
exports.getPurchaseOrderStatusColor = getPurchaseOrderStatusColor;
