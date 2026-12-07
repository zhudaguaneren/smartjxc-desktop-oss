import type Decimal from 'decimal.js';
import { QueryTypes, type Transaction } from 'sequelize';
import { ExactDecimal } from '../../config/standaloneSqliteDecimals';
import { Product, sequelize } from '../../models';
import { PURCHASE_REPORT_INCLUDED_STATUSES } from '../../utils/purchaseReportAnalysis';
import { shanghaiDayKey, shanghaiMidnightUtc } from './sqliteStats';

type Scope = {
  from: string;
  until: string;
  supplierId: number | null;
  productId: number | null;
};

type Line = {
  id: number;
  orderId: number;
  orderNo: string;
  supplierId: number | null;
  supplierName: string | null;
  paymentSupplierId: number;
  productId: number | null;
  productName: string | null;
  utc: string;
  quantity: number;
  returnedQty: number;
  price: string;
  amount: string;
};

type Aggregate = { amount: Decimal; quantity: Decimal };
const totals = (): Aggregate => ({ amount: new ExactDecimal(0), quantity: new ExactDecimal(0) });
const recentLimit = 500;
const timestamp = "strftime('%Y-%m-%dT%H:%M:%fZ', po.created_at)";
const selectLines = `SELECT
  pi.id, po.id AS orderId, po.order_no AS orderNo,
  pi.supplier_id AS supplierId, supplier.name AS supplierName,
  COALESCE(pi.supplier_id, po.supplier_id) AS paymentSupplierId,
  product.id AS productId, product.name AS productName,
  ${timestamp} AS utc, pi.quantity, pi.returned_qty AS returnedQty, pi.price, pi.amount
FROM purchase_items pi
JOIN purchase_orders po ON po.id = pi.order_id
LEFT JOIN products product ON product.id = pi.product_id
LEFT JOIN suppliers supplier ON supplier.id = pi.supplier_id
WHERE po.status IN (:statuses)
  AND ${timestamp} >= :from AND ${timestamp} < :until
  AND (:supplierId IS NULL OR COALESCE(pi.supplier_id, po.supplier_id) = :supplierId)`;

export function sqliteReportWindow(startDate: unknown, endDate: unknown) {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/u;
  const parseTimestamp = (value: string) =>
    Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/iu.test(value) ? value : value + '+08:00');
  const from =
    typeof startDate === 'string'
      ? dateOnly.test(startDate)
        ? shanghaiMidnightUtc(startDate)
        : new Date(parseTimestamp(startDate)).toISOString()
      : new Date(Date.now() - 30 * 86_400_000).toISOString();
  const until =
    typeof endDate === 'string'
      ? new Date(
          dateOnly.test(endDate)
            ? Date.parse(shanghaiMidnightUtc(endDate)) + 86_400_000
            : parseTimestamp(endDate) + 1,
        ).toISOString()
      : new Date(Date.now() + 1).toISOString();
  return { from, until };
}

export function sqlitePurchaseReportScope(input: {
  startDate: unknown;
  endDate: unknown;
  supplierId: number | null;
  productId: number | null;
}): Scope {
  const { startDate, endDate, supplierId, productId } = input;
  return { ...sqliteReportWindow(startDate, endDate), supplierId, productId };
}

function readLines(
  suffix: string,
  scope: Scope,
  transaction: Transaction,
  filter: { lastId?: number; trendProductId?: number },
) {
  return sequelize.query<Line>(selectLines + suffix, {
    type: QueryTypes.SELECT,
    transaction,
    replacements: { ...scope, ...filter, statuses: [...PURCHASE_REPORT_INCLUDED_STATUSES] },
  });
}

async function eachLine(
  scope: Scope,
  transaction: Transaction,
  consume: (line: Line) => void,
  trendProductId?: number,
): Promise<void> {
  let lastId = 0;
  for (;;) {
    const page = await readLines(
      ` AND pi.id > :lastId
        ${trendProductId === undefined ? '' : 'AND pi.product_id = :trendProductId'}
        ORDER BY pi.id ASC LIMIT 500`,
      scope,
      transaction,
      { lastId, trendProductId },
    );
    for (const line of page) consume(line);
    if (page.length < 500) return;
    lastId = page[page.length - 1].id;
  }
}

