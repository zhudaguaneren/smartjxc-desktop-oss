/**
 * 分类管理服务
 */
import type { ApiResponse } from './api';
import request from '../utils/request';

// 分类接口
export interface Category {
    id: number;
    name: string;
    parentId: number | null;
    description?: string;
    sort: number;
    status: number;
    children?: Category[];
    createdAt?: string;
    updatedAt?: string;
}

export interface CategoryMutationPayload {
    name: string;
    parentId?: number | null;
    description?: string;
    sort?: number;
    status?: number;
}

export const categoryService = {
    /** 获取分类列表（树形） */
    async getCategories(): Promise<ApiResponse<Category[]>> {
        return request.get('/categories');
    },

    /** 获取所有分类（扁平） */
    async getAllCategories(): Promise<ApiResponse<Category[]>> {
        return request.get('/categories/all');
    },

    /** 创建分类 */
    async createCategory(data: CategoryMutationPayload): Promise<ApiResponse<Category>> {
        return request.post('/categories', data);
    },

    /** 更新分类 */
    async updateCategory(
        id: number,
        data: Partial<CategoryMutationPayload>
    ): Promise<ApiResponse<Category>> {
        return request.put(`/categories/${id}`, data);
    },

    /** 删除分类 */
    async deleteCategory(id: number): Promise<ApiResponse> {
        return request.delete(`/categories/${id}`);
    },
};
