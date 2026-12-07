import type { QuoteStatusType } from '../types/order-status';
import type { StatusConfig } from './sales-order';
type QuoteCancelReasonConfig = {
    text: string;
};
export declare const QUOTE_STATUS_CONFIG: Record<QuoteStatusType, StatusConfig>;
export declare const QUOTE_CANCEL_REASON_CONFIG: Record<string, QuoteCancelReasonConfig>;
export type QuoteCancelReasonCode = keyof typeof QUOTE_CANCEL_REASON_CONFIG;
export declare const getQuoteStatusText: (status: QuoteStatusType) => string;
export declare const getQuoteStatusColor: (status: QuoteStatusType) => string;
export declare const getQuoteCancelReasonText: (code: string) => string;
export {};
