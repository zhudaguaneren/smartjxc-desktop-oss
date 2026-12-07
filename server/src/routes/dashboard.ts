import { isCustomerFundSalesOrder } from '../../../shared/constants/sales-order-types.runtime.js';
import { Router, Request, Response, NextFunction } from 'express';
import {
  SalesOrder,
  SalesItem,
  PurchaseOrder,
  Product,
  Customer,
  Supplier,
  FinanceLog,
  SystemConfig,
  sequelize,
} from '../models';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { validateRequest } from '../middleware/validate';
import { logger } from '../utils/logger';
import { Op } from 'sequelize';
import { query } from 'express-validator';
import { QueryTypes } from 'sequelize';
import Decimal from 'decimal.js';
import {
  FINANCIAL_SALES_ORDER_STATUSES,
  FINANCIAL_SALES_ORDER_STATUS_SQL,
} from '../utils/financeRecognition';
import { financeAccountBalanceService } from '../services/financeAccountBalanceService';
import { resolveSalesItemRemainingCostAmount } from '../services/salesCostLookupService';
import { registerDashboardPurchaseReportRoutes } from './dashboard/purchaseReportRoutes';
import { sqliteReportWindow } from './dashboard/sqlitePurchaseReport';
import {
  readStandaloneSqliteFinanceOverview,
  readStandaloneSqliteRanking,
  readStandaloneSqliteSalesReport,
} from './dashboard/sqliteRankings';
import { ExactDecimal } from '../config/standaloneSqliteDecimals';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import {
  readStandaloneSqliteDashboardStats,
  readStandaloneSqliteTrendAmounts,
  shanghaiDayKey,
  shanghaiMidnightUtc,
  sqliteDashboardDateRange,
} from './dashboard/sqliteStats';
import {
  toNumber,
  toIsoDate,
  toMoneyDecimal,
  type NumericLike,
  type DateLike,
  type DashboardTrendRow,
  type DashboardTopProductRow,
  type DateRangeReplacements,
} from './dashboard/reportSupport';

const router = Router();
const BUSINESS_TIME_ZONE = 'Asia/Shanghai';
const requireDashboardView = requirePermission('dashboard:view');
const requireSalesReportView = requirePermission('sales:report');

type DashboardAggregateRow = {
  sales?: NumericLike;
  purchase?: NumericLike;
  count?: NumericLike;
  profit?: NumericLike;
  totalAmount?: NumericLike;
  orderCount?: NumericLike;
  receivedAmount?: NumericLike;
  paidAmount?: NumericLike;
};

type DashboardAggregateCarrier = {
  getDataValue: (key: string) => unknown;
};

type DashboardSalesProfitItem = SalesItem & {
  productId?: number | null;
  quantity?: number | null;
  returnedQty?: number | null;
  price?: number | null;
  snapshot_cost_price?: number | null;
  product?: Product | null;
};

type DashboardSalesProfitOrder = SalesOrder & {
  items?: DashboardSalesProfitItem[];
  totalAmount?: number | string | null;
  returnedAmount?: number | string | null;
  businessFee?: number | string | null;
  taxCost?: number | string | null;
  transportationCost?: number | string | null;
  settlementCostAmount?: number | string | null;
  settlementCostStatus?: 'pending' | 'partial' | 'complete' | null;
  createdAt?: Date | string | null;
};

type DashboardSalesOrderProfitMetrics = {
  grossProfit: number;
  hasMissingCost: boolean;
  effectiveSalesAmount: number;
};

const toDateLabel = (value: unknown): string => {
  if (value instanceof Date) {
    return value.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
  }

  if (typeof value === 'string' && value) {
    return new Date(value).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
  }

  return '';
};

const getSalesProfitItems = (order: DashboardSalesProfitOrder): DashboardSalesProfitItem[] =>
  Array.isArray(order.items) ? order.items : [];

