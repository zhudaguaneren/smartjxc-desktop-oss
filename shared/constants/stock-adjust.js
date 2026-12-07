"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getStockAdjustStatusColor = exports.getStockAdjustStatusText = exports.STOCK_ADJUST_TYPE_CONFIG = exports.STOCK_ADJUST_STATUS_CONFIG = void 0;
const order_status_1 = require("../types/order-status");
exports.STOCK_ADJUST_STATUS_CONFIG = {
    [order_status_1.StockAdjustStatus.DRAFT]: { text: '草稿', color: 'default' },
    [order_status_1.StockAdjustStatus.CONFIRMED]: { text: '已确认', color: 'success' },
    [order_status_1.StockAdjustStatus.CANCELLED]: { text: '已取消', color: 'error' },
};
exports.STOCK_ADJUST_TYPE_CONFIG = {
    profit: { text: '盘盈', color: 'success' },
    loss: { text: '盘亏', color: 'warning' },
    damage: { text: '报损', color: 'error' },
};
const getStockAdjustStatusText = (status) => {
    return exports.STOCK_ADJUST_STATUS_CONFIG[status]?.text || status;
};
exports.getStockAdjustStatusText = getStockAdjustStatusText;
const getStockAdjustStatusColor = (status) => {
    return exports.STOCK_ADJUST_STATUS_CONFIG[status]?.color || 'default';
};
exports.getStockAdjustStatusColor = getStockAdjustStatusColor;
