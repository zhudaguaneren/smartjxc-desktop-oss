import { sendIdempotentMutation } from './mutationIdempotency';
/**
 * 财务管理服务
 */
import type { ApiResponse, ListResponse } from './api';
import type { CustomerPaymentRequest, SupplierPaymentRequest, PaymentAllocationResponse } from '../../../shared/contracts/finance-payments';
import request from '../utils/request';
import { postJson } from './api';
import { useUserStore } from '../stores/userStore';
import { createFinancePaymentSender } from './financePaymentIdempotency';

const sendPayment = createFinancePaymentSender(
    (path, data, config) => postJson<ApiResponse<PaymentAllocationResponse>>(path, data, config),
    () => useUserStore.getState().user?.id,
);

// 财务日志
export interface FinanceLog {
    id: number;
    type: 'receivable' | 'payable' | 'receive' | 'pay';
    targetType: 'customer' | 'supplier';
    targetId: number;
    amount: number;
    targetName?: string;
    refType?: string;
    refId?: number;
    refNo?: string;
    paymentMethod?: string;
    remark?: string;
    createdBy?: number;
    operatorId?: number;
    operatorName?: string;
    createdAt: string;
}

export interface FinanceDueDateItem {
    date: string;
    amount: number;
    orderNo: string;
}

// 应收/应付统计
export interface ReceivableStats {
    id: number;
    code: string;
    name: string;
    shortName?: string;
    contact: string;
    phone: string;
    salesTotal: number;
    receivedTotal: number;
    balance: number;
    status: 'receivable' | 'prepaid' | 'clear';
    earliestDueDate?: string;
    upcomingDueDates?: FinanceDueDateItem[];
}

export interface ReceivableStatsSummary {
    customerCount: number;
    totalReceivable: number;
    hasReceivableCount: number;
}

export interface ReceivableStatsResponse {
    list: ReceivableStats[];
    total: number;
    stats: ReceivableStatsSummary;
}

export interface PayableStats {
    id: number;
    code: string;
    name: string;
    contact: string;
    phone: string;
    purchaseTotal: number;
    paidTotal: number;
    returnTotal: number;
    balance: number;
    paymentMethod?: string;
    paymentTerms?: number;
    earliestDueDate?: string;
    upcomingDueDates?: FinanceDueDateItem[];
    status: 'payable' | 'prepaid' | 'clear';
}

export interface PayableStatsSummary {
    supplierCount: number;
    totalPayable: number;
    hasPayableCount: number;
}

export interface PayableStatsResponse {
    list: PayableStats[];
    total: number;
    stats: PayableStatsSummary;
}

// 订单利润
export interface OrderProfit {
    id: number;
    orderNo: string;
    customerName: string;
    createdAt: string;
    salesAmount: string;
    originalSalesAmount?: string;
    returnedAmount?: string;
    costAmount: string;
    businessFee: string;
    taxCost: string;
    transportationCost: string;
    grossProfit: string;
    profitRate: string;
    costMissing?: boolean;
    costStatus: 'pending' | 'partial' | 'complete';
}

export interface OrderProfitDetailItem {
    id: number;
    productId: number;
    productCode: string;
    productName: string;
    productSpec: string;
    unit: string;
    salePrice: string;
    originalQuantity: number;
    returnedQuantity: number;
    effectiveQuantity: number;
    salesAmount: string;
    costUnitPrice: string | null;
    costAmount: string;
    grossProfit: string;
    allocatedExtraCost: string;
    netProfit: string;
    profitRate: string;
    costSource: 'snapshot' | 'linked_purchase' | 'product_cost' | 'missing';
    costMissing: boolean;
}

export interface OrderProfitDetail {
    id: number;
    orderNo: string;
    customerName: string;
    createdAt: string;
    status: string;
    originalSalesAmount: string;
    returnedAmount: string;
    salesAmount: string;
    costAmount: string;
    businessFee: string;
    taxCost: string;
    transportationCost: string;
    extraCostTotal: string;
    grossProfit: string;
    profitRate: string;
    hasMissingCost: boolean;
    costStatus: 'pending' | 'partial' | 'complete';
    missingCostItemCount: number;
    items: OrderProfitDetailItem[];
}

