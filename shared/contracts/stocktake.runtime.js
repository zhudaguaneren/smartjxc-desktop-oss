"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.STOCKTAKE_STATUS_LABELS = exports.STOCKTAKE_STATUSES = exports.MAX_STOCKTAKE_ITEMS = void 0;
exports.MAX_STOCKTAKE_ITEMS = 2000;
exports.STOCKTAKE_STATUSES = [
    "draft",
    "pending",
    "confirmed",
    "cancelled",
];
exports.STOCKTAKE_STATUS_LABELS = {
    draft: "盘点中",
    pending: "待复核",
    confirmed: "已入账",
    cancelled: "已取消",
};
