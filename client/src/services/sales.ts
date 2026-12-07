import { sendIdempotentMutation } from './mutationIdempotency';
/**
 * 销售管理服务
 */
import type {
  CreateSalesOrderPayload,
  SalesReturnPayload,
} from '@shared/types/sales-flow';
import request, { postJson, unwrapApiResponse, type ApiRecord, type ApiResponse, type ListResponse } from './api';
import type { OrderItemReadDto, SalesOrderReadDto, SalesOrderDetailDto } from '@shared/contracts/order-read';

export type {
  CreateSalesOrderPayload,
  SalesOrderItemPayload,
  SalesReturnItemPayload,
  SalesReturnPayload,
} from '@shared/types/sales-flow';

interface SalesOrderCustomerSummary {
  id: number;
  name: string;
  shortName?: string;
  contact?: string;
  phone?: string;
  address?: string;
}

interface SalesOrderCreatorSummary {
  id: number;
  username: string;
  realName?: string;
}

interface SalesOrderQuoteSummary {
  id: number;
  quoteNo: string;
}

// 销售订单接口
export interface SalesOrder extends SalesOrderReadDto {
  snapshot_customer_name?: string;
  snapshot_customer_contact?: string;
  snapshot_customer_phone?: string;
  snapshot_customer_address?: string;
  needSplitDelivery?: boolean;
  deliveryStatus?: 'pending' | 'partial' | 'completed' | null;
  remark?: string;
  items: SalesItem[];
  customer?: SalesOrderCustomerSummary;
  quote?: SalesOrderQuoteSummary;
  creator?: SalesOrderCreatorSummary;
}

export interface SalesItem extends OrderItemReadDto {
  receivedQty?: number;
  deliveredQty?: number;
  remark?: string;
  snapshot_product_name?: string;
  snapshot_product_code?: string;
  snapshot_product_spec?: string;
  snapshot_product_unit?: string;
  snapshot_contact_person?: string;
  snapshot_contact_phone?: string;
  snapshot_address?: string;
  product?: {
    id: number;
    name: string;
    code: string;
    unit?: string;
  };
}

export interface SalesStatsPayload {
  totalCount: number;
  totalAmount: number;
  receivedAmount: number;
  pendingAmount: number;
}

export interface SalesProductHistoryItem {
  customerId: number;
  customerName: string;
  salesCount: number;
  totalQuantity: number;
  totalAmount: number;
  lastSaleDate: string;
}

export interface SalesProductHistoryPayload {
  product: {
    id: number;
    name: string;
    code: string;
  };
  totalCustomers: number;
  totalQuantity: number;
  totalAmount: number;
  history: SalesProductHistoryItem[];
}

export interface SalesReconciliationTransaction {
  date: string;
  id?: number;
  type: 'sales_order' | 'payment' | 'sales_return' | 'refund' | 'adjustment';
  documentNo: string;
  debit: number;
  credit: number;
  remark: string;
  balance: number;
}

export interface SalesReconciliationPayload {
  openingBalance: number;
  closingBalance: number;
  periodSalesTotal: number;
  periodReceivedTotal: number;
  periodReturnTotal?: number;
  periodRefundTotal?: number;
  periodAdjustmentTotal?: number;
  basis?: 'finance_logs';
  hasDiscrepancy?: boolean;
  transactions: SalesReconciliationTransaction[];
}

export interface UnpaidSalesOrderItem {
  productName: string;
  quantity: number;
  unit: string;
}

export interface UnpaidSalesOrder {
  id: number;
  orderNo: string;
  customerId: number;
  customerName: string;
  totalAmount: number;
  receivedAmount: number;
  unpaidAmount: number;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  createdAt: string;
  dueDate: string | null;
  items: UnpaidSalesOrderItem[];
}

export interface UnpaidOrdersSummary {
  totalCount: number;
  totalAmount: number;
  receivedAmount: number;
  unpaidAmount: number;
}

export interface UnpaidOrdersPayload extends ListResponse<UnpaidSalesOrder> {
  summary: UnpaidOrdersSummary;
}

export interface SalesReportStats {
  totalAmount: number;
  orderCount: number;
  avgOrderAmount: number;
  receivedAmount: number;
}

export interface SalesReportTrendItem {
  date: string;
  customerName: string;
  amount: number;
}

export interface SalesReportTopProduct {
  name: string;
  total_qty: number;
  total_amount: number;
}

export interface SalesReportTopCustomer {
  name: string;
  short_name?: string | null;
  total_amount: number;
  order_count: number;
}

