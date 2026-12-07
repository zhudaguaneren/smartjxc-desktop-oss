/**
 * 报价单管理服务
 */
import type { ApiResponse, ListResponse } from './api';
import request from '../utils/request';

export type QuoteStatus =
    | 'draft'
    | 'sent'
    | 'accepted'
    | 'rejected'
    | 'expired'
    | 'cancelled'
    | 'converted';

// 报价单接口
export interface QuoteCustomerSummary {
    id: number;
    name: string;
    shortName?: string;
    code?: string;
    contact?: string;
    phone?: string;
    address?: string;
}

export interface QuoteOrder {
    id: number;
    quoteNo: string;
    quoteNumber?: string;
    customerId: number;
    customerName?: string;
    customerShortName?: string;
    customerAddress?: string;
    snapshot_customer_name?: string;
    snapshot_customer_short_name?: string;
    contactPerson?: string;
    contactPhone?: string;
    snapshot_customer_contact?: string;
    snapshot_customer_phone?: string;
    snapshot_customer_address?: string;
    status: QuoteStatus | string;
    totalAmount: number;
    validUntil?: string;
    remark?: string;
    cancelReason?: string | null;
    cancelReasonCode?: string | null;
    items: QuoteItem[];
    customer?: QuoteCustomerSummary;
    creator?: {
        id: number;
        username: string;
        realName?: string;
    };
    convertedOrderId?: number | null;
    convertedOrder?: {
        id: number;
        orderNo: string;
    };
    salesOrderId?: number | null;
    createdAt: string;
    updatedAt: string;
}

export interface QuoteItem {
    id: number;
    productId: number;
    quantity: number;
    price: number;
    amount?: number;
    remark?: string;
    productName?: string;
    productCode?: string;
    productSpec?: string;
    unit?: string;
    snapshot_product_name?: string;
    snapshot_product_code?: string;
    snapshot_product_spec?: string;
    snapshot_product_unit?: string;
    product?: {
        id: number;
        name: string;
        code: string;
        unit?: string;
        spec?: string;
    };
}

export interface QuoteMutationPayload {
    customerId: number;
    contactPerson?: string;
    contactPhone?: string;
    items: Array<{
        productId: number;
        quantity: number;
        price: number;
        remark?: string;
    }>;
    validUntil?: string;
    remark?: string;
    status?: 'draft' | 'sent';
}

export interface QuoteConversionResult {
    quote: QuoteOrder;
    salesOrder: {
        id: number;
        orderNo: string;
        status?: string;
    };
}

export interface QuoteSummaryStats {
    totalCount: number;
    totalAmount: number;
    draftCount: number;
    acceptedCount: number;
}

export interface QuoteListPayload extends ListResponse<QuoteOrder> {
    summary?: QuoteSummaryStats;
}

export const quoteService = {
    /** 获取报价单列表 */
    async getQuotes(params?: {
        page?: number;
        pageSize?: number;
        keyword?: string;
        status?: string;
        customerId?: number;
        startDate?: string;
        endDate?: string;
    }): Promise<ApiResponse<QuoteListPayload>> {
        return request.get('/quotes', { params });
    },

    /** 获取报价单详情 */
    async getQuoteById(id: number): Promise<ApiResponse<QuoteOrder>> {
        return request.get(`/quotes/${id}`);
    },

    /** 创建报价单 */
    async createQuote(data: QuoteMutationPayload): Promise<ApiResponse<QuoteOrder>> {
        return request.post('/quotes', data);
    },

    /** 更新报价单 */
    async updateQuote(
        id: number,
        data: Partial<QuoteMutationPayload>
    ): Promise<ApiResponse<QuoteOrder>> {
        return request.put(`/quotes/${id}`, data);
    },

    /** 更新报价单状态 */
    async updateQuoteStatus(
        id: number,
        status: string,
        reasonCode?: string,
        reason?: string
    ): Promise<ApiResponse> {
        return request.patch(`/quotes/${id}/status`, { status, reasonCode, reason });
    },

    /** 删除报价单 */
    async deleteQuote(id: number): Promise<ApiResponse> {
        return request.delete(`/quotes/${id}`);
    },

    /** 转换为销售单 */
    async convertToSalesOrder(id: number): Promise<ApiResponse<QuoteConversionResult>> {
        return request.post(`/quotes/${id}/convert`);
    },
};
