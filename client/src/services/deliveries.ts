/**
 * 发货管理服务
 */
import type { ApiResponse, ListResponse } from './api';
import request from '../utils/request';

// 发货单接口
export interface DeliveryCustomerSummary {
    id: number;
    name: string;
    shortName?: string;
}

export interface DeliverySalesOrderSummary {
    id: number;
    orderNo: string;
    totalAmount?: number;
    status?: string;
    snapshot_customer_name?: string;
}

export interface DeliveryCreatorSummary {
    id: number;
    username: string;
    realName?: string;
}

export interface DeliveryOrder {
    id: number;
    deliveryNo: string;
    salesOrderId: number;
    customerId: number;
    status: string;
    expectedDate?: string;
    deliveryDate?: string;
    deliveryAddress?: string;
    contactPerson?: string;
    contactPhone?: string;
    logisticsCompany?: string;
    trackingNo?: string;
    remark?: string;
    /** 详情接口返回的本批分摊金额；异常时为 null，不按单价重新计算。 */
    totalAmount?: number | null;
    amountError?: string;
    items: DeliveryItem[];
    salesOrder?: DeliverySalesOrderSummary;
    customer?: DeliveryCustomerSummary;
    creator?: DeliveryCreatorSummary;
    createdAt: string;
    updatedAt: string;
}

export interface DeliveryItem {
    id: number;
    salesItemId: number;
    productId: number;
    quantity: number;
    /** 详情接口按原销售行金额累计分摊的本批金额。 */
    amount?: number | null;
    snapshot_product_name?: string;
    snapshot_product_code?: string;
    snapshot_product_spec?: string;
    snapshot_product_unit?: string;
    product?: {
        id: number;
        name: string;
        code: string;
        spec?: string;
        unit?: string;
    };
    salesItem?: {
        id: number;
        quantity: number;
        receivedQty?: number;
        deliveredQty?: number;
        price?: number;
        amount?: number;
    };
}

export interface DeliveryProgressItem {
    salesItemId: number;
    productId: number;
    quantity: number;
    receivedQty: number;
    deliveredQty: number;
    remainingQty: number;
    reservedQty: number;
    availableQty: number;
}

export interface DeliveryProgressResponse {
    progress: DeliveryProgressItem[] | null;
    deliveryStatus?: string | null;
}

/** 同一销售行的身份和原数量在详情与送货读投影中必须一致。 */
export const matchDeliveryProgress = (
    items: ReadonlyArray<Pick<DeliveryProgressItem, 'productId' | 'quantity'> & { id: number }>,
    progress: DeliveryProgressItem[],
): ReadonlyMap<number, DeliveryProgressItem> => {
    const salesItems = new Map(items.map((item) => [item.id, item]));
    const progressByItemId = new Map<number, DeliveryProgressItem>();
    for (const row of progress) {
        const item = salesItems.get(row?.salesItemId);
        if (
            !item ||
            progressByItemId.has(row.salesItemId) ||
            row.productId !== item.productId ||
            row.quantity !== item.quantity ||
            !Number.isSafeInteger(row.receivedQty) ||
            !Number.isSafeInteger(row.deliveredQty) ||
            !Number.isSafeInteger(row.remainingQty) ||
            row.remainingQty < 0 ||
            !Number.isSafeInteger(row.reservedQty) ||
            row.reservedQty < 0 ||
            !Number.isSafeInteger(row.availableQty) ||
            row.availableQty < 0
        ) {
            throw new Error('送货额度与销售明细不匹配，请重新加载');
        }
        progressByItemId.set(row.salesItemId, row);
    }
    if (progressByItemId.size !== items.length) {
        throw new Error('送货额度与销售明细不匹配，请重新加载');
    }
    return progressByItemId;
};

export const deliveryService = {
    /** 获取发货单列表 */
    async getDeliveries(params?: {
        page?: number;
        pageSize?: number;
        keyword?: string;
        status?: string;
        salesOrderId?: string | number;
        customerId?: string | number;
        startDate?: string;
        endDate?: string;
    }): Promise<ApiResponse<ListResponse<DeliveryOrder>>> {
        return request.get('/deliveries', { params });
    },

    /** 获取发货单详情 */
    async getDeliveryById(id: number): Promise<ApiResponse<DeliveryOrder>> {
        return request.get(`/deliveries/${id}`);
    },

    /** 获取销售单各明细的待送占用和可创建额度 */
    async getDeliveryProgress(salesOrderId: number): Promise<ApiResponse<DeliveryProgressResponse>> {
        return request.get(`/deliveries/by-sales/${salesOrderId}`);
    },

    /** 创建发货单 */
    async createDelivery(data: {
        salesOrderId: number;
        items: Array<{ productId?: number; salesItemId?: number; quantity: number }>;
        logisticsCompany?: string;
        trackingNo?: string;
        expectedDate?: string;
        deliveryAddress?: string;
        contactPerson?: string;
        contactPhone?: string;
        remark?: string;
    }): Promise<ApiResponse<DeliveryOrder>> {
        return request.post('/deliveries', data);
    },

    /** 确认发货 */
    async confirmDelivery(id: number): Promise<ApiResponse> {
        return request.post(`/deliveries/${id}/deliver`);
    },

    /** 取消发货单 */
    async cancelDelivery(id: number, reason?: string): Promise<ApiResponse> {
        return request.post(`/deliveries/${id}/cancel`, { reason });
    },
};
