import { sendIdempotentMutation } from './mutationIdempotency';
/**
 * 采购管理服务
 */
import type {
  CreatePurchasePayload,
  PurchaseReturnPayload,
} from '@shared/types/purchase-flow';
import request from '../utils/request';
import { postJson, unwrapApiResponse, type ApiResponse } from './api';
import type { OrderItemReadDto, PurchaseOrderReadDto, PurchaseOrderDetailDto, PurchasePaymentSummaryDto } from '@shared/contracts/order-read';
import {
  isDefinitivePurchaseRequestError,
  purchaseIdempotencyManager,
} from './purchaseIdempotency';

export type {
  CreatePurchasePayload,
  PurchaseReturnPayload,
  SupplierBindingOption,
} from '@shared/types/purchase-flow';

const postIdempotentPurchaseCreation = async <T>(
  path: string,
  data: unknown,
): Promise<T> => {
  const lease = purchaseIdempotencyManager.acquire(path, data);
  try {
    const response = await postJson<T>(path, data, {
      headers: { 'Idempotency-Key': lease.key },
    });
    purchaseIdempotencyManager.settle(lease, 'definitive');
    return response;
  } catch (error) {
    purchaseIdempotencyManager.settle(
      lease,
      isDefinitivePurchaseRequestError(error) ? 'definitive' : 'ambiguous',
    );
    throw error;
  }
};

interface PurchaseOrderSupplierSummary {
  id: number;
  name: string;
  contact?: string;
  phone?: string;
  address?: string;
}

interface PurchaseOrderCreatorSummary {
  id: number;
  username: string;
  realName?: string;
}

export interface PurchaseSummaryStats {
  totalCount: number;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
}

export interface ProductPurchaseHistoryItem {
  supplierId: number;
  supplierName: string;
  purchaseCount: number;
  totalQuantity: number;
  totalAmount: number;
  lastPurchaseDate: string;
}

export interface ProductPurchaseHistoryPayload {
  product: {
    id: number;
    name: string;
    code: string;
  };
  totalSuppliers: number;
  totalQuantity: number;
  totalAmount: number;
  history: ProductPurchaseHistoryItem[];
}

export type PurchasePaymentInfo = PurchasePaymentSummaryDto;

export interface PurchaseOrder extends PurchaseOrderReadDto {
    remark?: string;
    totalTaxAmount?: number;
    items?: PurchaseItem[];
    supplier?: PurchaseOrderSupplierSummary;
    supplierNames?: string[];
    purchaseSupplier?: PurchaseOrderSupplierSummary;
    snapshot_supplier_name?: string;
    snapshot_supplier_contact?: string;
    snapshot_supplier_phone?: string;
    snapshot_supplier_address?: string;
    creator?: PurchaseOrderCreatorSummary;
}

export interface PurchaseItem extends OrderItemReadDto {
    amount: number;
    supplierId?: number;
    snapshot_product_name?: string;
    snapshot_product_code?: string;
    snapshot_product_spec?: string;
    snapshot_product_unit?: string;
    taxRate?: number;
    supplier?: Pick<PurchaseOrderSupplierSummary, 'id' | 'name'>;
    product?: {
        id: number;
        name: string;
        code: string;
        spec?: string;
        unit?: string;
    };
}

interface ListResponse<T> {
    list: T[];
    total: number;
    page: number;
    pageSize: number;
}

export interface PurchaseListResponse extends ListResponse<PurchaseOrder> {
    summaryStats?: PurchaseSummaryStats;
}

export interface PurchaseReportStats {
    totalAmount: number;
    orderCount: number;
    avgOrderAmount: number;
    paidAmount: number;
}

export interface PurchaseReportTrendItem {
    date: string;
    supplierName: string;
    amount: number;
}

export interface PurchaseReportTopProduct {
    product_id?: number;
    name: string;
    total_qty: number;
    total_amount: number;
}

export interface PurchaseReportTopSupplier {
    name: string;
    total_amount: number;
    order_count: number;
}

export interface PurchaseReportPriceTrendItem {
    date: string;
    avgPrice: number;
    minPrice: number;
    maxPrice: number;
}

export interface PurchaseReportQuantityTrendItem {
    date: string;
    quantity: number;
    amount: number;
}

export interface PurchaseReportSupplierBreakdownItem {
    supplierName: string;
    totalQty: number;
    ratioPct: number;
    weightedAvgPrice: number;
    minPrice: number;
    maxPrice: number;
    purchaseTimes: number;
}

export interface PurchaseReportRecordItem {
    date: string;
    orderNo: string;
    supplierName: string;
    quantity: number;
    price: number;
    amount: number;
}