const netQuantity = (line: Line) => Math.max(line.quantity - line.returnedQty, 0);
const netAmount = (line: Line) => new ExactDecimal(line.price).times(netQuantity(line));
const amountRank = <T extends Aggregate>(left: T, right: T) => right.amount.comparedTo(left.amount);

function addLine(total: Aggregate, line: Line, amount: Decimal) {
  total.quantity = total.quantity.plus(netQuantity(line));
  total.amount = total.amount.plus(amount);
}

type PriceAggregate = Aggregate & { min?: Decimal; max?: Decimal; orders: Set<number> };
const prices = (): PriceAggregate => ({ ...totals(), orders: new Set<number>() });

function addPrice(total: PriceAggregate, line: Line, amount: Decimal) {
  addLine(total, line, amount);
  const price = new ExactDecimal(line.price);
  total.min = total.min === undefined || price.lt(total.min) ? price : total.min;
  total.max = total.max === undefined || price.gt(total.max) ? price : total.max;
  total.orders.add(line.orderId);
}

function priceBounds(total: PriceAggregate) {
  return {
    avg: total.quantity.gt(0) ? total.amount.div(total.quantity).toDecimalPlaces(6).toNumber() : 0,
    min: total.min?.toNumber() ?? 0,
    max: total.max?.toNumber() ?? 0,
  };
}

