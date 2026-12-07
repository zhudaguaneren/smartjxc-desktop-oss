import Decimal from 'decimal.js';
import { col, fn, literal, type Transaction, type WhereOptions } from 'sequelize';
import type { StockWarningSettings } from '../../../shared/contracts/stock-warning';
import { ExactDecimal } from '../config/standaloneSqliteDecimals';
import Category from '../models/Category';
import Product from '../models/Product';
import type { StockSummaryResult } from '../utils/stockSummary';
import { eachPage } from './balanceReconciliationReader';

type AggregateRow = Record<string, string | number | null>;

export interface StockWarningSummary {
  totalProducts: number;
  outOfStock: number;
  severe: number;
  warning: number;
}

export const emptyStockWarningSummary = (): StockWarningSummary => ({
  totalProducts: 0,
  outOfStock: 0,
  severe: 0,
  warning: 0,
});

// 库存查询卡片保持全局有效商品口径，数据库只返回一行汇总。
export const readStockSummary = async (): Promise<StockSummaryResult> => {
  const [row] = (await Product.findAll({
    attributes: [
      [fn('COUNT', col('id')), 'totalProducts'],
      [fn('SUM', literal('COALESCE(stock_qty, 0)')), 'totalStock'],
      [fn('SUM', literal('COALESCE(stock_qty, 0) * COALESCE(cost_price, 0)')), 'totalValue'],
      [
        fn(
          'SUM',
          literal(
            'CASE WHEN COALESCE(stock_qty, 0) <> 0 AND COALESCE(stock_qty, 0) <= COALESCE(min_stock, 0) THEN 1 ELSE 0 END',
          ),
        ),
        'warningCount',
      ],
      [
        fn('SUM', literal('CASE WHEN COALESCE(stock_qty, 0) = 0 THEN 1 ELSE 0 END')),
        'zeroStockCount',
      ],
    ],
    where: { status: 1 },
    raw: true,
  })) as unknown as AggregateRow[];
  return {
    totalProducts: Number(row?.totalProducts) || 0,
    totalStock: Number(row?.totalStock) || 0,
    totalValue: new Decimal(row?.totalValue || 0)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      .toNumber(),
    warningCount: Number(row?.warningCount) || 0,
    zeroStockCount: Number(row?.zeroStockCount) || 0,
  };
};

type StockValueRow = {
  id: number;
  categoryId: number | null;
  categoryName: string | null;
  stockQty: number | null;
  minStock: number | null;
  costPrice: string | null;
};

export async function readStandaloneSqliteStockTotals(transaction: Transaction) {
  const summary: StockSummaryResult = {
    totalProducts: 0,
    totalStock: 0,
    totalValue: 0,
    warningCount: 0,
    zeroStockCount: 0,
  };
  let value = new ExactDecimal(0);
  const distribution = new Map<
    number | null,
    { categoryName: string; stockQty: number; stockValue: Decimal }
  >();
  await eachPage(
    (options) => Product.findAll(options) as unknown as Promise<StockValueRow[]>,
    {
      attributes: [
        'id',
        'categoryId',
        'stockQty',
        'minStock',
        'costPrice',
        [col('category.name'), 'categoryName'],
      ],
      where: { status: 1 },
      include: [{ model: Category, as: 'category', attributes: [] }],
      raw: true,
      transaction,
    },
    (rows) => {
      for (const row of rows) {
        const quantity = row.stockQty ?? 0;
        const amount = new ExactDecimal(row.costPrice ?? 0).times(quantity);
        summary.totalProducts++;
        summary.totalStock += quantity;
        value = value.plus(amount);
        if (quantity === 0) summary.zeroStockCount++;
        else if (quantity <= (row.minStock ?? 0)) summary.warningCount++;

        const bucket = distribution.get(row.categoryId) ?? {
          categoryName: row.categoryName || '未分类',
          stockQty: 0,
          stockValue: new ExactDecimal(0),
        };
        bucket.stockQty += quantity;
        bucket.stockValue = bucket.stockValue.plus(amount);
        distribution.set(row.categoryId, bucket);
      }
    },
  );
  summary.totalValue = value.toNumber();
  return {
    summary,
    distribution: Array.from(distribution.entries())
      .sort(([left], [right]) => (left ?? 0) - (right ?? 0))
      .map(([, item]) => ({ ...item, stockValue: item.stockValue.toNumber() })),
  };
}

// 接收已应用搜索、分类和预警阈值的全集条件；等级筛选和分页只作用于列表。
export const readStockWarningSummary = async (
  where: WhereOptions,
  settings: StockWarningSettings,
): Promise<StockWarningSummary> => {
  const [row] = (await Product.findAll({
    attributes: [
      [fn('COUNT', col('id')), 'totalProducts'],
      [fn('SUM', literal('CASE WHEN stock_qty <= 0 THEN 1 ELSE 0 END')), 'outOfStock'],
      [
        fn(
          'SUM',
          literal(
            'CASE WHEN stock_qty > 0 AND stock_qty * 100 <= min_stock * :warningLevel2 THEN 1 ELSE 0 END',
          ),
        ),
        'severe',
      ],
      [
        fn(
          'SUM',
          literal(
            'CASE WHEN stock_qty > 0 AND stock_qty * 100 > min_stock * :warningLevel2 THEN 1 ELSE 0 END',
          ),
        ),
        'warning',
      ],
    ],
    where,
    replacements: {
      warningLevel1: settings.warningLevel1,
      warningLevel2: settings.warningLevel2,
    },
    raw: true,
  })) as unknown as AggregateRow[];
  return {
    totalProducts: Number(row?.totalProducts) || 0,
    outOfStock: Number(row?.outOfStock) || 0,
    severe: Number(row?.severe) || 0,
    warning: Number(row?.warning) || 0,
  };
};