export interface PurchaseReportPriceComparison {
    minPrice: number;
    maxPrice: number;
    spread: number;
    isDifferent: boolean;
}

export interface PurchaseReportProductSupplierAnalysis {
    productId: number;
    productName: string;
    totalQuantity: number;
    supplierBreakdown: PurchaseReportSupplierBreakdownItem[];
    purchaseRecords: PurchaseReportRecordItem[];
    priceComparison: PurchaseReportPriceComparison;
}

export interface PurchaseReportSelectedProduct {
    id: number;
    name: string;
}

export interface PurchaseReportResponse {
    stats: PurchaseReportStats;
    trend: PurchaseReportTrendItem[];
    topProducts: PurchaseReportTopProduct[];
    topSuppliers: PurchaseReportTopSupplier[];
    productPriceTrend: PurchaseReportPriceTrendItem[];
    productQuantityTrend: PurchaseReportQuantityTrendItem[];
    selectedProduct: PurchaseReportSelectedProduct | null;
    productSupplierAnalysis: PurchaseReportProductSupplierAnalysis | null;
}

export const purchaseService = {
    /** 获取采购单列表 */
    async getPurchases(params?: {
        page?: number;
        pageSize?: number;
        keyword?: string;
        status?: string;
        supplierId?: number;
        startDate?: string;
        endDate?: string;
        sortField?: string;
        sortOrder?: 'ascend' | 'descend';
    }): Promise<ApiResponse<PurchaseListResponse>> {
        return request.get('/purchases', { params });
    },

    async getPaymentSummary(id: number): Promise<ApiResponse<PurchasePaymentInfo[]>> {
        return request.get(`/purchases/${id}/payment-summary`);
    },

    /** 获取采购单详情 */
    async getPurchaseById(id: number): Promise<ApiResponse<PurchaseOrder>> {
        return request.get(`/purchases/${id}`);
    },

    /** 详情入口负责解包；旧接口继续兼容列表、编辑器等调用方。 */
    async getPurchaseDetail(id: number): Promise<PurchaseOrder & PurchaseOrderDetailDto> {
        return unwrapApiResponse(await purchaseService.getPurchaseById(id), '获取采购单详情失败') as PurchaseOrder & PurchaseOrderDetailDto;
    },

    /** 获取商品采购历史 */
    async getProductHistory(productId: number): Promise<ApiResponse<ProductPurchaseHistoryPayload>> {
        return request.get('/purchases/product-history', { params: { productId } });
    },

    /** 创建采购单 */
    async createPurchase(
        data: CreatePurchasePayload,
        recovery?: { idempotencyKey: string; sessionRevision: number },
    ): Promise<ApiResponse<PurchaseOrder>> {
        if (recovery) {
            return postJson<ApiResponse<PurchaseOrder>>('/purchases', data, {
                headers: { 'Idempotency-Key': recovery.idempotencyKey },
                _sessionRevision: recovery.sessionRevision,
            });
        }
        return postIdempotentPurchaseCreation('/purchases', data);
    },

    /** 更新采购单 */
    async updatePurchase(
        id: number,
        data: Partial<CreatePurchasePayload>
    ): Promise<ApiResponse<PurchaseOrder>> {
        return request.put(`/purchases/${id}`, data);
    },

    /** 确认入库 */
    async confirmPurchase(id: number, expectedOrderNo?: string): Promise<ApiResponse> {
        if (expectedOrderNo === undefined) return request.post(`/purchases/${id}/confirm`);
        return request.post(`/purchases/${id}/confirm`, { expectedOrderNo });
    },

    /** 取消/作废采购单 */
    async cancelPurchase(id: number): Promise<ApiResponse> {
        return request.post(`/purchases/${id}/cancel`);
    },

    /** 删除采购单 */
    async deletePurchase(id: number, expectedOrderNo?: string): Promise<ApiResponse> {
        if (expectedOrderNo === undefined) return request.delete(`/purchases/${id}`);
        return request.delete(`/purchases/${id}`, { data: { expectedOrderNo } });
    },

    /** 采购退货 */
    async returnPurchase(id: number, data: PurchaseReturnPayload): Promise<ApiResponse> {
        return sendIdempotentMutation(`/purchases/${id}/return`, data);
    },

    /** 获取采购报表数据 */
    async getPurchaseReport(params?: {
        startDate?: string;
        endDate?: string;
        supplierId?: number;
        productId?: number;
    }): Promise<ApiResponse<PurchaseReportResponse>> {
        return request.get('/dashboard/purchase-report', { params });
    },

};
