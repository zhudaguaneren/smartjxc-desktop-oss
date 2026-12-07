/**
 * 商品管理服务
 */
import type { ApiResponse, ListResponse } from './api';
import request from '../utils/request';

// 商品接口
export interface Product {
  id: number;
  name: string;
  code: string;
  categoryId?: number;
  category?: {
    id: number;
    name: string;
  };
  defaultSupplier?: {
    id: number;
    name: string;
  };
  suppliers?: Array<{
    id: number;
    name: string;
  }>;
  unit?: string;
  spec?: string;
  price: number;
  salePrice?: number;
  costPrice?: number;
  customerPrice?: number;
  effectivePrice?: number;
  supplierId?: number;
  description?: string;
  barcode?: string;
  stockQty?: number;
  minStock?: number;
  defaultSupplierId?: number;
  status?: number;
  purchaseLeadDays?: number | null;
  minOrderQty?: number;
  packageMultiple?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type ProductPricing = Pick<Product, 'id' | 'salePrice' | 'customerPrice'> & {
  effectivePrice: number;
};

export const productService = {
  /** 获取商品列表（分页） */
  async getProducts(params?: {
    page?: number;
    pageSize?: number;
    keyword?: string;
    categoryId?: number;
    status?: number;
  }): Promise<ApiResponse<ListResponse<Product>>> {
    return request.get('/products', { params });
  },

  /** 获取所有商品（不分页） */
  async getAllProducts(): Promise<ApiResponse<Product[]>> {
    return request.get('/products/all');
  },

  /** 搜索商品 */
  async searchProducts(params: { keyword?: string; customerId?: number } | string, options?: { silentError?: boolean }): Promise<ApiResponse<Product[]>> {
    const queryParams = typeof params === 'string' ? { keyword: params } : params;
    return request.get('/products/search', { ...options, params: queryParams });
  },

  /** 按已选商品分批取价；任何一批失败都不能提交部分新价与部分旧价。 */
  async getProductPricesByIds(ids: number[], customerId?: number): Promise<ApiResponse<ProductPricing[]>> {
    const uniqueIds = [...new Set(ids)];
    const data: ProductPricing[] = [];
    for (let offset = 0; offset < uniqueIds.length; offset += 100) {
      const response: ApiResponse<ProductPricing[]> = await request.get('/products/by-ids', {
        params: { ids: uniqueIds.slice(offset, offset + 100).join(','), customerId },
      });
      if (!response.success || !response.data) {
        throw new Error(response.message || '商品价格获取失败');
      }
      data.push(...response.data);
    }
    return { success: true, data };
  },

  /** 获取商品详情 */
  async getProductById(id: number): Promise<ApiResponse<Product>> {
    return request.get(`/products/${id}`);
  },

  /** 创建商品 */
  async createProduct(data: Partial<Product>): Promise<ApiResponse<Product>> {
    return request.post('/products', data);
  },

  /** 更新商品 */
  async updateProduct(id: number, data: Partial<Product>): Promise<ApiResponse<Product>> {
    return request.put(`/products/${id}`, data);
  },

  /** 删除商品 */
  async deleteProduct(id: number): Promise<ApiResponse> {
    return request.delete(`/products/${id}`);
  },
};