export const calculateSalesOrderProfitMetricsMap = async (
  orders: DashboardSalesProfitOrder[],
): Promise<Map<number, DashboardSalesOrderProfitMetrics>> => {
  const noLiveLinkedCosts = new Map<string, number>();
  const metricsByOrderId = new Map<number, DashboardSalesOrderProfitMetrics>();

  orders.forEach((order) => {
    const salesOrderId = Number(order.id);
    if (!Number.isInteger(salesOrderId) || isCustomerFundSalesOrder(order.orderType)) {
      return;
    }

    let hasMissingStandardCost = false;
    let totalCost =
      order.orderType === 'advance_settlement'
        ? toMoneyDecimal(order.settlementCostAmount)
        : new Decimal(0);
    if (order.orderType !== 'advance_settlement')
      getSalesProfitItems(order).forEach((item) => {
        const actualSalesQty = Number(item.quantity) - Number(item.returnedQty || 0);
        if (actualSalesQty <= 0) {
          return;
        }

        const remainingCostAmount = resolveSalesItemRemainingCostAmount(
          salesOrderId,
          item,
          noLiveLinkedCosts,
          Boolean(order.needSplitDelivery),
        );

        if (remainingCostAmount === null) {
          hasMissingStandardCost = true;
          return;
        }

        totalCost = totalCost.plus(new Decimal(remainingCostAmount));
      });

    const effectiveSalesAmount = toMoneyDecimal(order.totalAmount).minus(
      toMoneyDecimal(order.returnedAmount),
    );
    const extraCosts = toMoneyDecimal(order.businessFee)
      .plus(toMoneyDecimal(order.taxCost))
      .plus(toMoneyDecimal(order.transportationCost));
    const grossProfit = effectiveSalesAmount.minus(totalCost).minus(extraCosts);

    metricsByOrderId.set(salesOrderId, {
      grossProfit: grossProfit.toNumber(),
      hasMissingCost:
        order.orderType === 'advance_settlement'
          ? order.settlementCostStatus !== 'complete'
          : hasMissingStandardCost,
      effectiveSalesAmount: effectiveSalesAmount.toNumber(),
    });
  });

  return metricsByOrderId;
};

const formatDateInTimeZone = (date: Date, timeZone: string): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;

  return `${year}-${month}-${day}`;
};

const shiftDateKey = (dateKey: string, offsetDays: number): string => {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

const monthStartKey = (dateKey: string): string => `${dateKey.slice(0, 7)}-01`;

const shiftMonthStartKey = (startKey: string, offsetMonths: number): string => {
  const [year, month] = startKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + offsetMonths, 1));
  return date.toISOString().slice(0, 10);
};

const startOfDayText = (dateKey: string): string => `${dateKey} 00:00:00`;

const isStockWarningEnabled = async (): Promise<boolean> => {
  try {
    const config = await SystemConfig.findOne({
      where: { configKey: 'enable_stock_warning' },
    });
    const parsedValue = config?.getParsedValue();

    return typeof parsedValue === 'boolean' ? parsedValue : true;
  } catch (error) {
    logger.error('dashboard_stock_warning_setting_read_failed_using_default', { error });
    return true;
  }
};

