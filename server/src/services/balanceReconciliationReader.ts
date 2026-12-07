import Decimal from 'decimal.js';
import {
  Op,
  col,
  fn,
  literal,
  type FindOptions,
  type Transaction,
  type WhereOptions,
} from 'sequelize';
import { FinanceLog, PurchaseItem, PurchaseOrder, SalesOrder } from '../models';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import { calculateReturnedLineAmount } from '../utils/financeCalculation';
import {
  FINANCIAL_PURCHASE_ORDER_STATUSES,
  FINANCIAL_SALES_ORDER_STATUSES,
} from '../utils/financeRecognition';

export const RECONCILIATION_ROW_BATCH_SIZE = 500;
export const RECONCILIATION_ORDER_BATCH_SIZE = 100;
export const ReconciliationDecimal = Decimal.clone({ precision: 65 });
const ZERO = new ReconciliationDecimal(0);
const money = (value: Decimal.Value | null | undefined) => new ReconciliationDecimal(value ?? 0);
const round = (value: Decimal) => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

// 每次最多持有一页原始历史行；回调只能保留汇总，不能累积明细数组。
export async function eachPage<T extends { id: number }>(
  read: (options: FindOptions) => Promise<T[]>,
  options: FindOptions,
  consume: (rows: T[]) => Promise<void> | void,
  size = RECONCILIATION_ROW_BATCH_SIZE,
): Promise<void> {
  let lastId = 0;
  for (;;) {
    const rows = await read({
      ...options,
      where: lastId
        ? { [Op.and]: [options.where || {}, { id: { [Op.gt]: lastId } }] }
        : options.where,
      order: [['id', 'ASC']],
      limit: size,
    });
    if (!rows.length) return;
    await consume(rows);
    if (rows.length < size) return;
    const nextId = Number(rows[rows.length - 1].id);
    if (!Number.isInteger(nextId) || nextId <= lastId) throw new Error('对账游标未前进');
    lastId = nextId;
  }
}

export type CustomerOrderTotal = { salesTotal: Decimal; allocatedReceipts: Decimal };
export async function readCustomerOrderTotals(transaction: Transaction, customerId?: number) {
  const where = {
    status: [...FINANCIAL_SALES_ORDER_STATUSES],
    ...(customerId ? { customerId } : {}),
  };
  if (getBoundStandaloneSqliteSequelize()) {
    const totals = new Map<number, CustomerOrderTotal>();
    await eachPage(
      (options) => SalesOrder.findAll(options),
      {
        attributes: ['id', 'customerId', 'totalAmount', 'returnedAmount', 'receivedAmount'],
        where,
        transaction,
      },
      (orders) => {
        for (const order of orders) {
          const total = totals.get(order.customerId) ?? {
            salesTotal: ZERO,
            allocatedReceipts: ZERO,
          };
          total.salesTotal = total.salesTotal
            .plus(money(order.totalAmount))
            .minus(money(order.returnedAmount));
          total.allocatedReceipts = total.allocatedReceipts.plus(money(order.receivedAmount));
          totals.set(order.customerId, total);
        }
      },
    );
    return totals;
  }
  const rows = (await SalesOrder.findAll({
    attributes: [
      'customerId',
      [
        fn('SUM', literal('COALESCE(total_amount, 0) - COALESCE(returned_amount, 0)')),
        'salesTotal',
      ],
      [fn('SUM', col('received_amount')), 'allocatedReceipts'],
    ],
    where,
    group: ['customerId'],
    raw: true,
    transaction,
  })) as unknown as Array<{ customerId: number; salesTotal: string; allocatedReceipts: string }>;
  return new Map<number, CustomerOrderTotal>(
    rows.map((row) => [
      Number(row.customerId),
      {
        salesTotal: money(row.salesTotal),
        allocatedReceipts: money(row.allocatedReceipts),
      },
    ]),
  );
}

