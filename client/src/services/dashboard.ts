import request from '../utils/request';

export interface DashboardStats {
  todaySales: number;
  monthSales: number;
  monthPurchase: number;
  receivable: number;
  payable: number;
  warningCount: number;
  todayOrderCount: number;
  productCount: number;
  customerCount: number;
  supplierCount: number;
  salesGrowth: number;
  orderGrowth: number;
  purchaseGrowth: number;
  todayProfit: number;
  inventoryValue: number;
  profitMargin?: number | null;
  knownProfit?: number;
  unknownCostRevenue?: number;
  unknownCostOrderCount?: number;
  costCoverageRate?: number;
  profitComplete?: boolean;
}

export const dashboardService = {
  // 获取仪表盘统计数据
  async getStats(signal?: AbortSignal): Promise<DashboardStats> {
    const response = await request.get('/dashboard/stats', { signal });
    return response.data;
  },

  // 获取销售趋势
  async getSalesTrend(days: number = 7, signal?: AbortSignal) {
    const response = await request.get(`/dashboard/sales-trend?days=${days}`, { signal });
    return response.data;
  },

  // 获取采购趋势
  async getPurchaseTrend(days: number = 7) {
    const response = await request.get(`/dashboard/purchase-trend?days=${days}`);
    return response.data;
  },

  // 获取热销商品
  async getTopProducts(days: number = 30, signal?: AbortSignal) {
    const response = await request.get(`/dashboard/top-products?days=${days}`, { signal });
    return response.data;
  },

  // 获取库存预警
  async getStockWarnings(signal?: AbortSignal) {
    const response = await request.get('/dashboard/stock-warnings', { signal });
    return response.data;
  },

  // 获取最近销售订单
  async getRecentSales(signal?: AbortSignal) {
    const response = await request.get('/dashboard/recent-sales', { signal });
    return response.data;
  },

  // 获取分类销售
  async getCategorySales(days: number = 30, signal?: AbortSignal) {
    const response = await request.get(`/dashboard/category-sales?days=${days}`, { signal });
    return response.data;
  },

  // 获取客户销售排行
  async getTopCustomers(days: number = 30, signal?: AbortSignal) {
    const response = await request.get(`/dashboard/top-customers?days=${days}`, { signal });
    return response.data;
  },

  // 获取财务概览
  async getFinanceOverview() {
    const response = await request.get('/dashboard/finance-overview');
    return response.data;
  },
};