export function readStandaloneSqlitePurchaseReport(scope: Scope) {
  return sequelize.transaction({ readOnly: true }, async (transaction) => {
    const payments = new Map<
      string,
      {
        orderId: number;
        supplierId: number;
        selected: boolean;
        totalAmount: Decimal;
        selectedAmount: Decimal;
        baseAmount: Decimal;
      }
    >();
    const productRanks = new Map<number, Aggregate & { id: number; name: string }>();
    const supplierRanks = new Map<
      number,
      Aggregate & { id: number; name: string; orders: Set<number> }
    >();
    const trendDays = new Map<string, { date: string; supplierName: string; amount: Decimal }>();
    const chartsIncludeSupplier = (line: Line) =>
      scope.supplierId === null || line.supplierId === scope.supplierId;
    await eachLine(scope, transaction, (line) => {
      const key = `${line.orderId}:${line.paymentSupplierId}`;
      const payment = payments.get(key) ?? {
        orderId: line.orderId,
        supplierId: line.paymentSupplierId,
        selected: false,
        totalAmount: new ExactDecimal(0),
        selectedAmount: new ExactDecimal(0),
        baseAmount: new ExactDecimal(0),
      };
      payment.baseAmount = payment.baseAmount.plus(line.amount);
      payments.set(key, payment);
      if (scope.productId !== null && line.productId !== scope.productId) return;
      const amount = netAmount(line);
      payment.selected = true;
      payment.totalAmount = payment.totalAmount.plus(amount);
      payment.selectedAmount = payment.selectedAmount.plus(line.amount);
      if (!chartsIncludeSupplier(line)) return;
      if (line.productId !== null && line.productName !== null) {
        const item = productRanks.get(line.productId) ?? {
          ...totals(),
          id: line.productId,
          name: line.productName,
        };
        addLine(item, line, amount);
        productRanks.set(line.productId, item);
      }
      if (line.supplierId === null || line.supplierName === null) return;
      const supplier = supplierRanks.get(line.supplierId) ?? {
        ...totals(),
        id: line.supplierId,
        name: line.supplierName,
        orders: new Set<number>(),
      };
      addLine(supplier, line, amount);
      supplier.orders.add(line.orderId);
      supplierRanks.set(line.supplierId, supplier);
      const date = shanghaiDayKey(line.utc);
      const trendKey = JSON.stringify([date, line.supplierName]);
      const day = trendDays.get(trendKey) ?? {
        date,
        supplierName: line.supplierName,
        amount: new ExactDecimal(0),
      };
      day.amount = day.amount.plus(amount);
      trendDays.set(trendKey, day);
    });
    const paymentRows = [...payments.values()]
      .filter(({ selected }) => selected)
      .map((row) => ({
        orderId: row.orderId,
        supplierId: row.supplierId,
        totalAmount: row.totalAmount.toFixed(2),
        selectedAmount: row.selectedAmount.toFixed(2),
        baseAmount: row.baseAmount.toFixed(2),
      }));
    const topProducts = [...productRanks.values()]
      .sort((a, b) => amountRank(a, b) || a.id - b.id)
      .slice(0, 10)
      .map(({ id, name, quantity, amount }) => ({
        product_id: id,
        name,
        total_qty: quantity.toFixed(0),
        total_amount: amount.toFixed(2),
      }));
    const topSuppliers = [...supplierRanks.values()]
      .sort((a, b) => amountRank(a, b) || a.id - b.id)
      .slice(0, 10)
      .map(({ name, amount, orders }) => ({
        name,
        total_amount: amount.toFixed(2),
        order_count: orders.size,
      }));
    const trend = [...trendDays.values()]
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.supplierName.localeCompare(b.supplierName, 'zh-CN'),
      )
      .map(({ date, supplierName, amount }) => ({ date, supplierName, amount: amount.toNumber() }));
    const trendProductId = scope.productId ?? topProducts[0]?.product_id ?? null;
    const selected =
      trendProductId === null
        ? null
        : await Product.findByPk(trendProductId, {
            attributes: ['id', 'name'],
            transaction,
          });
    const selectedProduct = selected ? { id: selected.id, name: selected.name } : null;
    const productDays = new Map<string, PriceAggregate>();
    const productSuppliers = new Map<number, PriceAggregate & { name: string }>();
    let purchaseRecords: Line[] = [];
    if (trendProductId !== null) {
      await eachLine(
        scope,
        transaction,
        (line) => {
          if (!chartsIncludeSupplier(line)) return;
          const amount = netAmount(line);
          const day = shanghaiDayKey(line.utc);
          const dayTotal = productDays.get(day) ?? prices();
          addPrice(dayTotal, line, amount);
          productDays.set(day, dayTotal);
          if (line.supplierId === null || line.supplierName === null) return;
          const supplier = productSuppliers.get(line.supplierId) ?? {
            ...prices(),
            name: line.supplierName,
          };
          addPrice(supplier, line, amount);
          productSuppliers.set(line.supplierId, supplier);
        },
        trendProductId,
      );
      purchaseRecords = await readLines(
        ` AND pi.product_id = :trendProductId AND supplier.id IS NOT NULL
          AND (:supplierId IS NULL OR pi.supplier_id = :supplierId)
          ORDER BY ${timestamp} DESC, pi.id DESC LIMIT ${recentLimit}`,
        scope,
        transaction,
        { trendProductId },
      );
    }
    const orderedDays = [...productDays.entries()].sort(([left], [right]) =>
      left.localeCompare(right),
    );
    const productTrendRows = orderedDays.map(([date, total]) => {
      const { avg, min, max } = priceBounds(total);
      return {
        date,
        quantity: total.quantity.toNumber(),
        amount: total.amount.toNumber(),
        avg_price: avg,
        min_price: min,
        max_price: max,
      };
    });
    const supplierBreakdownRows = [...productSuppliers.entries()]
      .sort(
        ([leftId, left], [rightId, right]) =>
          right.quantity.comparedTo(left.quantity) || leftId - rightId,
      )
      .map(([, total]) => {
        const { avg, min, max } = priceBounds(total);
        return {
          supplierName: total.name,
          total_qty: total.quantity.toNumber(),
          weighted_avg_price: avg,
          min_price: min,
          max_price: max,
          purchase_times: total.orders.size,
        };
      });
    return {
      paymentRows,
      trend,
      topProducts,
      topSuppliers,
      selectedProduct,
      productTrendRows,
      supplierBreakdownRows,
      purchaseRecordsRows: purchaseRecords.map((line) => ({
        date: shanghaiDayKey(line.utc),
        orderNo: line.orderNo,
        supplierName: line.supplierName,
        quantity: netQuantity(line),
        price: line.price,
        amount: netAmount(line).toFixed(2),
      })),
    };
  });
}
