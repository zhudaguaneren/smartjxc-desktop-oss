import type Decimal from 'decimal.js';
import { Op, QueryTypes, where, type Transaction } from 'sequelize';
import { ExactDecimal } from '../../config/standaloneSqliteDecimals';
import { sqliteUtcTimestamp } from '../../config/standaloneSqliteTime';
import { Customer, FinanceLog, sequelize, Supplier } from '../../models';
import { eachPage } from '../../services/balanceReconciliationReader';
import { FINANCIAL_SALES_ORDER_STATUSES } from '../../utils/financeRecognition';
import { shanghaiDayKey } from './sqliteStats';

type Ranking = 'product' | 'category' | 'customer';
type RankRow = {
  id: number;
  groupId: number;
  name: string;
  code?: string | null;
  shortName?: string | null;
  quantity?: number | null;
  returnedQty?: number | null;
  price?: string | null;
  amount?: string | null;
  returnedAmount?: string | null;
  receivedAmount?: string | null;
  utc?: string;
};

type RankWindow = { from: string; until?: string; customerId?: number | null };

const rankSource = {
  product: `SELECT si.id, p.id AS groupId, p.name, p.code, si.quantity,
    si.returned_qty AS returnedQty, si.price, si.amount
    FROM sales_items si JOIN sales_orders so ON so.id = si.order_id
    JOIN products p ON p.id = si.product_id`,
  category: `SELECT si.id, c.id AS groupId, c.name, si.quantity,
    si.returned_qty AS returnedQty, si.price
    FROM sales_items si JOIN sales_orders so ON so.id = si.order_id
    JOIN products p ON p.id = si.product_id JOIN categories c ON c.id = p.category_id`,
  customer: `SELECT so.id, c.id AS groupId, c.name, c.short_name AS shortName,
    so.total_amount AS amount, so.returned_amount AS returnedAmount,
    so.received_amount AS receivedAmount, strftime('%Y-%m-%dT%H:%M:%fZ', so.created_at) AS utc
    FROM sales_orders so JOIN customers c ON c.id = so.customer_id`,
};

async function eachRankingPage(
  ranking: Ranking,
  window: RankWindow,
  transaction: Transaction,
  consume: (row: RankRow) => void,
) {
  const id = ranking === 'customer' ? 'so.id' : 'si.id';
  let lastId = 0;
  for (;;) {
    const rows = await sequelize.query<RankRow>(
      `${rankSource[ranking]} WHERE ${id} > :lastId
       AND so.status IN (:statuses)
       AND COALESCE(so.order_type, 'standard') NOT IN ('customer_fund', 'customer_fund_overage')
       AND strftime('%Y-%m-%dT%H:%M:%fZ', so.created_at) >= :from
       AND (:until IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', so.created_at) < :until)
       AND (:customerId IS NULL OR so.customer_id = :customerId)
       ORDER BY ${id} ASC LIMIT 500`,
      {
        type: QueryTypes.SELECT,
        replacements: {
          lastId,
          from: window.from,
          until: window.until ?? null,
          customerId: window.customerId ?? null,
          statuses: [...FINANCIAL_SALES_ORDER_STATUSES],
        },
        transaction,
      },
    );
    for (const row of rows) consume(row);
    if (rows.length < 500) return;
    lastId = rows[rows.length - 1].id;
  }
}

type Rank = {
  id: number;
  name: string;
  code: string | null;
  shortName: string | null;
  amount: Decimal;
  quantity: Decimal;
  orders: number;
};

export function readStandaloneSqliteRanking(ranking: Ranking, days: number) {
  const from = new Date(Date.now() - days * 86_400_000).toISOString();
  return sequelize.transaction({ readOnly: true }, async (transaction) => {
    const groups = new Map<number, Rank>();
    await eachRankingPage(ranking, { from }, transaction, (row) => {
      const group = groups.get(row.groupId) ?? {
        id: row.groupId,
        name: row.name,
        code: row.code ?? null,
        shortName: row.shortName ?? null,
        amount: new ExactDecimal(0),
        quantity: new ExactDecimal(0),
        orders: 0,
      };
      if (ranking === 'customer') {
        group.amount = group.amount.plus(row.amount ?? 0).minus(row.returnedAmount ?? 0);
        group.orders++;
      } else {
        const net = Math.max((row.quantity ?? 0) - (row.returnedQty ?? 0), 0);
        group.amount = group.amount.plus(new ExactDecimal(row.price ?? 0).times(net));
        group.quantity = group.quantity.plus(net);
      }
      groups.set(row.groupId, group);
    });
    const ranked = [...groups.values()];
    if (ranking === 'product') {
      return ranked
        .sort((left, right) => right.quantity.comparedTo(left.quantity) || left.id - right.id)
        .slice(0, 10)
        .map(({ name, code, amount, quantity }) => ({
          name,
          code,
          total_qty: quantity.toFixed(0),
          total_amount: amount.toFixed(2),
        }));
    }
    const byAmount = ranked.sort(
      (left, right) => right.amount.comparedTo(left.amount) || left.id - right.id,
    );
    return ranking === 'category'
      ? byAmount.slice(0, 8).map(({ name, amount }) => ({ name, total_amount: amount.toFixed(2) }))
      : byAmount.slice(0, 10).map(({ name, shortName, amount, orders }) => ({
          name,
          short_name: shortName,
          order_count: orders,
          total_amount: amount.toFixed(2),
        }));
  });
}

