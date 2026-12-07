import type { QuoteStatusType } from '../types/order-status';
import type { StatusConfig } from './sales-order';

type QuoteCancelReasonConfig = {
  text: string;
};

export const QUOTE_STATUS_CONFIG: Record<QuoteStatusType, StatusConfig> = {
  draft: { text: '草稿', color: 'default' },
  sent: { text: '已发送', color: 'processing' },
  accepted: { text: '已接受', color: 'success' },
  rejected: { text: '已拒绝', color: 'error' },
  expired: { text: '已过期', color: 'warning' },
  cancelled: { text: '已作废', color: 'error' },
  converted: { text: '已转单', color: 'cyan' },
};

export const QUOTE_CANCEL_REASON_CONFIG: Record<string, QuoteCancelReasonConfig> = {
  customer_changed_mind: { text: '客户反悔' },
  pricing_expired: { text: '价格失效' },
  internal_terminated: { text: '内部终止' },
  other: { text: '其他' },
};

export type QuoteCancelReasonCode = keyof typeof QUOTE_CANCEL_REASON_CONFIG;

export const getQuoteStatusText = (status: QuoteStatusType): string => {
  return QUOTE_STATUS_CONFIG[status]?.text || status;
};

export const getQuoteStatusColor = (status: QuoteStatusType): string => {
  return QUOTE_STATUS_CONFIG[status]?.color || 'default';
};

export const getQuoteCancelReasonText = (code: string): string => {
  return QUOTE_CANCEL_REASON_CONFIG[code]?.text || code;
};
