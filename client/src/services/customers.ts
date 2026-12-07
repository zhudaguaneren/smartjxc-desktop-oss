/**
 * 客户管理服务
 */
import type { ApiResponse, ListResponse } from './api';
import request from '../utils/request';

export interface CustomerAddress {
  id: number;
  branchName?: string;
  address: string;
  contactPerson?: string;
  contactPhone?: string;
  isDefault?: number;
}

// 客户接口
export interface Customer {
  id: number;
  code?: string;
  name: string;
  shortName?: string;
  parentId?: number | null;
  contact?: string;
  contactPerson?: string;
  phone?: string;
  address?: string;
  status?: number;
  paymentTerms?: number;
  creditPeriod?: number;
  balance?: number;
  remark?: string;
  addresses?: CustomerAddress[];
  createdAt?: string;
  updatedAt?: string;
}

export const customerService = {
  /** 获取客户列表（分页） */
  async getCustomers(
    params?: {
      page?: number;
      pageSize?: number;
      keyword?: string;
      status?: number;
    },
    options?: { silentError?: boolean },
  ): Promise<ApiResponse<ListResponse<Customer>>> {
    return request.get('/customers', { params, silentError: options?.silentError });
  },

  /** 获取所有客户（不分页） */
  async getAllCustomers(): Promise<ApiResponse<Customer[]>> {
    return request.get('/customers/all');
  },

  /** 获取客户详情 */
  async getCustomerById(id: number): Promise<ApiResponse<Customer>> {
    return request.get(`/customers/${id}`);
  },

  /** 创建客户 */
  async createCustomer(data: Partial<Customer>): Promise<ApiResponse<Customer>> {
    return request.post('/customers', data);
  },

  /** 更新客户 */
  async updateCustomer(id: number, data: Partial<Customer>): Promise<ApiResponse<Customer>> {
    return request.put(`/customers/${id}`, data);
  },

  /** 删除客户 */
  async deleteCustomer(id: number): Promise<ApiResponse> {
    return request.delete(`/customers/${id}`);
  },
};