export type LedgerTotal = {
  movement: Decimal;
  payment: Decimal;
  refund: Decimal;
  prepayment: Decimal;
  unclassified: Decimal;
  invalidReference: Decimal;
};
const emptyLedger = (): LedgerTotal => ({
  movement: ZERO,
  payment: ZERO,
  refund: ZERO,
  prepayment: ZERO,
  unclassified: ZERO,
  invalidReference: ZERO,
});

const customerFundCashReferences = new Set(['customer_fund_cash', 'customer_fund_cash_reversal']);

async function readSqliteCustomerLedgerTotals(transaction: Transaction, customerId?: number) {
  const totals = new Map<number, LedgerTotal>();
  await eachPage(
    (options) => FinanceLog.findAll(options),
    {
      attributes: ['id', 'targetId', 'type', 'amount', 'refType'],
      where: { targetType: 'customer', ...(customerId ? { targetId: customerId } : {}) },
      transaction,
    },
    (logs) => {
      for (const log of logs) {
        const total = totals.get(log.targetId) ?? emptyLedger();
        const amount = money(log.amount);
        const reference = log.refType ?? '';
        if (log.type === 'receivable') total.movement = total.movement.plus(amount);
        if (!customerFundCashReferences.has(reference)) {
          if (log.type === 'receive') total.payment = total.payment.plus(amount);
          if (log.type === 'pay') total.refund = total.refund.plus(amount);
        }
        if (log.type === 'receive') {
          if (reference === 'customer_prepayment') total.prepayment = total.prepayment.plus(amount);
          if (reference === '') total.unclassified = total.unclassified.plus(amount);
        }
        totals.set(log.targetId, total);
      }
    },
  );
  return totals;
}
const isBoundMovement = (log: FinanceLog) =>
  (log.type === 'pay' && log.refType === 'purchase_order') ||
  (log.type === 'receive' && log.refType === 'purchase_refund');
const positiveId = (value: number | undefined) =>
  Number.isInteger(Number(value)) && Number(value) > 0;
const referenceKey = (orderId: number, supplierId: number) => `${orderId}:${supplierId}`;

// 只验证当前一页流水请求的关系，状态至多 500 个引用；不缓存全历史订单。
async function validReferences(logs: FinanceLog[], transaction: Transaction): Promise<Set<string>> {
  const candidates = logs.filter((log) => isBoundMovement(log) && positiveId(log.refId));
  const requested = new Set(
    candidates.map((log) => referenceKey(Number(log.refId), Number(log.targetId))),
  );
  const valid = new Set<string>();
  if (!requested.size) return valid;
  const orders = await PurchaseOrder.findAll({
    attributes: ['id', 'supplierId'],
    where: {
      id: { [Op.in]: [...new Set(candidates.map((log) => Number(log.refId)))] },
      status: [...FINANCIAL_PURCHASE_ORDER_STATUSES],
    },
    limit: RECONCILIATION_ROW_BATCH_SIZE,
    transaction,
  });
  for (const order of orders) {
    const key = referenceKey(Number(order.id), Number(order.supplierId));
    if (requested.has(key)) valid.add(key);
  }
  if (!orders.length || valid.size === requested.size) return valid;
  await eachPage(
    (options) => PurchaseItem.findAll(options),
    {
      attributes: ['id', 'orderId', 'supplierId'],
      where: {
        orderId: { [Op.in]: orders.map((order) => order.id) },
        supplierId: { [Op.in]: [...new Set(candidates.map((log) => log.targetId))] },
      },
      transaction,
    },
    (items) => {
      for (const item of items) {
        const key = referenceKey(Number(item.orderId), Number(item.supplierId));
        if (requested.has(key)) valid.add(key);
      }
    },
  );
  return valid;
}