// 对账数据
export interface ReconciliationCustomer {
    id: number;
    code: string;
    name: string;
    shortName?: string;
    salesTotal: number;
    allocatedReceipts: number;
    receivedFromOrders: number;
    unboundPrepayment: number;
    unclassifiedPayments: number;
    receiveFromLogs: number;
    refundFromLogs: number;
    receivableChange: number;
    orderCalculatedBalance: number;
    ledgerCalculatedBalance: number;
    calculatedBalance: number;
    recordedBalance: number;
    orderToLedgerDifference: number;
    orderToLedgerDiscrepancy: number;
    hasOrderToLedgerDiscrepancy: boolean;
    ledgerToRecordedDifference: number;
    ledgerToRecordedDiscrepancy: number;
    hasLedgerToRecordedDiscrepancy: boolean;
    signedDifference: number;
    discrepancy: number;
    hasDiscrepancy: boolean;
}

export interface ReconciliationSupplier {
    id: number;
    code: string;
    name: string;
    purchaseTotal: number;
    allocatedPayments: number;
    paidFromOrders: number;
    orderPaymentAllocationDifference: number;
    invalidOrderPaymentReferenceAmount: number;
    unboundPrepayment: number;
    unclassifiedPayments: number;
    payFromLogs: number;
    refundFromLogs: number;
    payableChange: number;
    orderCalculatedBalance: number;
    ledgerCalculatedBalance: number;
    calculatedBalance: number;
    recordedBalance: number;
    orderToLedgerDifference: number;
    orderToLedgerDiscrepancy: number;
    hasOrderToLedgerDiscrepancy: boolean;
    ledgerToRecordedDifference: number;
    ledgerToRecordedDiscrepancy: number;
    hasLedgerToRecordedDiscrepancy: boolean;
    signedDifference: number;
    discrepancy: number;
    hasDiscrepancy: boolean;
}

export interface ReconciliationCustomerSummary {
    totalCustomers: number;
    discrepancyCount: number;
    totalDiscrepancy: number;
}

export interface ReconciliationSupplierSummary {
    totalSuppliers: number;
    discrepancyCount: number;
    totalDiscrepancy: number;
}

export interface ReconciliationCustomerPayload {
    list: ReconciliationCustomer[];
    summary: ReconciliationCustomerSummary;
}

export interface ReconciliationSupplierPayload {
    list: ReconciliationSupplier[];
    summary: ReconciliationSupplierSummary;
}

export interface CustomerOrderSummary {
    id: number;
    orderNo: string;
    totalAmount: number;
    receivedAmount: number;
    pendingAmount: number;
    status: string;
    createdAt: string;
    dueDate?: string;
}

export interface SupplierOrderSummary {
    id: number;
    orderNo: string;
    totalAmount: number;
    paidAmount: number;
    pendingAmount: number;
    status: string;
    createdAt: string;
    dueDate?: string;
}

export interface FinanceReportSummary {
    totalReceivable: number;
    totalPayable: number;
    netAssets: number;
    totalSales: number;
    totalReceived: number;
    salesReceivable: number;
    totalPurchase: number;
    totalPaid: number;
    purchasePayable: number;
    periodSales: number;
    periodPurchase: number;
    periodReceived: number;
    periodPaid: number;
    periodGrossProfit: number;
    periodNetCashFlow: number;
    totalGrossProfit: number;
    netCashFlow: number;
    receiveRate: number;
    payRate: number;
    grossProfitRate: number;
}

export interface UpdateExtraCostsPayload {
    extraCosts?: number;
    extraCostRemark?: string;
    businessFee?: number;
    taxCost?: number;
    transportationCost?: number;
    [key: string]: string | number | undefined;
}