// 获取仪表盘统计数据
router.get(
  '/stats',
  authMiddleware,
  requireDashboardView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const todayKey = formatDateInTimeZone(new Date(), BUSINESS_TIME_ZONE);
      const yesterdayKey = shiftDateKey(todayKey, -1);
      const tomorrowKey = shiftDateKey(todayKey, 1);

      const todayStart = startOfDayText(todayKey);
      const yesterdayStart = startOfDayText(yesterdayKey);
      const tomorrowStart = startOfDayText(tomorrowKey);

      const thisMonthStartKey = monthStartKey(todayKey);
      const nextMonthStartKey = shiftMonthStartKey(thisMonthStartKey, 1);
      const lastMonthStartKey = shiftMonthStartKey(thisMonthStartKey, -1);

      const thisMonthStart = startOfDayText(thisMonthStartKey);
      const nextMonthStart = startOfDayText(nextMonthStartKey);
      const lastMonthStart = startOfDayText(lastMonthStartKey);

      const sqliteDates = getBoundStandaloneSqliteSequelize()
        ? {
            today: shanghaiMidnightUtc(todayKey),
            yesterday: shanghaiMidnightUtc(yesterdayKey),
            tomorrow: shanghaiMidnightUtc(tomorrowKey),
            thisMonth: shanghaiMidnightUtc(thisMonthStartKey),
            nextMonth: shanghaiMidnightUtc(nextMonthStartKey),
            lastMonth: shanghaiMidnightUtc(lastMonthStartKey),
          }
        : undefined;
      const sqliteStats = sqliteDates
        ? await readStandaloneSqliteDashboardStats(sqliteDates)
        : undefined;

      // 今日销售（包含已完成和部分退货的订单，扣除退货金额）
      const todaySalesResult = sqliteStats
        ? undefined
        : await sequelize.query<DashboardAggregateRow>(
            `SELECT SUM(total_amount - returned_amount) as sales FROM sales_orders
       WHERE created_at >= :todayStart AND created_at < :tomorrowStart
       AND status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
       AND COALESCE(order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage')`,
            { replacements: { todayStart, tomorrowStart }, type: QueryTypes.SELECT },
          );
      const todaySales = sqliteStats?.todaySales ?? toNumber(todaySalesResult?.[0]?.sales);

      // 昨日销售（用于计算增长率，包含已完成和部分退货的订单，扣除退货金额）
      const yesterdaySalesResult = sqliteStats
        ? undefined
        : await sequelize.query<DashboardAggregateRow>(
            `SELECT SUM(total_amount - returned_amount) as sales FROM sales_orders
       WHERE created_at >= :yesterdayStart AND created_at < :todayStart
       AND status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
       AND COALESCE(order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage')`,
            { replacements: { yesterdayStart, todayStart }, type: QueryTypes.SELECT },
          );
      const yesterdaySales =
        sqliteStats?.yesterdaySales ?? toNumber(yesterdaySalesResult?.[0]?.sales);

      // 本月采购（北京时间自然月）
      const monthPurchaseResult = sqliteStats
        ? undefined
        : await sequelize.query<DashboardAggregateRow>(
            `SELECT SUM(total_amount - returned_amount) as purchase FROM purchase_orders
       WHERE created_at >= :thisMonthStart AND created_at < :nextMonthStart
       AND status IN ('completed', 'partially_returned', 'fully_returned')`,
            { replacements: { thisMonthStart, nextMonthStart }, type: QueryTypes.SELECT },
          );
      const monthPurchase =
        sqliteStats?.monthPurchase ?? toNumber(monthPurchaseResult?.[0]?.purchase);

      // 上月采购（用于计算增长率）
      const lastMonthPurchaseResult = sqliteStats
        ? undefined
        : await sequelize.query<DashboardAggregateRow>(
            `SELECT SUM(total_amount - returned_amount) as purchase FROM purchase_orders
       WHERE created_at >= :lastMonthStart AND created_at < :thisMonthStart
       AND status IN ('completed', 'partially_returned', 'fully_returned')`,
            { replacements: { lastMonthStart, thisMonthStart }, type: QueryTypes.SELECT },
          );
      const lastMonthPurchase =
        sqliteStats?.lastMonthPurchase ?? toNumber(lastMonthPurchaseResult?.[0]?.purchase);

      // 本月销售（包含已完成和部分退货的订单，扣除退货金额）
      const monthSalesResult = sqliteStats
        ? undefined
        : await sequelize.query<DashboardAggregateRow>(
            `SELECT SUM(total_amount - returned_amount) as sales FROM sales_orders
       WHERE created_at >= :thisMonthStart AND created_at < :nextMonthStart
       AND status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
       AND COALESCE(order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage')`,
            { replacements: { thisMonthStart, nextMonthStart }, type: QueryTypes.SELECT },
          );
      const monthSales = sqliteStats?.monthSales ?? toNumber(monthSalesResult?.[0]?.sales);

      const [customerBalances, supplierBalances] = await Promise.all([
        financeAccountBalanceService.getCustomerBalances(),
        financeAccountBalanceService.getSupplierBalances(),
      ]);
      const receivable = customerBalances.summary.positiveBalance;
      const payable = supplierBalances.summary.positiveBalance;

      const stockWarningEnabled = await isStockWarningEnabled();

      // 库存预警数量
      const warningCount = stockWarningEnabled
        ? await Product.count({
            where: {
              status: 1,
              stockQty: { [Op.lte]: sequelize.col('min_stock') },
            },
          })
        : 0;

      // 今日订单数
      const todayOrderCountResult = sqliteStats
        ? undefined
        : await sequelize.query<DashboardAggregateRow>(
            `SELECT COUNT(*) as count FROM sales_orders WHERE created_at >= :todayStart AND created_at < :tomorrowStart`,
            { replacements: { todayStart, tomorrowStart }, type: QueryTypes.SELECT },
          );
      const todayOrderCount =
        sqliteStats?.todayOrderCount ?? toNumber(todayOrderCountResult?.[0]?.count);

      // 昨日订单数
      const yesterdayOrderCountResult = sqliteStats
        ? undefined
        : await sequelize.query<DashboardAggregateRow>(
            `SELECT COUNT(*) as count FROM sales_orders WHERE created_at >= :yesterdayStart AND created_at < :todayStart`,
            { replacements: { yesterdayStart, todayStart }, type: QueryTypes.SELECT },
          );
      const yesterdayOrderCount =
        sqliteStats?.yesterdayOrderCount ?? toNumber(yesterdayOrderCountResult?.[0]?.count);

      // 商品总数
      const productCount = await Product.count({ where: { status: 1 } });

      // 客户总数
      const customerCount = await Customer.count({ where: { status: 1 } });

      // 供应商总数
      const supplierCount = await Supplier.count({ where: { status: 1 } });

      const todayProfitOrders = (await SalesOrder.findAll({
        where: {
          ...(sqliteDates
            ? {
                [Op.and]: sqliteDashboardDateRange(
                  'SalesOrder.created_at',
                  sqliteDates.today,
                  sqliteDates.tomorrow,
                ),
              }
            : { createdAt: { [Op.gte]: todayStart, [Op.lt]: tomorrowStart } }),
          status: { [Op.in]: [...FINANCIAL_SALES_ORDER_STATUSES] },
        },
        include: [
          {
            model: SalesItem,
            as: 'items',
            include: [{ model: Product, as: 'product' }],
          },
        ],
      })) as DashboardSalesProfitOrder[];
      const todayProfitMetricsByOrderId =
        await calculateSalesOrderProfitMetricsMap(todayProfitOrders);
      const profitMetrics = Array.from(todayProfitMetricsByOrderId.values());
      const sumMetrics = (values: number[]) =>
        sqliteDates
          ? values.reduce((sum, value) => sum.plus(value), new ExactDecimal(0)).toNumber()
          : values.reduce((sum, value) => sum + value, 0);
      const knownCostMetrics = profitMetrics.filter((metrics) => !metrics.hasMissingCost);
      const todayProfit = sqliteDates
        ? sumMetrics(knownCostMetrics.map((metrics) => metrics.grossProfit))
        : profitMetrics.reduce(
            (sum, metrics) => (metrics.hasMissingCost ? sum : sum + metrics.grossProfit),
            0,
          );
      const unknownCostMetrics = profitMetrics.filter((metrics) => metrics.hasMissingCost);
      const unknownCostRevenue = sumMetrics(
        unknownCostMetrics.map((metrics) => metrics.effectiveSalesAmount),
      );
      const unknownCostOrderCount = unknownCostMetrics.length;
      const knownRevenue = sumMetrics(
        knownCostMetrics.map((metrics) => metrics.effectiveSalesAmount),
      );
      const costCoverageRate =
        todaySales > 0
          ? Number(new Decimal(knownRevenue).div(todaySales).mul(100).toDecimalPlaces(2))
          : 100;
      const profitComplete = unknownCostOrderCount === 0;
      const profitMargin =
        profitComplete && todaySales > 0
          ? Number(new Decimal(todayProfit).div(todaySales).mul(100).toDecimalPlaces(2))
          : profitComplete
            ? 0
            : null;

      // 库存总值
      const inventoryValueResult = sqliteStats
        ? null
        : await Product.findOne({
            attributes: [[sequelize.literal('SUM(cost_price * stock_qty)'), 'totalValue']],
            where: { status: 1 },
          });
      const inventoryValueCarrier = inventoryValueResult as DashboardAggregateCarrier | null;
      const inventoryValue =
        sqliteStats?.inventoryValue ?? toNumber(inventoryValueCarrier?.getDataValue('totalValue'));

      // 计算增长率
      const salesGrowth =
        yesterdaySales > 0
          ? (((todaySales - yesterdaySales) / yesterdaySales) * 100).toFixed(1)
          : todaySales > 0
            ? '100'
            : '0';

      const orderGrowth =
        yesterdayOrderCount > 0
          ? (((todayOrderCount - yesterdayOrderCount) / yesterdayOrderCount) * 100).toFixed(1)
          : todayOrderCount > 0
            ? '100'
            : '0';

      const purchaseGrowth =
        lastMonthPurchase > 0
          ? (((monthPurchase - lastMonthPurchase) / lastMonthPurchase) * 100).toFixed(1)
          : monthPurchase > 0
            ? '100'
            : '0';

      res.json({
        success: true,
        data: {
          todaySales,
          monthSales,
          monthPurchase,
          receivable,
          payable,
          warningCount,
          todayOrderCount,
          productCount,
          customerCount,
          supplierCount,
          salesGrowth: parseFloat(salesGrowth as string),
          orderGrowth: parseFloat(orderGrowth as string),
          purchaseGrowth: parseFloat(purchaseGrowth as string),
          todayProfit,
          knownProfit: todayProfit,
          unknownCostRevenue,
          unknownCostOrderCount,
          costCoverageRate,
          profitComplete,
          profitMargin,
          inventoryValue,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

async function readStandaloneSqliteTrend(days: number, includeSales: boolean) {
  const today = formatDateInTimeZone(new Date(), BUSINESS_TIME_ZONE);
  const firstDay = shiftDateKey(today, 1 - days);
  const from = shanghaiMidnightUtc(firstDay);
  const until = shanghaiMidnightUtc(shiftDateKey(today, 1));
  return sequelize.transaction({ readOnly: true }, async (transaction) => {
    const { sales, purchases } = await readStandaloneSqliteTrendAmounts(
      transaction,
      from,
      until,
      includeSales,
    );
    const profits = new Map<string, Decimal>();
    if (includeSales) {
      const orders = (await SalesOrder.findAll({
        where: {
          [Op.and]: sqliteDashboardDateRange('SalesOrder.created_at', from, until),
          status: { [Op.in]: [...FINANCIAL_SALES_ORDER_STATUSES] },
        },
        include: [{ model: SalesItem, as: 'items', include: [{ model: Product, as: 'product' }] }],
        transaction,
      })) as DashboardSalesProfitOrder[];
      const metrics = await calculateSalesOrderProfitMetricsMap(orders);
      for (const order of orders) {
        const profit = metrics.get(order.id);
        if (!order.createdAt || !profit || profit.hasMissingCost) continue;
        const day = shanghaiDayKey(order.createdAt);
        profits.set(day, (profits.get(day) ?? new ExactDecimal(0)).plus(profit.grossProfit));
      }
    }
    return Array.from({ length: days }, (_, index) => {
      const day = shiftDateKey(firstDay, index);
      return {
        date: new Date(shanghaiMidnightUtc(day)).toLocaleDateString('zh-CN', {
          timeZone: BUSINESS_TIME_ZONE,
          month: 'numeric',
          day: 'numeric',
        }),
        sales: sales.get(day)?.toNumber() ?? 0,
        purchase: purchases.get(day)?.toNumber() ?? 0,
        profit: profits.get(day)?.toNumber() ?? 0,
      };
    });
  });
}

// 获取销售趋势（支持7天、30天）
// 获取销售与采购趋势（支持7天、30天）
router.get(
  '/sales-trend',
  authMiddleware,
  requireDashboardView,
  [query('days').optional().isInt({ min: 1, max: 365 }).withMessage('天数必须是 1 至 365 的整数')],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const days = parseInt(req.query.days as string) || 7;
      if (getBoundStandaloneSqliteSequelize()) {
        res.json({ success: true, data: await readStandaloneSqliteTrend(days, true) });
        return;
      }
      const endDate = new Date();
      endDate.setHours(23, 59, 59, 999); // Set to end of today
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days + 1);
      startDate.setHours(0, 0, 0, 0); // Set to start of the first day

      // 1. Get Sales Data (销售额直接从订单表聚合，扣除退货金额)
      const salesData = await sequelize.query<DashboardAggregateRow & { date?: DateLike }>(
        `
        SELECT
          DATE(so.created_at) as date,
          SUM(so.total_amount - so.returned_amount) as totalAmount,
          COUNT(so.id) as orderCount
        FROM sales_orders so
        WHERE so.created_at BETWEEN :startDate AND :endDate
          AND so.status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
          AND COALESCE(so.order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage')
        GROUP BY DATE(so.created_at)
        ORDER BY date ASC
        `,
        {
          replacements: { startDate, endDate },
          type: QueryTypes.SELECT,
        },
      );

      const profitOrders = (await SalesOrder.findAll({
        where: {
          createdAt: { [Op.between]: [startDate, endDate] },
          status: { [Op.in]: [...FINANCIAL_SALES_ORDER_STATUSES] },
        },
        include: [
          {
            model: SalesItem,
            as: 'items',
            include: [{ model: Product, as: 'product' }],
          },
        ],
      })) as DashboardSalesProfitOrder[];
      const profitMetricsByOrderId = await calculateSalesOrderProfitMetricsMap(profitOrders);

      // 2. Get Purchase Data
      const purchaseData = (await PurchaseOrder.findAll({
        attributes: [
          [sequelize.fn('DATE', sequelize.col('created_at')), 'date'],
          [sequelize.fn('SUM', sequelize.col('total_amount')), 'totalAmount'],
        ],
        where: {
          createdAt: { [Op.between]: [startDate, endDate] },
          status: { [Op.in]: ['pending', 'completed'] },
        },
        group: [sequelize.fn('DATE', sequelize.col('created_at'))],
        order: [[sequelize.fn('DATE', sequelize.col('created_at')), 'ASC']],
        raw: true,
      })) as Array<{ date?: DateLike; totalAmount?: NumericLike }>;

      const formattedResult: { date: string; sales: number; purchase: number; profit: number }[] =
        [];
      const dataMap = new Map<string, { sales: number; purchase: number; profit: number }>();

      // Process Sales Data
      salesData.forEach((item) => {
        const dateKey = toDateLabel(item.date);
        const current = dataMap.get(dateKey) || { sales: 0, purchase: 0, profit: 0 };
        current.sales = toNumber(item.totalAmount);
        dataMap.set(dateKey, current);
      });

      // Process Profit Data
      profitOrders.forEach((order) => {
        const dateKey = toDateLabel(order.createdAt);
        const current = dataMap.get(dateKey) || { sales: 0, purchase: 0, profit: 0 };
        const metrics = profitMetricsByOrderId.get(Number(order.id));
        if (metrics && !metrics.hasMissingCost) {
          current.profit += metrics.grossProfit;
        }
        dataMap.set(dateKey, current);
      });

      // Process Purchase Data
      purchaseData.forEach((item) => {
        const dateKey = toDateLabel(item.date);
        const current = dataMap.get(dateKey) || { sales: 0, purchase: 0, profit: 0 };
        current.purchase = toNumber(item.totalAmount);
        dataMap.set(dateKey, current);
      });

      // Fill in all days
      for (let i = 0; i < days; i++) {
        const date = new Date(startDate);
        date.setDate(startDate.getDate() + i);
        const dateKey = date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
        const entry = dataMap.get(dateKey) || { sales: 0, purchase: 0, profit: 0 };

        formattedResult.push({
          date: dateKey,
          sales: entry.sales,
          purchase: entry.purchase,
          profit: entry.profit,
        });
      }

      res.json({ success: true, data: formattedResult });
    } catch (error) {
      next(error);
    }
  },
);

// 获取采购趋势
router.get(
  '/purchase-trend',
  authMiddleware,
  requireDashboardView,
  [query('days').optional().isInt({ min: 1, max: 365 }).withMessage('天数必须是 1 至 365 的整数')],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const days = parseInt(req.query.days as string) || 7;
      if (getBoundStandaloneSqliteSequelize()) {
        const trend = await readStandaloneSqliteTrend(days, false);
        res.json({
          success: true,
          data: trend.map(({ date, purchase }) => ({ date, amount: purchase })),
        });
        return;
      }
      const endDate = new Date();
      endDate.setHours(23, 59, 59, 999); // Set to end of today
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days + 1);
      startDate.setHours(0, 0, 0, 0); // Set to start of the first day

      const purchaseData = (await PurchaseOrder.findAll({
        attributes: [
          [sequelize.fn('DATE', sequelize.col('created_at')), 'date'],
          [sequelize.fn('SUM', sequelize.col('total_amount')), 'totalAmount'],
        ],
        where: {
          createdAt: { [Op.between]: [startDate, endDate] },
          status: { [Op.in]: ['pending', 'completed'] },
        },
        group: [sequelize.fn('DATE', sequelize.col('created_at'))],
        order: [[sequelize.fn('DATE', sequelize.col('created_at')), 'ASC']],
        raw: true,
      })) as Array<{ date?: DateLike; totalAmount?: NumericLike }>;

      const formattedResult: { date: string; amount: number }[] = [];
      const dateMap = new Map<string, number>();

      purchaseData.forEach((item) => {
        const dateKey = toDateLabel(item.date);
        dateMap.set(dateKey, toNumber(item.totalAmount));
      });

      for (let i = 0; i < days; i++) {
        const date = new Date(startDate);
        date.setDate(startDate.getDate() + i);
        const dateKey = date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });

        formattedResult.push({
          date: dateKey,
          amount: dateMap.has(dateKey) ? dateMap.get(dateKey)! : 0,
        });
      }

      res.json({ success: true, data: formattedResult });
    } catch (error) {
      next(error);
    }
  },
);