export async function readLedgerTotals(
  transaction: Transaction,
  targetType: 'customer' | 'supplier',
  targetId?: number,
) {
  if (targetType === 'customer') {
    if (getBoundStandaloneSqliteSequelize())
      return readSqliteCustomerLedgerTotals(transaction, targetId);
    const sumWhen = (condition: string) =>
      fn('SUM', literal(`CASE WHEN ${condition} THEN amount ELSE 0 END`));
    const rows = (await FinanceLog.findAll({
      attributes: [
        'targetId',
        [sumWhen("type = 'receivable'"), 'movement'],
        [
          sumWhen(
            "type = 'receive' AND COALESCE(BINARY ref_type, '') NOT IN ('customer_fund_cash', 'customer_fund_cash_reversal')",
          ),
          'payment',
        ],
        [
          sumWhen(
            "type = 'pay' AND COALESCE(BINARY ref_type, '') NOT IN ('customer_fund_cash', 'customer_fund_cash_reversal')",
          ),
          'refund',
        ],
        [sumWhen("type = 'receive' AND BINARY ref_type = 'customer_prepayment'"), 'prepayment'],
        [
          sumWhen("type = 'receive' AND (ref_type IS NULL OR BINARY ref_type = '')"),
          'unclassified',
        ],
      ],
      where: { targetType, ...(targetId ? { targetId } : {}) },
      group: ['targetId'],
      raw: true,
      transaction,
    })) as unknown as Array<{ targetId: number } & Record<keyof LedgerTotal, string>>;
    return new Map<number, LedgerTotal>(
      rows.map((row) => [
        Number(row.targetId),
        {
          movement: money(row.movement),
          payment: money(row.payment),
          refund: money(row.refund),
          prepayment: money(row.prepayment),
          unclassified: money(row.unclassified),
          invalidReference: ZERO,
        },
      ]),
    );
  }
  const totals = new Map<number, LedgerTotal>();
  await eachPage(
    (options) => FinanceLog.findAll(options),
    {
      attributes: ['id', 'targetId', 'type', 'amount', 'refType', 'refId'],
      where: { targetType, ...(targetId ? { targetId } : {}) },
      transaction,
    },
    async (logs) => {
      const valid = await validReferences(logs, transaction);
      const paymentType = 'pay';
      for (const log of logs) {
        const id = Number(log.targetId);
        const total = totals.get(id) || emptyLedger();
        const amount = money(log.amount);
        if (log.type === 'payable') total.movement = total.movement.plus(amount);
        if (log.type === paymentType) {
          total.payment = total.payment.plus(amount);
          if (log.refType === `${targetType}_prepayment`)
            total.prepayment = total.prepayment.plus(amount);
          if (!log.refType) total.unclassified = total.unclassified.plus(amount);
        }
        if (log.type === 'receive') total.refund = total.refund.plus(amount);
        if (
          targetType === 'supplier' &&
          isBoundMovement(log) &&
          !valid.has(referenceKey(Number(log.refId), id))
        ) {
          total.invalidReference = total.invalidReference.plus(amount.abs());
        }
        totals.set(id, total);
      }
    },
  );
  return totals;
}

export type SupplierOrderTotal = {
  purchaseTotal: Decimal;
  allocatedPayments: Decimal;
  paidFromOrders: Decimal;
  orderPaymentAllocationDifference: Decimal;
};
type SupplierPart = { amount: Decimal; returned: Decimal; allocated: Decimal };
type OrderState = {
  order: PurchaseOrder;
  itemsTotal: Decimal;
  hasItems: boolean;
  parts: Map<number, SupplierPart>;
};
const emptyPart = (): SupplierPart => ({ amount: ZERO, returned: ZERO, allocated: ZERO });

