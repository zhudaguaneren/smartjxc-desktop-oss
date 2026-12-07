/**
 * 供应商管理服务
 */
import request from '../utils/request';

// 供应商接口
export interface Supplier {
  id: number;
  code?: string;
  name: string;
  contact?: string;
  phone?: string;
  address?: string;
  balance?: number;
  paymentTerms?: number;
  paymentMethod?: string;
  status?: number;
  remark?: string;
  categoryIds?: number[];
  createdAt?: string;
  updatedAt?: string;
}

export type SupplierPayload = Partial<Supplier> & {
  categoryIds?: number[];
};

export interface SupplierCategory {
  id: number;
  name: string;
  parentId?: number | null;
}

export interface SupplierCategoryProduct {
  id: number;
  code: string;
  name: string;
  spec?: string;
  unit?: string;
  costPrice?: number;
  categoryId?: number;
  category?: {
    id: number;
    name: string;
  };
}

export interface SupplierCategoryProductsResponse {
  products: SupplierCategoryProduct[];
  boundProductIds: number[];
}

// 供应商商品
export interface SupplierProduct {
  id: number;
  productId: number;
  supplierId: number;
  price: number;
  product?: {
    id: number;
    name: string;
    code: string;
    unit?: string;
  };
}

export interface SupplierBoundProduct {
  id: number;
  name: string;
  code: string;
  spec?: string;
  unit?: string;
  costPrice?: number;
  stockQty?: number;
  salePrice?: number;
}

// API 响应
interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
}

// 列表响应
interface ListResponse<T> {
  list: T[];
  total: number;
  page: number;
  pageSize: number;
}

export const supplierService = {
  /** 获取供应商列表（分页） */
  async getSuppliers(
    params?: {
      page?: number;
      pageSize?: number;
      keyword?: string;
    },
    options?: { silentError?: boolean },
  ): Promise<ApiResponse<ListResponse<Supplier>>> {
    return request.get('/suppliers', { params, silentError: options?.silentError });
  },

  /** 获取所有供应商（不分页） */
  async getAllSuppliers(options?: { silentError?: boolean }): Promise<ApiResponse<Supplier[]>> {
    return request.get('/suppliers/all', options);
  },

  /** 创建供应商 */
  async createSupplier(data: SupplierPayload): Promise<ApiResponse<Supplier>> {
    return request.post('/suppliers', data);
  },

  /** 更新供应商 */
  async updateSupplier(id: number, data: SupplierPayload): Promise<ApiResponse<Supplier>> {
    return request.put(`/suppliers/${id}`, data);
  },

  /** 删除供应商 */
  async deleteSupplier(id: number): Promise<ApiResponse> {
    return request.delete(`/suppliers/${id}`);
  },

  /** 获取供应商关联商品 */
  async getSupplierProducts(supplierId: number): Promise<ApiResponse<SupplierBoundProduct[]>> {
    return request.get(`/suppliers/${supplierId}/products`);
  },

  /** 更新供应商关联商品 */
  async updateSupplierProducts(
    supplierId: number,
    productIds: number[],
  ): Promise<ApiResponse> {
    return request.post(`/suppliers/${supplierId}/products`, { productIds });
  },

  /** 获取供应商绑定的分类 */
  async getSupplierCategories(supplierId: number): Promise<ApiResponse<SupplierCategory[]>> {
    return request.get(`/suppliers/${supplierId}/categories`);
  },

  /** 更新供应商绑定的分类 */
  async updateSupplierCategories(
    supplierId: number,
    categoryIds: number[],
  ): Promise<ApiResponse> {
    return request.post(`/suppliers/${supplierId}/categories`, { categoryIds });
  },

  /** 获取供应商绑定分类下的商品及绑定状态 */
  async getCategoryProducts(
    supplierId: number,
  ): Promise<ApiResponse<SupplierCategoryProductsResponse>> {
    return request.get(`/suppliers/${supplierId}/category-products`);
  },

  /** 切换单个商品的绑定状态 */
  async toggleProduct(
    supplierId: number,
    productId: number,
    bound: boolean,
  ): Promise<ApiResponse> {
    return request.post(`/suppliers/${supplierId}/toggle-product`, { productId, bound });
  },
};
