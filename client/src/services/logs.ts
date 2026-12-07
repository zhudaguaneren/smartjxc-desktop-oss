import request, { type ApiResponse } from './api';

export interface SystemLogItem {
  id: number;
  userId?: number;
  username?: string;
  module: string;
  action: string;
  targetId?: string;
  details?: string;
  ip?: string;
  status: 'success' | 'failure';
  createdAt: string;
  updatedAt?: string;
}

interface SystemLogListResult {
  list: SystemLogItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SystemLogFilterOptions {
  modules: string[];
  actions: string[];
  usernames: string[];
  moduleToActions: Record<string, string[]>;
  actionToModules: Record<string, string[]>;
}

export interface SystemLogQueryParams {
  module?: string;
  action?: string;
  username?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  pageSize?: number;
}

export const logService = {
  async getLogs(params?: SystemLogQueryParams): Promise<ApiResponse<SystemLogListResult>> {
    return request.get('/logs', { params });
  },

  async getFilterOptions(): Promise<ApiResponse<SystemLogFilterOptions>> {
    return request.get('/logs/filter-options');
  },

  async deleteOldLogs(payload: { days: number }): Promise<ApiResponse<{ deletedCount: number }>> {
    return request.delete('/logs/old', { data: payload });
  },

  async deleteLogsByDate(payload: {
    startDate: string;
    endDate: string;
  }): Promise<ApiResponse<{ deletedCount: number }>> {
    return request.delete('/logs/by-date', { data: payload });
  },
};
