"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getSalesOrderStatusColor = exports.getSalesOrderStatusText = exports.DELIVERY_STATUS_CONFIG = exports.SALES_ORDER_STATUS_CONFIG = void 0;
const order_status_1 = require("../types/order-status");
// 销售订单状态配置
exports.SALES_ORDER_STATUS_CONFIG = {
    [order_status_1.SalesOrderStatus.DRAFT]: { text: "草稿", color: "default" },
    [order_status_1.SalesOrderStatus.IN_PROGRESS]: { text: "进行中", color: "cyan" },
    [order_status_1.SalesOrderStatus.COMPLETED]: { text: "已完成", color: "success" },
    [order_status_1.SalesOrderStatus.PARTIALLY_RETURNED]: { text: "部分退货", color: "warning" },
    [order_status_1.SalesOrderStatus.FULLY_RETURNED]: { text: "全部退货", color: "error" },
    [order_status_1.SalesOrderStatus.CANCELLED]: { text: "已取消", color: "error" },
};
// 送货状态配置
exports.DELIVERY_STATUS_CONFIG = {
    [order_status_1.DeliveryStatusType.PENDING]: { text: "待送货", color: "default" },
    [order_status_1.DeliveryStatusType.PARTIAL]: { text: "部分送货", color: "warning" },
    [order_status_1.DeliveryStatusType.COMPLETED]: { text: "送货完成", color: "success" },
};
const getSalesOrderStatusText = (status) => {
    return exports.SALES_ORDER_STATUS_CONFIG[status]?.text || status;
};
exports.getSalesOrderStatusText = getSalesOrderStatusText;
const getSalesOrderStatusColor = (status) => {
    return exports.SALES_ORDER_STATUS_CONFIG[status]?.color || "default";
};
exports.getSalesOrderStatusColor = getSalesOrderStatusColor;
