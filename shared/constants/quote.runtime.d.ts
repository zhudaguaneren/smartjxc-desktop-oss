type QuoteCancelReasonConfig = {
    text: string;
};

export type QuoteCancelReasonCode = string;

export declare const QUOTE_STATUS_CONFIG: Record<string, {
    text: string;
    color: string;
}>;

export declare const QUOTE_CANCEL_REASON_CONFIG: Record<string, QuoteCancelReasonConfig>;

export declare const getQuoteStatusText: (status: string) => string;
export declare const getQuoteStatusColor: (status: string) => string;
export declare const getQuoteCancelReasonText: (code: string) => string;
