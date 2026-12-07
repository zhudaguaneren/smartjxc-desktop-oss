/**
 * 库存管理服务
 */
import { getBlob, getJson, type ApiRecord, type ApiResponse, type ListResponse } from './api';
import request from '../utils/request';
import type { StockWarningSettings } from '@shared/contracts/stock-warning';
import { createFinancePaymentSender } from './financePaymentIdempotency';
import { useUserStore } from '../stores/userStore';

export interface StockCategorySummary {
    id: number;
    name: string;
}

export interface StockSupplierSummary {
    id: number;
    name: string;
}

export interface StockProductRecord {
    id: number;
    code: string;
    name: string;
    categoryId?: number;
    category?: StockCategorySummary;
    unit?: string;
    spec?: string;
    costPrice: number;
    salePrice?: number;
    stockQty: number;
    minStock: number;
    status: number;
    defaultSupplierId?: number;
    defaultSupplier?: StockSupplierSummary;
}

export interface StockSummaryStats {
    totalProducts: number;
    totalStock: number;
    totalValue: number;
    warningCount: number;
    zeroStockCount: number;
}

export interface StockDistributionItem {
    categoryName: string;
    stockQty: number;
    stockValue: number;
}

export interface StockQueryResult extends ListResponse<StockProductRecord> {
    summary?: StockSummaryStats;
    distribution?: StockDistributionItem[];
}

export interface StockProductSummary {
    id: number;
    name: string;
    code: string;
    spec?: string;
    unit?: string;
}

export interface StockAdjustProductSummary extends StockProductSummary {
    category?: StockCategorySummary;
    costPrice?: number | string | null;
    stockQty?: number;
}

export interface StockAdjustItem {
    id?: number;
    product?: StockAdjustProductSummary;
    beforeQty: number;
    adjustQty: number;
    afterQty: number;
    reason?: string;
    costPrice?: number | string | null;
    amount?: number | string | null;
}

// 库存调整记录
export interface StockAdjust {
    id: number;
    adjustNo?: string;
    productId?: number;
    type: string;
    quantity?: number;
    totalQty?: number;
    totalAmount?: number | string | null;
    amountStatus?: 'recorded' | 'unavailable';
    remark?: string;
    reason?: string;
    status: string;
    operatorId?: number;
    operatorName?: string;
    product?: StockAdjustProductSummary;
    createdAt?: string;
    confirmedAt?: string;
    items?: StockAdjustItem[];
}

// 库存日志
export interface StockLog {
    id: number;
    productId: number;
    type: string;
    quantity: number;
    beforeQty: number;
    afterQty: number;
    refType?: string;
    refId?: number;
    refNo?: string;
    remark?: string;
    createdAt: string;
    product?: StockProductSummary & {
        category?: StockCategorySummary;
    };
}

// 库存预警
export interface StockWarningItem extends StockProductRecord {
    currentStock?: number;
    warningThreshold?: number;
}

export interface StockWarningSummary {
    totalProducts: number;
    outOfStock: number;
    severe: number;
    warning: number;
}

export interface StockWarningListResult extends ListResponse<StockWarningItem> {
    /** 当前搜索及分类范围内的全部预警商品，不受分页或预警级别筛选影响。 */
    summary: StockWarningSummary;
}

export type StockWarningSettingsPayload = StockWarningSettings;

export interface CreateStockAdjustItemPayload {
    productId: number;
    adjustQty: number;
    reason?: string;
}

export interface CreateStockAdjustPayload {
    type: string;
    remark?: string;
    items: CreateStockAdjustItemPayload[];
}

// 响应未知时按账号和载荷保留标识，刷新后仍用原键确认，成功后下一笔使用新键。
const sendStockAdjustment = createFinancePaymentSender<CreateStockAdjustPayload, StockAdjust>(
    (path, payload, config) => request.post(path, {
        ...payload,
        idempotencyKey: config.headers['Idempotency-Key'],
    }),
    () => useUserStore.getState().user?.id,
);

export const stockService = {
    /** 库存查询 */
    async queryStocks(params?: {
        page?: number;
        pageSize?: number;
        keyword?: string;
        categoryId?: number;
        stockStatus?: string;
        sortField?: string;
        sortOrder?: string;
    }): Promise<ApiResponse<StockQueryResult>> {
        return request.get('/stocks/query', { params });
    },

    /** 导出库存 */
    async exportStocks(params?: ApiRecord): Promise<Blob> {
        const response = await getJson<ApiResponse<StockProductRecord[]>>('/stocks/export', { params });
        if (!response.success || !Array.isArray(response.data)) {
            throw new Error(response.message || '库存导出数据无效，请重试');
        }
        const { createStockWorkbook } = await import('../lib/stockWorkbook');
        return createStockWorkbook(response.data);
    },

    /** 重新计算库存 */
    async recalculateStocks(): Promise<ApiResponse> {
        return request.post('/stocks/recalculate');
    },

    /** 获取调整记录列表 */
    async getAdjusts(params?: {
        page?: number;
        pageSize?: number;
        type?: string;
        status?: string;
        productId?: number;
    }): Promise<ApiResponse<ListResponse<StockAdjust>>> {
        return request.get('/stocks/adjusts', { params });
    },

    /** 获取调整记录详情 */
    async getAdjustById(id: number): Promise<ApiResponse<StockAdjust>> {
        return request.get(`/stocks/adjusts/${id}`);
    },

    /** 创建库存调整 */
    async createAdjust(data: CreateStockAdjustPayload): Promise<ApiResponse<StockAdjust>> {
        return sendStockAdjustment('/stocks/adjusts', {
            ...data,
            items: [...data.items].sort((left, right) => left.productId - right.productId),
        });
    },

    /** 获取库存日志 */
    async getLogs(params?: {
        page?: number;
        pageSize?: number;
        keyword?: string;
        productId?: number;
        type?: string;
        categoryId?: number;
        startDate?: string;
        endDate?: string;
    }): Promise<ApiResponse<ListResponse<StockLog>>> {
        return request.get('/stocks/logs', { params });
    },

    /** 导出库存日志 */
    async exportLogs(params?: ApiRecord): Promise<Blob> {
        return getBlob('/stocks/logs/export', { params });
    },

    /** 获取库存预警列表 */
    async getWarningList(params?: {
        page?: number;
        pageSize?: number;
        keyword?: string;
        categoryId?: number;
        level?: string;
    }): Promise<ApiResponse<StockWarningListResult>> {
        return request.get('/stocks/warning/list', { params });
    },

    /** 读取持久化的库存预警设置 */
    async getWarningSettings(): Promise<ApiResponse<StockWarningSettingsPayload>> {
        return request.get('/stocks/warning/settings', { silentError: true });
    },

    /** 保存后使用服务端确认的配置更新页面 */
    async saveWarningSettings(data: StockWarningSettingsPayload): Promise<ApiResponse<StockWarningSettingsPayload>> {
        return request.post('/stocks/warning/settings', data, { silentError: true });
    },
};