export function readStandaloneSqliteSalesReport(window: RankWindow) {
  return sequelize.transaction({ readOnly: true }, async (transaction) => {
    let total = new ExactDecimal(0);
    let received = new ExactDecimal(0);
    let orderCount = 0;
    const customers = new Map<
      number,
      {
        id: number;
        name: string;
        shortName: string | null;
        amount: Decimal;
        orders: number;
      }
    >();
    const days = new Map<string, { date: string; customerName: string; amount: Decimal }>();
    await eachRankingPage('customer', window, transaction, (row) => {
      if (!row.utc) throw new Error('SQLite 销售报表缺少业务时点');
      const amount = new ExactDecimal(row.amount ?? 0).minus(row.returnedAmount ?? 0);
      total = total.plus(amount);
      received = received.plus(row.receivedAmount ?? 0);
      orderCount++;
      const customer = customers.get(row.groupId) ?? {
        id: row.groupId,
        name: row.name,
        shortName: row.shortName ?? null,
        amount: new ExactDecimal(0),
        orders: 0,
      };
      customer.amount = customer.amount.plus(amount);
      customer.orders++;
      customers.set(row.groupId, customer);
      const date = shanghaiDayKey(row.utc);
      const customerName = row.shortName || row.name;
      const key = JSON.stringify([date, customerName]);
      const daily = days.get(key) ?? { date, customerName, amount: new ExactDecimal(0) };
      daily.amount = daily.amount.plus(amount);
      days.set(key, daily);
    });
    const products = new Map<
      number,
      { id: number; name: string; quantity: Decimal; amount: Decimal }
    >();
    await eachRankingPage('product', window, transaction, (row) => {
      const product = products.get(row.groupId) ?? {
        id: row.groupId,
        name: row.name,
        quantity: new ExactDecimal(0),
        amount: new ExactDecimal(0),
      };
      product.quantity = product.quantity.plus(row.quantity ?? 0);
      product.amount = product.amount.plus(row.amount ?? 0);
      products.set(row.groupId, product);
    });
    return {
      stats: {
        totalAmount: total.toNumber(),
        orderCount,
        avgOrderAmount: orderCount ? total.toNumber() / orderCount : 0,
        receivedAmount: received.toNumber(),
      },
      trend: [...days.values()]
        .sort(
          (left, right) =>
            left.date.localeCompare(right.date) ||
            left.customerName.localeCompare(right.customerName, 'zh-CN'),
        )
        .map(({ date, customerName, amount }) => ({
          date,
          customerName,
          amount: amount.toNumber(),
        })),
      topProducts: [...products.values()]
        .sort((left, right) => right.quantity.comparedTo(left.quantity) || left.id - right.id)
        .slice(0, 10)
        .map(({ name, quantity, amount }) => ({
          name,
          total_qty: quantity.toFixed(0),
          total_amount: amount.toFixed(2),
        })),
      topCustomers: [...customers.values()]
        .sort((left, right) => right.amount.comparedTo(left.amount) || left.id - right.id)
        .slice(0, 10)
        .map(({ name, shortName, amount, orders }) => ({
          name,
          short_name: shortName,
          total_amount: amount.toFixed(2),
          order_count: orders,
        })),
    };
  });
}

export function readStandaloneSqliteFinanceOverview(from: string) {
  return sequelize.transaction({ readOnly: true }, async (transaction) => {
    let received = new ExactDecimal(0);
    let paid = new ExactDecimal(0);
    await eachPage(
      (options) => FinanceLog.findAll(options),
      {
        attributes: ['id', 'type', 'amount'],
        where: {
          type: { [Op.in]: ['receive', 'pay'] },
          [Op.and]: where(sqliteUtcTimestamp('FinanceLog.created_at'), { [Op.gte]: from }),
        },
        transaction,
      },
      (logs) => {
        for (const log of logs) {
          if (log.type === 'receive') received = received.plus(log.amount);
          else paid = paid.plus(log.amount);
        }
      },
    );
    const recentLogs = await FinanceLog.findAll({
      include: [
        { model: Customer, as: 'customer', attributes: ['name'] },
        { model: Supplier, as: 'supplier', attributes: ['name'] },
      ],
      order: [
        ['createdAt', 'DESC'],
        ['id', 'DESC'],
      ],
      limit: 5,
      transaction,
    });
    return { monthReceived: received.toNumber(), monthPaid: paid.toNumber(), recentLogs };
  });
}