// 获取热销商品TOP10
router.get(
  '/top-products',
  authMiddleware,
  requireDashboardView,
  [query('days').optional().isInt({ min: 1, max: 365 }).withMessage('天数必须是 1 至 365 的整数')],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      if (getBoundStandaloneSqliteSequelize()) {
        res.json({ success: true, data: await readStandaloneSqliteRanking('product', days) });
        return;
      }
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const result = await sequelize.query(
        `
      SELECT p.name, p.code,
             SUM(GREATEST(si.quantity - si.returned_qty, 0)) as total_qty,
             SUM(GREATEST(si.quantity - si.returned_qty, 0) * si.price) as total_amount
      FROM sales_items si
      JOIN products p ON si.product_id = p.id
      JOIN sales_orders so ON si.order_id = so.id
      WHERE so.status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
          AND COALESCE(so.order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage') AND so.created_at >= ?
      GROUP BY si.product_id, p.name, p.code
      ORDER BY total_qty DESC
      LIMIT 10
    `,
        { replacements: [startDate] },
      );

      res.json({ success: true, data: result[0] });
    } catch (error) {
      next(error);
    }
  },
);

// 获取库存预警商品列表
router.get(
  '/stock-warnings',
  authMiddleware,
  requireDashboardView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const stockWarningEnabled = await isStockWarningEnabled();
      if (!stockWarningEnabled) {
        return res.json({ success: true, data: [] });
      }

      const products = await Product.findAll({
        where: {
          status: 1,
          stockQty: { [Op.lte]: sequelize.col('min_stock') },
        },
        attributes: ['id', 'name', 'code', 'stockQty', 'minStock', 'unit'],
        order: [['stockQty', 'ASC']],
        limit: 10,
      });

      res.json({ success: true, data: products });
    } catch (error) {
      next(error);
    }
  },
);