export const financeService = {
    /** 获取财务日志 */
    async getFinanceLogs(params?: {
        page?: number;
        pageSize?: number;
        type?: string;
        refType?: string;
        refId?: number;
        targetType?: string;
        targetId?: number;
        startDate?: string;
        endDate?: string;
    }): Promise<ApiResponse<ListResponse<FinanceLog>>> {
        return request.get('/finances/logs', { params });
    },

    /** 收款 */
    async receivePayment(data: CustomerPaymentRequest): Promise<ApiResponse<PaymentAllocationResponse>> {
        return sendPayment('/finances/receive', data);
    },

    /** 付款 */
    async makePayment(data: SupplierPaymentRequest): Promise<ApiResponse<PaymentAllocationResponse>> {
        return sendPayment('/finances/pay', data);
    },

    /** 客户退款：未知结果重试复用原请求键。 */
    async refundCustomer(data: { customerId: number; salesOrderId: number; amount: number; paymentMethod?: string; remark?: string }): Promise<ApiResponse> {
        return sendIdempotentMutation('/finances/refund-customer', data);
    },

    /** 供应商退款：未知结果重试复用原请求键。 */
    async refundSupplier(data: { supplierId: number; purchaseOrderId: number; amount: number; paymentMethod?: string; remark?: string }): Promise<ApiResponse> {
        return sendIdempotentMutation('/finances/refund-supplier', data);
    },

    /** 获取应收统计 */
    async getReceivableStats(params?: {
        keyword?: string;
        status?: string;
        startDate?: string;
        endDate?: string;
    }): Promise<ApiResponse<ReceivableStatsResponse>> {
        return request.get('/finances/receivable-stats', { params });
    },

    /** 获取应付统计 */
    async getPayableStats(params?: {
        keyword?: string;
        status?: string;
        startDate?: string;
        endDate?: string;
    }): Promise<ApiResponse<PayableStatsResponse>> {
        return request.get('/finances/payable-stats', { params });
    },

    /** 获取客户关联订单 */
    async getCustomerOrders(customerId: number): Promise<ApiResponse<CustomerOrderSummary[]>> {
        return request.get(`/finances/customer-orders/${customerId}`);
    },

    /** 获取供应商关联订单 */
    async getSupplierOrders(supplierId: number): Promise<ApiResponse<SupplierOrderSummary[]>> {
        return request.get(`/finances/supplier-orders/${supplierId}`);
    },

    /** 获取订单利润列表 */
    async getOrderProfits(params?: {
        page?: number;
        pageSize?: number;
        keyword?: string;
        customerId?: number;
        startDate?: string;
        endDate?: string;
    }): Promise<ApiResponse<ListResponse<OrderProfit>>> {
        return request.get('/finances/order-profits', { params });
    },

    /** 获取单个订单利润详情 */
    async getOrderProfitDetail(id: number): Promise<ApiResponse<OrderProfitDetail>> {
        return request.get(`/finances/order-profits/${id}/detail`);
    },

    /** 更新销售单额外费用 */
    async updateExtraCosts(
        salesOrderId: number,
        data: UpdateExtraCostsPayload
    ): Promise<ApiResponse> {
        return request.put(`/finances/sales-orders/${salesOrderId}/extra-costs`, data);
    },

    /** 获取财务报表摘要 */
    async getReportSummary(params?: {
        startDate?: string;
        endDate?: string;
        period?: string;
    }): Promise<ApiResponse<FinanceReportSummary>> {
        return request.get('/finances/report-summary', { params });
    },

    /** 获取客户对账数据 */
    async getReconciliationCustomers(): Promise<ApiResponse<ReconciliationCustomerPayload>> {
        return request.get('/finances/reconciliation/customers', { silentError: true });
    },

    /** 获取供应商对账数据 */
    async getReconciliationSuppliers(): Promise<ApiResponse<ReconciliationSupplierPayload>> {
        return request.get('/finances/reconciliation/suppliers', { silentError: true });
    },
};
