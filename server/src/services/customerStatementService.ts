import Decimal from 'decimal.js';
import { Op, QueryTypes, Transaction, where as sqlWhere } from 'sequelize';
import type {
  CustomerStatementPeriodRange,
  CustomerStatement,
} from '@shared/types/customer-statement';
import { Customer, FinanceLog, SalesOrder, sequelize } from '../models';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import { sqliteUtcIso, sqliteUtcTimestamp } from '../config/standaloneSqliteTime';
import { eachPage, ReconciliationDecimal } from './balanceReconciliationReader';
import {
  statementDate,
  statementLedgerEntry,
  statementMoney,
  shiftStatementDay,
} from './customerStatementSupport';

const SALES_LEDGER_REFERENCES = new Set([
  'sales_order',
  'sales_return',
  'sales_refund',
  'advance_settlement_cancel',
]);
const snapshot = <T>(read: (transaction: Transaction) => Promise<T>): Promise<T> =>
  sequelize.transaction(
    { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
    read,
  );
const iso = (value: Date | string): string => new Date(value).toISOString();

type LedgerAggregate = Record<
  | 'openingBalance'
  | 'purchaseAmount'
  | 'returnAmount'
  | 'receiptAmount'
  | 'refundAmount'
  | 'adjustmentAmount'
  | 'closingBalance'
  | 'currentBalance',
  string | number | null
>;
const LEDGER_CHANGE =
  "CASE WHEN type = 'receive' THEN -amount WHEN type IN ('receivable', 'pay') THEN amount ELSE 0 END";
const fundCashReferences = ['customer_fund_cash', 'customer_fund_cash_reversal'];
const statementAmountFields = {
  purchase: 'purchaseAmount',
  return: 'returnAmount',
  receipt: 'receiptAmount',
  refund: 'refundAmount',
  adjustment: 'adjustmentAmount',
} as const;

async function sqliteStatementSummary(
  customerId: number,
  start: Date,
  end: Date,
  firstOnPage: FinanceLog | undefined,
  transaction: Transaction,
) {
  const zero = new ReconciliationDecimal(0);
  const summary = {
    openingBalance: zero,
    purchaseAmount: zero,
    returnAmount: zero,
    receiptAmount: zero,
    refundAmount: zero,
    adjustmentAmount: zero,
    closingBalance: zero,
  };
  const startIso = start.toISOString();
  const endIso = end.toISOString();
  const firstInstant = firstOnPage && sqliteUtcIso(firstOnPage.createdAt);
  let previousPageChange = zero;
  let currentBalance = zero;
  await eachPage(
    (options) => FinanceLog.findAll(options),
    {
      attributes: ['id', 'type', 'refType', 'amount', 'createdAt'],
      where: {
        targetType: 'customer',
        targetId: customerId,
        type: { [Op.in]: ['receivable', 'receive', 'pay'] },
      },
      transaction,
    },
    (logs) => {
      for (const log of logs) {
        if (fundCashReferences.includes(log.refType ?? '')) continue;
        const instant = sqliteUtcIso(log.createdAt);
        const amount = new ReconciliationDecimal(log.amount);
        const change = log.type === 'receive' ? amount.negated() : amount;
        currentBalance = currentBalance.plus(change);
        if (instant < startIso) summary.openingBalance = summary.openingBalance.plus(change);
        if (instant >= endIso) continue;
        summary.closingBalance = summary.closingBalance.plus(change);
        if (instant < startIso) continue;
        const { type } = statementLedgerEntry(log);
        const field = statementAmountFields[type];
        summary[field] = summary[field].plus(type === 'return' ? amount.negated() : amount);
        if (
          firstOnPage &&
          firstInstant &&
          (instant < firstInstant || (instant === firstInstant && log.id < firstOnPage.id))
        ) {
          previousPageChange = previousPageChange.plus(change);
        }
      }
    },
  );
  const customer = await Customer.findOne({
    where: { id: customerId },
    attributes: ['balance'],
    transaction,
  });
  return {
    summary: {
      openingBalance: statementMoney(summary.openingBalance),
      purchaseAmount: statementMoney(summary.purchaseAmount),
      returnAmount: statementMoney(summary.returnAmount),
      receiptAmount: statementMoney(summary.receiptAmount),
      refundAmount: statementMoney(summary.refundAmount),
      adjustmentAmount: statementMoney(summary.adjustmentAmount),
      closingBalance: statementMoney(summary.closingBalance),
    },
    hasDiscrepancy: currentBalance
      .minus(customer?.balance ?? 0)
      .abs()
      .gt('0.01'),
    pageBalance: summary.openingBalance.plus(previousPageChange),
  };
}

async function statementSummary(
  customerId: number,
  dateRange: CustomerStatementPeriodRange,
  transaction: Transaction,
) {
  const start = statementDate(dateRange.startDate);
  const end = statementDate(shiftStatementDay(dateRange.endDate, 1));
  const [rows, customer] = await Promise.all([
    sequelize.query<LedgerAggregate>(
      `
      SELECT
        COALESCE(SUM(CASE WHEN created_at < :start THEN ${LEDGER_CHANGE} ELSE 0 END), 0) AS openingBalance,
        COALESCE(SUM(CASE WHEN created_at >= :start AND created_at < :end AND type = 'receivable' AND BINARY ref_type = 'sales_order' AND amount >= 0 THEN amount ELSE 0 END), 0) AS purchaseAmount,
        COALESCE(SUM(CASE WHEN created_at >= :start AND created_at < :end AND type = 'receivable' AND BINARY ref_type = 'sales_return' AND amount < 0 THEN -amount ELSE 0 END), 0) AS returnAmount,
        COALESCE(SUM(CASE WHEN created_at >= :start AND created_at < :end AND type = 'receive' THEN amount ELSE 0 END), 0) AS receiptAmount,
        COALESCE(SUM(CASE WHEN created_at >= :start AND created_at < :end AND type = 'pay' THEN amount ELSE 0 END), 0) AS refundAmount,
        COALESCE(SUM(CASE WHEN created_at >= :start AND created_at < :end AND type = 'receivable' AND NOT (COALESCE(BINARY ref_type, '') = 'sales_order' AND amount >= 0 OR COALESCE(BINARY ref_type, '') = 'sales_return' AND amount < 0) THEN amount ELSE 0 END), 0) AS adjustmentAmount,
        COALESCE(SUM(CASE WHEN created_at < :end THEN ${LEDGER_CHANGE} ELSE 0 END), 0) AS closingBalance,
        COALESCE(SUM(${LEDGER_CHANGE}), 0) AS currentBalance
      FROM finance_logs WHERE target_type = 'customer' AND target_id = :customerId
      AND COALESCE(BINARY ref_type, '') NOT IN ('customer_fund_cash', 'customer_fund_cash_reversal')`,
      { replacements: { customerId, start, end }, type: QueryTypes.SELECT, transaction },
    ),
    Customer.findOne({ where: { id: customerId }, attributes: ['balance'], transaction }),
  ]);
  const row = rows[0];
  const summary = {
    openingBalance: statementMoney(row?.openingBalance),
    purchaseAmount: statementMoney(row?.purchaseAmount),
    returnAmount: statementMoney(row?.returnAmount),
    receiptAmount: statementMoney(row?.receiptAmount),
    refundAmount: statementMoney(row?.refundAmount),
    adjustmentAmount: statementMoney(row?.adjustmentAmount),
    closingBalance: statementMoney(row?.closingBalance),
  };
  return {
    dateRange,
    start,
    end,
    summary,
    hasDiscrepancy: new Decimal(row?.currentBalance ?? 0)
      .minus(customer?.balance ?? 0)
      .abs()
      .gt('0.01'),
  };
}

/** 客户销售对账采用实际流水口径，不按当前订单状态倒推历史。 */
export async function getCustomerStatement(
  customerId: number,
  dateRange: CustomerStatementPeriodRange,
  page: number,
  pageSize: number,
): Promise<CustomerStatement> {
  return snapshot(async (transaction) => {
    const sqlite = getBoundStandaloneSqliteSequelize() === sequelize;
    const totals = sqlite ? undefined : await statementSummary(customerId, dateRange, transaction);
    const start = totals?.start ?? statementDate(dateRange.startDate);
    const end = totals?.end ?? statementDate(shiftStatementDay(dateRange.endDate, 1));
    const timestamp = sqliteUtcTimestamp('created_at');
    const where = {
      targetType: 'customer',
      targetId: customerId,
      [Op.or]: [{ refType: null }, { refType: { [Op.notIn]: fundCashReferences } }],
      type: { [Op.in]: ['receivable', 'receive', 'pay'] },
      ...(sqlite
        ? {
            [Op.and]: sqlWhere(timestamp, {
              [Op.gte]: start.toISOString(),
              [Op.lt]: end.toISOString(),
            }),
          }
        : { createdAt: { [Op.gte]: start, [Op.lt]: end } }),
    };
    const { rows, count } = await FinanceLog.findAndCountAll({
      where,
      attributes: ['id', 'type', 'refType', 'refId', 'amount', 'createdAt', 'remark'],
      order: [
        [sqlite ? timestamp : 'createdAt', 'ASC'],
        ['id', 'ASC'],
      ],
      limit: pageSize,
      offset: (page - 1) * pageSize,
      transaction,
    });
    const sqliteTotals = sqlite
      ? await sqliteStatementSummary(
          customerId,
          start,
          end,
          page > 1 ? rows[0] : undefined,
          transaction,
        )
      : undefined;
    const report = sqliteTotals ?? totals!;
    let balance = sqliteTotals?.pageBalance ?? new Decimal(report.summary.openingBalance);
    if (!sqlite && rows.length && page > 1) {
      const [prefix] = await sequelize.query<{ amount: string }>(
        `SELECT COALESCE(SUM(${LEDGER_CHANGE}), 0) AS amount FROM finance_logs WHERE target_type = 'customer' AND target_id = :customerId AND COALESCE(BINARY ref_type, '') NOT IN ('customer_fund_cash', 'customer_fund_cash_reversal') AND created_at >= :start AND (created_at < :date OR (created_at = :date AND id < :id))`,
        {
          replacements: {
            customerId,
            start,
            date: rows[0].createdAt,
            id: rows[0].id,
          },
          type: QueryTypes.SELECT,
          transaction,
        },
      );
      balance = balance.plus(prefix?.amount ?? 0);
    }
    const orderIds = rows
      .filter((row) => SALES_LEDGER_REFERENCES.has(row.refType ?? ''))
      .map((row) => Number(row.refId))
      .filter((id) => Number.isSafeInteger(id) && id > 0);
    const orders = orderIds.length
      ? await SalesOrder.findAll({
          where: { customerId, id: { [Op.in]: orderIds } },
          attributes: ['id', 'orderNo'],
          transaction,
        })
      : [];
    const ordersById = new Map(orders.map((order) => [Number(order.id), order]));
    const list = rows.map((row) => {
      const entry = statementLedgerEntry(row);
      balance = balance.plus(entry.balanceChange);
      const order = SALES_LEDGER_REFERENCES.has(row.refType ?? '')
        ? ordersById.get(Number(row.refId))
        : undefined;
      return {
        id: row.id,
        date: sqlite ? sqliteUtcIso(row.createdAt) : iso(row.createdAt),
        ...entry,
        balance: statementMoney(balance),
        orderId: order?.id ?? null,
        orderNo: order?.orderNo ?? null,
        remark: row.remark || '',
      };
    });
    return {
      dateRange,
      summary: report.summary,
      hasDiscrepancy: report.hasDiscrepancy,
      basis: 'finance_logs' as const,
      list,
      total: count,
      page,
      pageSize,
    };
  });
}