// 获取最近销售订单
router.get(
  '/recent-sales',
  authMiddleware,
  requireDashboardView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orders = await SalesOrder.findAll({
        include: [
          {
            model: Customer,
            as: 'customer',
            attributes: ['name', 'shortName'],
          },
        ],
        order: [['createdAt', 'DESC']],
        limit: 5,
      });

      res.json({ success: true, data: orders });
    } catch (error) {
      next(error);
    }
  },
);

// 获取最近采购订单
router.get(
  '/recent-purchases',
  authMiddleware,
  requireDashboardView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orders = await PurchaseOrder.findAll({
        include: [
          {
            model: Supplier,
            as: 'supplier',
            attributes: ['name'],
          },
        ],
        order: [['createdAt', 'DESC']],
        limit: 5,
      });

      res.json({ success: true, data: orders });
    } catch (error) {
      next(error);
    }
  },
);

// 获取分类销售占比
router.get(
  '/category-sales',
  authMiddleware,
  requireDashboardView,
  [query('days').optional().isInt({ min: 1, max: 365 }).withMessage('天数必须是 1 至 365 的整数')],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      if (getBoundStandaloneSqliteSequelize()) {
        res.json({ success: true, data: await readStandaloneSqliteRanking('category', days) });
        return;
      }
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const result = await sequelize.query(
        `
      SELECT c.name,
             SUM(GREATEST(si.quantity - si.returned_qty, 0) * si.price) as total_amount
      FROM sales_items si
      JOIN products p ON si.product_id = p.id
      JOIN categories c ON p.category_id = c.id
      JOIN sales_orders so ON si.order_id = so.id
      WHERE so.status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
          AND COALESCE(so.order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage') AND so.created_at >= ?
      GROUP BY c.id, c.name
      ORDER BY total_amount DESC
      LIMIT 8
    `,
        { replacements: [startDate] },
      );

      res.json({ success: true, data: result[0] });
    } catch (error) {
      next(error);
    }
  },
);