export async function readSupplierOrderTotals(transaction: Transaction, supplierId?: number) {
  const totals = new Map<number, SupplierOrderTotal>();
  const where: Record<string | symbol, unknown> = {
    status: [...FINANCIAL_PURCHASE_ORDER_STATUSES],
  };
  if (supplierId)
    where[Op.or] = [
      { supplierId },
      literal(
        'EXISTS (SELECT 1 FROM purchase_items AS reconciliation_items WHERE reconciliation_items.order_id = `PurchaseOrder`.`id` AND reconciliation_items.supplier_id = $reconciliationSupplierId)',
      ),
    ];
  await eachPage(
    (options) => PurchaseOrder.findAll(options),
    {
      attributes: ['id', 'supplierId', 'totalAmount', 'paidAmount'],
      where: where as WhereOptions,
      ...(supplierId ? { bind: { reconciliationSupplierId: supplierId } } : {}),
      transaction,
    },
    async (orders) => {
      const states = new Map<number, OrderState>(
        orders.map((order) => [
          Number(order.id),
          {
            order,
            itemsTotal: ZERO,
            hasItems: false,
            parts: new Map([[Number(order.supplierId), emptyPart()]]),
          },
        ]),
      );
      const ids = orders.map((order) => order.id);
      await eachPage(
        (options) => PurchaseItem.findAll(options),
        {
          attributes: ['id', 'orderId', 'supplierId', 'amount', 'quantity', 'returnedQty', 'price'],
          where: { orderId: { [Op.in]: ids } },
          transaction,
        },
        (items) => {
          for (const item of items) {
            const state = states.get(Number(item.orderId));
            if (!state) continue;
            state.hasItems = true;
            state.itemsTotal = state.itemsTotal.plus(money(item.amount));
            const id = Number(item.supplierId ?? state.order.supplierId);
            const part = state.parts.get(id) || emptyPart();
            part.amount = part.amount.plus(money(item.amount));
            part.returned = part.returned.plus(calculateReturnedLineAmount(item, item.returnedQty));
            state.parts.set(id, part);
          }
        },
      );
      await eachPage(
        (options) => FinanceLog.findAll(options),
        {
          attributes: ['id', 'targetId', 'type', 'amount', 'refType', 'refId'],
          where: {
            targetType: 'supplier',
            refId: { [Op.in]: ids },
            [Op.or]: [
              { type: 'pay', refType: 'purchase_order' },
              { type: 'receive', refType: 'purchase_refund' },
            ],
          },
          transaction,
        },
        (logs) => {
          for (const log of logs) {
            if (!isBoundMovement(log)) continue;
            const part = states.get(Number(log.refId))?.parts.get(Number(log.targetId));
            if (part)
              part.allocated = part.allocated.plus(
                log.type === 'receive' ? money(log.amount).negated() : money(log.amount),
              );
          }
        },
      );
      for (const state of states.values()) {
        const { order, parts } = state;
        const legalAllocated = [...parts.values()].reduce(
          (sum, part) => sum.plus(part.allocated),
          ZERO,
        );
        const difference = money(order.paidAmount).minus(legalAllocated);
        for (const [id, part] of parts) {
          // 单供应商头部金额、主供应商附加费、逐行累计退货舍入均保持历史规则。
          let base = round(part.amount);
          if (id === Number(order.supplierId)) {
            base = state.hasItems
              ? base.plus(
                  ReconciliationDecimal.max(
                    0,
                    round(money(order.totalAmount).minus(round(state.itemsTotal))),
                  ),
                )
              : round(money(order.totalAmount));
          }
          const allocationDifference = id === Number(order.supplierId) ? difference : ZERO;
          const paid =
            parts.size === 1 ? money(order.paidAmount) : part.allocated.plus(allocationDifference);
          const current = totals.get(id) || {
            purchaseTotal: ZERO,
            allocatedPayments: ZERO,
            paidFromOrders: ZERO,
            orderPaymentAllocationDifference: ZERO,
          };
          current.purchaseTotal = current.purchaseTotal.plus(
            round(base.minus(round(part.returned))),
          );
          current.allocatedPayments = current.allocatedPayments.plus(part.allocated);
          current.paidFromOrders = current.paidFromOrders.plus(paid);
          current.orderPaymentAllocationDifference =
            current.orderPaymentAllocationDifference.plus(allocationDifference);
          totals.set(id, current);
        }
      }
    },
    RECONCILIATION_ORDER_BATCH_SIZE,
  );
  return totals;
}
