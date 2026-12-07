"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getQuoteCancelReasonText = exports.getQuoteStatusColor = exports.getQuoteStatusText = exports.QUOTE_CANCEL_REASON_CONFIG = exports.QUOTE_STATUS_CONFIG = void 0;
exports.QUOTE_STATUS_CONFIG = {
    draft: { text: '草稿', color: 'default' },
    sent: { text: '已发送', color: 'processing' },
    accepted: { text: '已接受', color: 'success' },
    rejected: { text: '已拒绝', color: 'error' },
    expired: { text: '已过期', color: 'warning' },
    cancelled: { text: '已作废', color: 'error' },
    converted: { text: '已转单', color: 'cyan' },
};
exports.QUOTE_CANCEL_REASON_CONFIG = {
    customer_changed_mind: { text: '客户反悔' },
    pricing_expired: { text: '价格失效' },
    internal_terminated: { text: '内部终止' },
    other: { text: '其他' },
};
const getQuoteStatusText = (status) => {
    return exports.QUOTE_STATUS_CONFIG[status]?.text || status;
};
exports.getQuoteStatusText = getQuoteStatusText;
const getQuoteStatusColor = (status) => {
    return exports.QUOTE_STATUS_CONFIG[status]?.color || 'default';
};
exports.getQuoteStatusColor = getQuoteStatusColor;
const getQuoteCancelReasonText = (code) => {
    return exports.QUOTE_CANCEL_REASON_CONFIG[code]?.text || code;
};
exports.getQuoteCancelReasonText = getQuoteCancelReasonText;