// 获取客户销售排行TOP10
router.get(
  '/top-customers',
  authMiddleware,
  requireDashboardView,
  [query('days').optional().isInt({ min: 1, max: 365 }).withMessage('天数必须是 1 至 365 的整数')],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const days = parseInt(req.query.days as string) || 30;
      if (getBoundStandaloneSqliteSequelize()) {
        res.json({ success: true, data: await readStandaloneSqliteRanking('customer', days) });
        return;
      }
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const result = await sequelize.query(
        `
      SELECT c.name, c.short_name, COUNT(so.id) as order_count, SUM(so.total_amount - so.returned_amount) as total_amount
      FROM sales_orders so
      JOIN customers c ON so.customer_id = c.id
      WHERE so.status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
          AND COALESCE(so.order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage') AND so.created_at >= ?
      GROUP BY c.id, c.name, c.short_name
      ORDER BY total_amount DESC
      LIMIT 10
    `,
        { replacements: [startDate] },
      );

      res.json({ success: true, data: result[0] });
    } catch (error) {
      next(error);
    }
  },
);

// 获取财务概览
router.get(
  '/finance-overview',
  authMiddleware,
  requireDashboardView,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (getBoundStandaloneSqliteSequelize()) {
        const month = monthStartKey(formatDateInTimeZone(new Date(), BUSINESS_TIME_ZONE));
        const data = await readStandaloneSqliteFinanceOverview(shanghaiMidnightUtc(month));
        res.json({ success: true, data });
        return;
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

      // 本月收款
      const monthReceived =
        (await FinanceLog.sum('amount', {
          where: {
            type: 'receive',
            createdAt: { [Op.gte]: monthStart },
          },
        })) || 0;

      // 本月付款
      const monthPaid =
        (await FinanceLog.sum('amount', {
          where: {
            type: 'pay',
            createdAt: { [Op.gte]: monthStart },
          },
        })) || 0;

      // 最近财务记录
      const recentLogs = await FinanceLog.findAll({
        include: [
          { model: Customer, as: 'customer', attributes: ['name'] },
          { model: Supplier, as: 'supplier', attributes: ['name'] },
        ],
        order: [['createdAt', 'DESC']],
        limit: 5,
      });

      res.json({
        success: true,
        data: {
          monthReceived,
          monthPaid,
          recentLogs,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

// 销售报表（支持自定义日期范围）
router.get(
  '/sales-report',
  authMiddleware,
  requireSalesReportView,
  [
    query('startDate').optional().isISO8601().withMessage('开始日期格式无效'),
    query('endDate').optional().isISO8601().withMessage('结束日期格式无效'),
    query('customerId').optional().isInt().withMessage('客户ID必须是整数'),
  ],
  validateRequest,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { startDate, endDate, customerId } = req.query;

      // Strict parsing of customerId
      const customerIdParams = customerId ? Number(customerId) : null;
      const hasCustomerFilter =
        customerIdParams !== null && !isNaN(customerIdParams) && customerIdParams > 0;
      if (getBoundStandaloneSqliteSequelize()) {
        const data = await readStandaloneSqliteSalesReport({
          ...sqliteReportWindow(startDate, endDate),
          customerId: hasCustomerFilter ? customerIdParams : null,
        });
        res.json({ success: true, data });
        return;
      }

      // 默认近30天
      const start = startDate
        ? new Date(startDate as string)
        : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const end = endDate ? new Date((endDate as string) + 'T23:59:59') : new Date();

      console.log('Sales Report Request:', {
        start: start.toISOString(),
        end: end.toISOString(),
        customerId,
        hasCustomerFilter,
        customerIdParams,
      });

      // Prepare replacements
      const replacements: DateRangeReplacements = { start, end };

      // 1. Stats Calculation
      let statsSql = `
        SELECT
          SUM(so.total_amount - so.returned_amount) as totalAmount,
          COUNT(DISTINCT so.id) as orderCount,
          SUM(so.received_amount) as receivedAmount
        FROM sales_orders so
        WHERE so.status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
          AND COALESCE(so.order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage')
          AND so.created_at BETWEEN :start AND :end
      `;

      if (hasCustomerFilter) {
        statsSql += ` AND so.customer_id = ${customerIdParams} `;
      }

      const statsResult = await sequelize.query<DashboardAggregateRow>(statsSql, {
        replacements: { ...replacements },
        type: QueryTypes.SELECT,
      });
      const statsRow = statsResult[0];

      const totalAmount = Number(statsRow.totalAmount || 0);
      const orderCount = Number(statsRow.orderCount || 0);
      const receivedAmount = Number(statsRow.receivedAmount || 0);
      const avgOrderAmount = orderCount > 0 ? totalAmount / orderCount : 0;

      // 2. Trend Calculation - 按客户分组（参考采购报表）
      let trendSql = `
        SELECT
          DATE(so.created_at) as date,
          CASE WHEN c.short_name IS NOT NULL AND c.short_name != '' THEN c.short_name ELSE c.name END as customerName,
          SUM(so.total_amount - so.returned_amount) as amount
        FROM sales_orders so
        JOIN customers c ON so.customer_id = c.id
        WHERE so.status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
          AND COALESCE(so.order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage')
          AND so.created_at BETWEEN :start AND :end
      `;

      if (hasCustomerFilter) {
        trendSql += ` AND so.customer_id = ${customerIdParams} `;
      }

      trendSql += `
        GROUP BY DATE(so.created_at), CASE WHEN c.short_name IS NOT NULL AND c.short_name != '' THEN c.short_name ELSE c.name END
        ORDER BY date ASC
      `;

      const trendQueryResult = await sequelize.query<DashboardTrendRow>(trendSql, {
        replacements: { ...replacements },
        type: QueryTypes.SELECT,
      });
      const trend = trendQueryResult.map((item) => ({
        date: toIsoDate(item.date),
        customerName: item.customerName || '未知客户',
        amount: toNumber(item.amount),
      }));

      // 3. 热销商品TOP10
      let productSql = `
        SELECT p.name, SUM(si.quantity) as total_qty, SUM(si.amount) as total_amount
        FROM sales_items si
        JOIN products p ON si.product_id = p.id
        JOIN sales_orders so ON si.order_id = so.id
        WHERE so.status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
          AND COALESCE(so.order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage') AND so.created_at BETWEEN :start AND :end
      `;

      if (hasCustomerFilter) {
        productSql += ` AND so.customer_id = ${customerIdParams} `;
      }

      productSql += `
        GROUP BY si.product_id, p.name
        ORDER BY total_qty DESC
        LIMIT 10
      `;

      const topProductsResult = await sequelize.query<DashboardTopProductRow>(productSql, {
        replacements: { ...replacements },
        type: QueryTypes.SELECT,
      });

      // 4. Top Customers - 客户排行
      let customerSql = `
        SELECT
          c.name,
          c.short_name,
          SUM(so.total_amount - so.returned_amount) as total_amount,
          COUNT(DISTINCT so.id) as order_count
        FROM sales_orders so
        JOIN customers c ON so.customer_id = c.id
        WHERE so.status IN (${FINANCIAL_SALES_ORDER_STATUS_SQL})
          AND COALESCE(so.order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage')
          AND so.created_at BETWEEN :start AND :end
      `;

      if (hasCustomerFilter) {
        customerSql += ` AND so.customer_id = ${customerIdParams} `;
      }

      customerSql += `
        GROUP BY c.id, c.name, c.short_name
        ORDER BY total_amount DESC
        LIMIT 10
      `;

      const topCustomersResult = await sequelize.query(customerSql, {
        replacements: { ...replacements },
        type: QueryTypes.SELECT,
      });

      res.json({
        success: true,
        data: {
          stats: { totalAmount, orderCount, avgOrderAmount, receivedAmount },
          trend,
          topProducts: topProductsResult,
          topCustomers: topCustomersResult,
        },
      });
    } catch (error) {
      logger.error('dashboard_sales_report_failed', { error });
      next(error);
    }
  },
);

registerDashboardPurchaseReportRoutes(router);

export default router;
