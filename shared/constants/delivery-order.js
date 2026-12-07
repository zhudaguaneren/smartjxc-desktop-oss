"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getDeliveryOrderStatusColor = exports.getDeliveryOrderStatusText = exports.DELIVERY_ORDER_STATUS_CONFIG = void 0;
const order_status_1 = require("../types/order-status");
exports.DELIVERY_ORDER_STATUS_CONFIG = {
    [order_status_1.DeliveryOrderStatus.PENDING]: { text: '待送货', color: 'processing' },
    [order_status_1.DeliveryOrderStatus.DELIVERED]: { text: '已送达', color: 'success' },
    [order_status_1.DeliveryOrderStatus.CANCELLED]: { text: '已取消', color: 'error' },
};
const getDeliveryOrderStatusText = (status) => {
    return exports.DELIVERY_ORDER_STATUS_CONFIG[status]?.text || status;
};
exports.getDeliveryOrderStatusText = getDeliveryOrderStatusText;
const getDeliveryOrderStatusColor = (status) => {
    return exports.DELIVERY_ORDER_STATUS_CONFIG[status]?.color || 'default';
};
exports.getDeliveryOrderStatusColor = getDeliveryOrderStatusColor;
