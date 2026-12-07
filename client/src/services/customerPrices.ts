/**
 * 客户专属价格服务
 */
import type { ApiResponse } from './api';
import request from '../utils/request';
import type { Product } from './products';

export type CustomerPriceProduct = Pick<
    Product,
    'id' | 'name' | 'code' | 'unit' | 'spec' | 'salePrice' | 'costPrice'
>;

// 客户专属价格接口
export interface CustomerPrice {
    id: number;
    customerId: number;
    productId: number;
    price: number;
    remark?: string;
    product?: CustomerPriceProduct;
    createdAt?: string;
    updatedAt?: string;
}

export interface CustomerPriceSaveItem {
    productId: number;
    price: number;
    remark?: string;
}

export interface CustomerPriceSaveResult {
    productId: number;
    price: number;
    created: boolean | null;
}

export const customerPriceService = {
    /** 获取客户专属价格列表 */
    async getCustomerPrices(customerId: number, options?: { silentError?: boolean }): Promise<ApiResponse<CustomerPrice[]>> {
        return request.get(`/customer-prices/${customerId}`, options);
    },

    /** 批量保存客户专属价格 */
    async saveCustomerPrices(
        customerId: number,
        prices: CustomerPriceSaveItem[],
        options?: { silentError?: boolean },
    ): Promise<ApiResponse<CustomerPriceSaveResult[]>> {
        return request.post('/customer-prices', {
            customerId,
            prices,
        }, options);
    },

    /** 删除客户专属价格 */
    async deleteCustomerPrice(id: number, options?: { silentError?: boolean }): Promise<ApiResponse> {
        return request.delete(`/customer-prices/${id}`, options);
    },
};