export interface SalesReportPayload {
  stats: SalesReportStats;
  trend: SalesReportTrendItem[];
  topProducts: SalesReportTopProduct[];
  topCustomers: SalesReportTopCustomer[];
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

export interface ProductPriceTrendItem {
  date: string;
  avgPrice: number;
  minPrice: number;
  maxPrice: number;
}

export interface ProductQuantityTrendItem {
  date: string;
  quantity: number;
  amount: number;
}

export interface SupplierBreakdownItem {
  supplierName: string;
  totalQty: number;
  ratioPct: number;
  weightedAvgPrice: number;
  minPrice: number;
  maxPrice: number;
  purchaseTimes: number;
}

export interface ProductPurchaseRecord {
  date: string;
  orderNo: string;
  supplierName: string;
  quantity: number;
  price: number;
  amount: number;
}

export interface ProductSupplierAnalysis {
  productId: number;
  productName: string;
  totalQuantity: number;
  supplierBreakdown: SupplierBreakdownItem[];
  purchaseRecords: ProductPurchaseRecord[];
  priceComparison: {
    minPrice: number;
    maxPrice: number;
    spread: number;
    isDifferent: boolean;
  };
}

export interface PurchaseReportPayload {
  stats: PurchaseReportStats;
  trend: PurchaseReportTrendItem[];
  topProducts: PurchaseReportTopProduct[];
  topSuppliers: PurchaseReportTopSupplier[];
  productPriceTrend: ProductPriceTrendItem[];
  productQuantityTrend: ProductQuantityTrendItem[];
  selectedProduct: { id: number; name: string } | null;
  productSupplierAnalysis: ProductSupplierAnalysis | null;
}

export const salesService = {
  /** 获取销售单列表 */
  async getSalesOrders(params?: {
    page?: number;
    pageSize?: number;
    keyword?: string;
    status?: string;
    needSplitDelivery?: boolean;
    deliveryStatus?: string;
    customerId?: number;
    productId?: number;
    startDate?: string;
    endDate?: string;
    sortField?: string;
    sortOrder?: 'ascend' | 'descend';
  }): Promise<ApiResponse<ListResponse<SalesOrder>>> {
    return request.get('/sales', { params });
  },

  /** 获取销售单详情 */
  async getSalesOrderById(id: number): Promise<ApiResponse<SalesOrder>> {
    return request.get(`/sales/${id}`);
  },

  /** 新读取入口直接返回数据；保留旧 envelope 方法兼容其他页面。 */
  async getSalesOrderDetail(id: number): Promise<SalesOrder & SalesOrderDetailDto> {
    return unwrapApiResponse(await salesService.getSalesOrderById(id), '获取销售单详情失败') as SalesOrder & SalesOrderDetailDto;
  },

  /** 获取销售统计 */
  async getSalesStats(params?: ApiRecord): Promise<ApiResponse<SalesStatsPayload>> {
    return request.get('/sales/stats', { params });
  },

  /** 获取商品销售历史 */
  async getProductHistory(productId: number): Promise<ApiResponse<SalesProductHistoryPayload>> {
    return request.get('/sales/product-history', { params: { productId } });
  },

  /** 创建销售单 */
  async createSalesOrder(
    data: CreateSalesOrderPayload,
    recovery?: { idempotencyKey: string; sessionRevision: number },
  ): Promise<ApiResponse<SalesOrder>> {
    if (recovery) {
      return postJson<ApiResponse<SalesOrder>>('/sales', data, {
        headers: { 'Idempotency-Key': recovery.idempotencyKey },
        _sessionRevision: recovery.sessionRevision,
      });
    }
    return request.post('/sales', data);
  },

  /** 更新销售单 */
  async updateSalesOrder(
    id: number,
    data: Partial<CreateSalesOrderPayload>,
  ): Promise<ApiResponse<SalesOrder>> {
    return request.put(`/sales/${id}`, data);
  },

  /** 确认销售单 */
  async confirmSalesOrder(
    id: number,
    config?: Record<string, unknown>,
    expectedOrderNo?: string,
  ): Promise<ApiResponse> {
    return request.post(
      `/sales/${id}/confirm`,
      expectedOrderNo === undefined ? {} : { expectedOrderNo },
      config,
    );
  },

  /** 取消/作废销售单 */
  async cancelSalesOrder(id: number): Promise<ApiResponse> {
    return request.post(`/sales/${id}/cancel`);
  },

  /** 删除销售单 */
  async deleteSalesOrder(id: number): Promise<ApiResponse> {
    return request.delete(`/sales/${id}`);
  },

  /** 销售退货 */
  async returnSalesOrder(id: number, data: SalesReturnPayload): Promise<ApiResponse> {
    return sendIdempotentMutation(`/sales/${id}/return`, data);
  },

  /** 获取对账数据 */
  async getReconciliation(params?: {
    customerId?: number;
    startDate?: string;
    endDate?: string;
  }): Promise<ApiResponse<SalesReconciliationPayload>> {
    return request.get('/sales/reconciliation', { params });
  },

  /** 获取未付款订单 */
  async getUnpaidOrders(params?: ApiRecord): Promise<ApiResponse<UnpaidOrdersPayload>> {
    return request.get('/sales/unpaid-orders', { params });
  },

  /** 获取销售报表 */
  async getSalesReport(params?: {
    startDate?: string;
    endDate?: string;
    groupBy?: string;
    customerId?: number;
  }): Promise<ApiResponse<SalesReportPayload>> {
    return request.get('/dashboard/sales-report', { params });
  },

  /** 获取采购报表 */
  async getPurchaseReport(params?: {
    startDate?: string;
    endDate?: string;
    groupBy?: string;
    supplierId?: number;
    productId?: number;
  }): Promise<ApiResponse<PurchaseReportPayload>> {
    return request.get('/dashboard/purchase-report', { params });
  },

};
