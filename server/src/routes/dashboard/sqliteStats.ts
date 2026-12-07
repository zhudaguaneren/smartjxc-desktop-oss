import type Decimal from 'decimal.js';
import { Op, where, type Transaction } from 'sequelize';
import { ExactDecimal } from '../../config/standaloneSqliteDecimals';
import { sqliteUtcIso, sqliteUtcTimestamp } from '../../config/standaloneSqliteTime';
import { PurchaseOrder, SalesOrder, sequelize } from '../../models';
import { eachPage } from '../../services/balanceReconciliationReader';
import { readStandaloneSqliteStockTotals } from '../../services/stockSummaryQueryService';
import {
  FINANCIAL_PURCHASE_ORDER_STATUSES,
  FINANCIAL_SALES_ORDER_STATUSES,
} from '../../utils/financeRecognition';

type OrderAmountRow = {
  id: number;
  totalAmount: string | null;
  returnedAmount: string | null;
  utc: string;
};

type SalesAmountRow = OrderAmountRow & { status: string; orderType: string | null };

export const shanghaiMidnightUtc = (day: string) => new Date(day + 'T00:00:00+08:00').toISOString();
export const shanghaiDayKey = (value: Date | string) =>
  new Date(Date.parse(sqliteUtcIso(value)) + 8 * 60 * 60 * 1_000).toISOString().slice(0, 10);

export function sqliteDashboardDateRange(column: string, from: string, until: string) {
  return where(sqliteUtcTimestamp(column), { [Op.gte]: from, [Op.lt]: until });
}

export async function readStandaloneSqliteTrendAmounts(
  transaction: Transaction,
  from: string,
  until: string,
  includeSales: boolean,
) {
  const sales = new Map<string, Decimal>();
  const purchases = new Map<string, Decimal>();
  const add = (totals: Map<string, Decimal>, order: OrderAmountRow, deductReturn: boolean) => {
    const day = shanghaiDayKey(order.utc);
    const amount = new ExactDecimal(order.totalAmount ?? 0);
    const net = deductReturn ? amount.minus(order.returnedAmount ?? 0) : amount;
    totals.set(day, (totals.get(day) ?? new ExactDecimal(0)).plus(net));
  };
  if (includeSales) {
    await eachPage(
      (options) => SalesOrder.findAll(options) as unknown as Promise<SalesAmountRow[]>,
      {
        attributes: [
          'id',
          'totalAmount',
          'returnedAmount',
          'orderType',
          [sqliteUtcTimestamp('SalesOrder.created_at'), 'utc'],
        ],
        where: {
          [Op.and]: sqliteDashboardDateRange('SalesOrder.created_at', from, until),
          status: { [Op.in]: [...FINANCIAL_SALES_ORDER_STATUSES] },
        },
        raw: true,
        transaction,
      },
      (orders) => {
        for (const order of orders) {
          if (order.orderType !== 'customer_fund' && order.orderType !== 'customer_fund_overage') {
            add(sales, order, true);
          }
        }
      },
    );
  }
  await eachPage(
    (options) => PurchaseOrder.findAll(options) as unknown as Promise<OrderAmountRow[]>,
    {
      attributes: ['id', 'totalAmount', [sqliteUtcTimestamp('PurchaseOrder.created_at'), 'utc']],
      where: {
        [Op.and]: sqliteDashboardDateRange('PurchaseOrder.created_at', from, until),
        status: { [Op.in]: ['pending', 'completed'] },
      },
      raw: true,
      transaction,
    },
    (orders) => {
      for (const order of orders) add(purchases, order, false);
    },
  );
  return { sales, purchases };
}

export function readStandaloneSqliteDashboardStats({
  today,
  tomorrow,
  yesterday,
  thisMonth,
  nextMonth,
  lastMonth,
}: {
  today: string;
  tomorrow: string;
  yesterday: string;
  thisMonth: string;
  nextMonth: string;
  lastMonth: string;
}) {
  return sequelize.transaction({ readOnly: true }, async (transaction) => {
    let todaySales = new ExactDecimal(0);
    let yesterdaySales = new ExactDecimal(0);
    let monthSales = new ExactDecimal(0);
    let monthPurchase = new ExactDecimal(0);
    let lastMonthPurchase = new ExactDecimal(0);
    let todayOrderCount = 0;
    let yesterdayOrderCount = 0;
    const recognizedSales = new Set<string>(FINANCIAL_SALES_ORDER_STATUSES);
    await eachPage(
      (options) => SalesOrder.findAll(options) as unknown as Promise<SalesAmountRow[]>,
      {
        attributes: [
          'id',
          'totalAmount',
          'returnedAmount',
          'status',
          'orderType',
          [sqliteUtcTimestamp('SalesOrder.created_at'), 'utc'],
        ],
        where: sqliteDashboardDateRange(
          'SalesOrder.created_at',
          yesterday < thisMonth ? yesterday : thisMonth,
          nextMonth,
        ),
        raw: true,
        transaction,
      },
      (orders) => {
        for (const order of orders) {
          const isToday = order.utc >= today && order.utc < tomorrow;
          const isYesterday = order.utc >= yesterday && order.utc < today;
          if (isToday) todayOrderCount++;
          if (isYesterday) yesterdayOrderCount++;
          if (
            !recognizedSales.has(order.status) ||
            order.orderType === 'customer_fund' ||
            order.orderType === 'customer_fund_overage'
          ) {
            continue;
          }
          const amount = new ExactDecimal(order.totalAmount ?? 0).minus(order.returnedAmount ?? 0);
          if (isToday) todaySales = todaySales.plus(amount);
          if (isYesterday) yesterdaySales = yesterdaySales.plus(amount);
          if (order.utc >= thisMonth) monthSales = monthSales.plus(amount);
        }
      },
    );
    await eachPage(
      (options) => PurchaseOrder.findAll(options) as unknown as Promise<OrderAmountRow[]>,
      {
        attributes: [
          'id',
          'totalAmount',
          'returnedAmount',
          [sqliteUtcTimestamp('PurchaseOrder.created_at'), 'utc'],
        ],
        where: {
          [Op.and]: sqliteDashboardDateRange('PurchaseOrder.created_at', lastMonth, nextMonth),
          status: { [Op.in]: [...FINANCIAL_PURCHASE_ORDER_STATUSES] },
        },
        raw: true,
        transaction,
      },
      (orders) => {
        for (const order of orders) {
          const amount = new ExactDecimal(order.totalAmount ?? 0).minus(order.returnedAmount ?? 0);
          if (order.utc >= thisMonth) monthPurchase = monthPurchase.plus(amount);
          else lastMonthPurchase = lastMonthPurchase.plus(amount);
        }
      },
    );
    const { summary } = await readStandaloneSqliteStockTotals(transaction);
    return {
      todaySales: todaySales.toNumber(),
      yesterdaySales: yesterdaySales.toNumber(),
      monthSales: monthSales.toNumber(),
      monthPurchase: monthPurchase.toNumber(),
      lastMonthPurchase: lastMonthPurchase.toNumber(),
      todayOrderCount,
      yesterdayOrderCount,
      inventoryValue: summary.totalValue,
    };
  });
}
