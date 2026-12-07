import Decimal from 'decimal.js';
import { Op, Transaction, type WhereOptions } from 'sequelize';

import {
  Customer,
  FinanceLog,
  PurchaseItem,
  PurchaseOrder,
  SalesOrder,
  Supplier,
  sequelize,
} from '../models';
import {
  FINANCIAL_PURCHASE_ORDER_STATUSES,
  FINANCIAL_SALES_ORDER_STATUSES,
  getPurchaseOrderSupplierEffectiveAmount,
} from '../utils/financeRecognition';
import { reconcileLegacySettlement } from './legacySettlementReconciliationService';

type MoneyValue = number | string | null | undefined;

type EntityLike = {
  id: number;
  code?: string | null;
  name: string;
  balance?: MoneyValue;
  shortName?: string | null;
  contact?: string | null;
  phone?: string | null;
  paymentTerms?: number | null;
};

type OrderLike = {
  id: number;
  orderNo: string;
  totalAmount?: MoneyValue;
  returnedAmount?: MoneyValue;
  receivedAmount?: MoneyValue;
  paidAmount?: MoneyValue;
  customerId?: number;
  supplierId?: number;
  dueDate?: string | null;
  createdAt?: Date | string | null;
  status?: string;
  items?: Array<{
    supplierId?: number | null;
    amount?: MoneyValue;
    returnedQty?: number | null;
    price?: MoneyValue;
  }>;
};

type LogLike = {
  id: number;
  type: string;
  amount: MoneyValue;
  targetId: number;
  refType?: string | null;
  refId?: number | null;
};

export type FinanceAccountOrderBalance = {
  id: number;
  orderNo: string;
  effectiveAmount: number;
  boundCash: number;
  explicitRefunds: number;
  legacyAllocated: number;
  projectedSettledAmount: number;
  dueDate?: string | null;
  createdAt?: Date | string | null;
  status?: string;
};

export type FinanceAccountBalance = {
  id: number;
  code: string;
  name: string;
  shortName?: string;
  contact?: string;
  phone?: string;
  paymentTerms?: number;
  orderEffectiveAmount: number;
  boundCash: number;
  explicitRefunds: number;
  legacyAllocated: number;
  prepayment: number;
  netBalance: number;
  recordedBalance: number;
  fieldDifference: number;
  frozen: boolean;
  anomalies: string[];
  orders: FinanceAccountOrderBalance[];
};

export type FinanceAccountBalanceReport = {
  list: FinanceAccountBalance[];
  summary: {
    subjectCount: number;
    positiveBalance: number;
    prepaymentBalance: number;
    frozenCount: number;
    fieldDifferenceCount: number;
  };
};

const ZERO = new Decimal(0);
const money = (value: MoneyValue): Decimal => {
  try {
    const parsed = new Decimal(value ?? 0);
    return parsed.isFinite() ? parsed : ZERO;
  } catch {
    return ZERO;
  }
};
const asNumber = (value: Decimal): number =>
  value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
const sum = (values: MoneyValue[]): Decimal =>
  values.reduce<Decimal>((total, value) => total.plus(money(value)), ZERO);

const summarize = (list: FinanceAccountBalance[]): FinanceAccountBalanceReport => ({
  list,
  summary: {
    subjectCount: list.length,
    positiveBalance: asNumber(sum(list.map((item) => Math.max(item.netBalance, 0)))),
    prepaymentBalance: asNumber(sum(list.map((item) => Math.max(-item.netBalance, 0)))),
    frozenCount: list.filter((item) => item.frozen).length,
    fieldDifferenceCount: list.filter((item) => Math.abs(item.fieldDifference) > 0.01).length,
  },
});

const groupLogs = (logs: LogLike[]): Map<number, LogLike[]> => {
  const grouped = new Map<number, LogLike[]>();
  for (const log of logs) {
    grouped.set(Number(log.targetId), [...(grouped.get(Number(log.targetId)) ?? []), log]);
  }
  return grouped;
};

const sharedEntityFields = (entity: EntityLike) => ({
  id: Number(entity.id),
  code: entity.code ?? '',
  name: entity.name,
  ...(entity.shortName !== undefined && { shortName: entity.shortName ?? '' }),
  ...(entity.contact !== undefined && { contact: entity.contact ?? '' }),
  ...(entity.phone !== undefined && { phone: entity.phone ?? '' }),
  ...(entity.paymentTerms !== undefined &&
    entity.paymentTerms !== null && {
      paymentTerms: Number(entity.paymentTerms),
    }),
});

export const buildCustomerAccountBalance = (input: {
  customer: EntityLike;
  orders: OrderLike[];
  logs: LogLike[];
}): FinanceAccountBalance => {
  const reconciliation = reconcileLegacySettlement({
    kind: 'customer',
    orders: input.orders.map((order) => ({
      id: order.id,
      orderNo: order.orderNo,
      projectedAmount: order.receivedAmount,
      createdAt: order.createdAt,
      status: order.status,
    })),
    logs: input.logs,
  });
  const byOrderId = new Map(reconciliation.orders.map((order) => [order.orderId, order]));
  const prepayment = sum(
    input.logs
      .filter((log) => log.type === 'receive' && log.refType === 'customer_prepayment')
      .map((log) => log.amount),
  );
  const orders = input.orders.map<FinanceAccountOrderBalance>((order) => {
    const settlement = byOrderId.get(order.id);
    const boundCash = sum(
      input.logs
        .filter(
          (log) =>
            log.type === 'receive' &&
            log.refType === 'sales_order' &&
            Number(log.refId) === order.id,
        )
        .map((log) => log.amount),
    );
    const explicitRefunds = sum(
      input.logs
        .filter(
          (log) =>
            log.type === 'pay' && log.refType === 'sales_refund' && Number(log.refId) === order.id,
        )
        .map((log) => log.amount),
    );
    return {
      id: order.id,
      orderNo: order.orderNo,
      effectiveAmount:
        order.status === 'in_progress'
          ? 0
          : asNumber(money(order.totalAmount).minus(money(order.returnedAmount))),
      boundCash: asNumber(boundCash),
      explicitRefunds: asNumber(explicitRefunds),
      legacyAllocated: settlement?.legacyAllocated ?? 0,
      projectedSettledAmount:
        settlement?.settledAmount ?? asNumber(boundCash.minus(explicitRefunds)),
      dueDate: order.dueDate,
      createdAt: order.createdAt,
      status: order.status,
    };
  });
  const effective = sum(orders.map((order) => order.effectiveAmount));
  const boundCash = sum(orders.map((order) => order.boundCash));
  const refunds = sum(orders.map((order) => order.explicitRefunds));
  const legacy = sum(orders.map((order) => order.legacyAllocated));
  const netBalance = effective.minus(boundCash).plus(refunds).minus(legacy).minus(prepayment);
  const recorded = money(input.customer.balance);

  return {
    ...sharedEntityFields(input.customer),
    orderEffectiveAmount: asNumber(effective),
    boundCash: asNumber(boundCash),
    explicitRefunds: asNumber(refunds),
    legacyAllocated: asNumber(legacy),
    prepayment: asNumber(
      prepayment.plus(
        sum(
          orders
            .filter((order) => order.status === 'in_progress')
            .map((order) => order.projectedSettledAmount),
        ),
      ),
    ),
    netBalance: asNumber(netBalance),
    recordedBalance: asNumber(recorded),
    fieldDifference: asNumber(netBalance.minus(recorded)),
    frozen: reconciliation.state === 'frozen',
    anomalies: reconciliation.anomalies,
    orders,
  };
};

const getSupplierIds = (order: OrderLike): number[] =>
  Array.from(
    new Set(
      [
        Number(order.supplierId),
        ...(order.items ?? []).map((item) => Number(item.supplierId ?? order.supplierId)),
      ].filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  );

export const buildSupplierAccountBalance = (input: {
  supplier: EntityLike;
  orders: OrderLike[];
  allSupplierLogs: LogLike[];
}): FinanceAccountBalance => {
  const supplierId = Number(input.supplier.id);
  const targetLogs = input.allSupplierLogs.filter((log) => Number(log.targetId) === supplierId);
  const projectionAnomalies: string[] = [];
  const projectedOrders = input.orders.map((order) => {
    const supplierIds = getSupplierIds(order);
    const allBoundNet = sum(
      input.allSupplierLogs
        .filter(
          (log) =>
            Number(log.refId) === order.id &&
            ((log.type === 'pay' && log.refType === 'purchase_order') ||
              (log.type === 'receive' && log.refType === 'purchase_refund')),
        )
        .map((log) => (log.type === 'pay' ? log.amount : asNumber(money(log.amount).negated()))),
    );
    const targetBoundNet = sum(
      targetLogs
        .filter(
          (log) =>
            Number(log.refId) === order.id &&
            ((log.type === 'pay' && log.refType === 'purchase_order') ||
              (log.type === 'receive' && log.refType === 'purchase_refund')),
        )
        .map((log) => (log.type === 'pay' ? log.amount : asNumber(money(log.amount).negated()))),
    );
    if (supplierIds.length > 1 && money(order.paidAmount).minus(allBoundNet).abs().gt('0.01')) {
      projectionAnomalies.push(`${order.orderNo} 多供应商历史付款无法确定归属`);
    }
    return {
      order,
      projectedAmount: supplierIds.length === 1 ? order.paidAmount : asNumber(targetBoundNet),
    };
  });
  const reconciliation = reconcileLegacySettlement({
    kind: 'supplier',
    orders: projectedOrders.map(({ order, projectedAmount }) => ({
      id: order.id,
      orderNo: order.orderNo,
      projectedAmount,
      createdAt: order.createdAt,
    })),
    logs: targetLogs,
  });
  const frozen = reconciliation.state === 'frozen' || projectionAnomalies.length > 0;
  const byOrderId = new Map(reconciliation.orders.map((order) => [order.orderId, order]));
  const prepayment = sum(
    targetLogs
      .filter((log) => log.type === 'pay' && log.refType === 'supplier_prepayment')
      .map((log) => log.amount),
  );
  const orders = input.orders.map<FinanceAccountOrderBalance>((order) => {
    const settlement = byOrderId.get(order.id);
    const boundCash = sum(
      targetLogs
        .filter(
          (log) =>
            log.type === 'pay' &&
            log.refType === 'purchase_order' &&
            Number(log.refId) === order.id,
        )
        .map((log) => log.amount),
    );
    const explicitRefunds = sum(
      targetLogs
        .filter(
          (log) =>
            log.type === 'receive' &&
            log.refType === 'purchase_refund' &&
            Number(log.refId) === order.id,
        )
        .map((log) => log.amount),
    );
    return {
      id: order.id,
      orderNo: order.orderNo,
      effectiveAmount: getPurchaseOrderSupplierEffectiveAmount(order, supplierId),
      boundCash: asNumber(boundCash),
      explicitRefunds: asNumber(explicitRefunds),
      legacyAllocated: frozen ? 0 : (settlement?.legacyAllocated ?? 0),
      projectedSettledAmount:
        settlement?.settledAmount ?? asNumber(boundCash.minus(explicitRefunds)),
      dueDate: order.dueDate,
      createdAt: order.createdAt,
    };
  });
  const effective = sum(orders.map((order) => order.effectiveAmount));
  const boundCash = sum(orders.map((order) => order.boundCash));
  const refunds = sum(orders.map((order) => order.explicitRefunds));
  const legacy = sum(orders.map((order) => order.legacyAllocated));
  const netBalance = effective.minus(boundCash).plus(refunds).minus(legacy).minus(prepayment);
  const recorded = money(input.supplier.balance);

  return {
    ...sharedEntityFields(input.supplier),
    orderEffectiveAmount: asNumber(effective),
    boundCash: asNumber(boundCash),
    explicitRefunds: asNumber(refunds),
    legacyAllocated: asNumber(legacy),
    prepayment: asNumber(prepayment),
    netBalance: asNumber(netBalance),
    recordedBalance: asNumber(recorded),
    fieldDifference: asNumber(netBalance.minus(recorded)),
    frozen,
    anomalies: [...reconciliation.anomalies, ...projectionAnomalies],
    orders,
  };
};

type ReportOptions = { targetId?: number; transaction?: Transaction };

export class FinanceAccountBalanceService {
  private async inSnapshot<T>(
    transaction: Transaction | undefined,
    read: (tx: Transaction) => Promise<T>,
  ): Promise<T> {
    if (transaction) return read(transaction);
    return sequelize.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
      read,
    );
  }

  async getCustomerBalances(options: ReportOptions = {}): Promise<FinanceAccountBalanceReport> {
    return this.inSnapshot(options.transaction, async (transaction) => {
      const customers = await Customer.findAll({
        attributes: ['id', 'code', 'name', 'shortName', 'contact', 'phone', 'balance'],
        where: options.targetId ? { id: options.targetId } : undefined,
        transaction,
      });
      const customerIds = customers.map((customer) => Number(customer.id));
      if (!customerIds.length) return summarize([]);
      const orders = await SalesOrder.findAll({
        attributes: [
          'id',
          'orderNo',
          'customerId',
          'totalAmount',
          'returnedAmount',
          'receivedAmount',
          'dueDate',
          'createdAt',
          'status',
        ],
        where: {
          customerId: { [Op.in]: customerIds },
          status: { [Op.in]: [...FINANCIAL_SALES_ORDER_STATUSES, 'in_progress'] },
        },
        transaction,
      });
      const logs = await FinanceLog.findAll({
        attributes: ['id', 'targetId', 'type', 'amount', 'refType', 'refId'],
        where: { targetType: 'customer', targetId: { [Op.in]: customerIds } },
        transaction,
      });
      const logsByTarget = groupLogs(logs);
      return summarize(
        customers
          .map((customer) =>
            buildCustomerAccountBalance({
              customer,
              orders: orders.filter((order) => Number(order.customerId) === Number(customer.id)),
              logs: logsByTarget.get(Number(customer.id)) ?? [],
            }),
          )
          .filter(
            (item) =>
              item.orderEffectiveAmount !== 0 ||
              item.prepayment !== 0 ||
              item.recordedBalance !== 0 ||
              item.frozen,
          ),
      );
    });
  }

  async getSupplierBalances(options: ReportOptions = {}): Promise<FinanceAccountBalanceReport> {
    return this.inSnapshot(options.transaction, async (transaction) => {
      const suppliers = await Supplier.findAll({
        attributes: ['id', 'code', 'name', 'contact', 'phone', 'balance', 'paymentTerms'],
        where: options.targetId ? { id: options.targetId } : undefined,
        transaction,
      });
      const supplierIds = suppliers.map((supplier) => Number(supplier.id));
      if (!supplierIds.length) return summarize([]);
      const matchingItems = await PurchaseItem.findAll({
        attributes: ['orderId'],
        where: { supplierId: { [Op.in]: supplierIds } },
        transaction,
      });
      const purchaseWhere: WhereOptions = {
        status: { [Op.in]: [...FINANCIAL_PURCHASE_ORDER_STATUSES] },
        [Op.or]: [
          { supplierId: { [Op.in]: supplierIds } },
          { id: { [Op.in]: matchingItems.map((item) => Number(item.orderId)) } },
        ],
      };
      const orders = await PurchaseOrder.findAll({
        attributes: [
          'id',
          'orderNo',
          'supplierId',
          'totalAmount',
          'returnedAmount',
          'paidAmount',
          'dueDate',
          'createdAt',
          'status',
        ],
        where: purchaseWhere,
        include: [
          {
            model: PurchaseItem,
            as: 'items',
            attributes: ['supplierId', 'amount', 'quantity', 'returnedQty', 'price'],
            required: false,
          },
        ],
        transaction,
      });
      const logs = await FinanceLog.findAll({
        attributes: ['id', 'targetId', 'type', 'amount', 'refType', 'refId'],
        where: {
          targetType: 'supplier',
          [Op.or]: [
            { targetId: { [Op.in]: supplierIds } },
            {
              refType: { [Op.in]: ['purchase_order', 'purchase_refund'] },
              refId: { [Op.in]: orders.map((order) => Number(order.id)) },
            },
          ],
        },
        transaction,
      });
      return summarize(
        suppliers
          .map((supplier) =>
            buildSupplierAccountBalance({
              supplier,
              orders: orders.filter((order) =>
                getSupplierIds(order as unknown as OrderLike).includes(Number(supplier.id)),
              ) as unknown as OrderLike[],
              allSupplierLogs: logs,
            }),
          )
          .filter(
            (item) =>
              item.orderEffectiveAmount !== 0 ||
              item.prepayment !== 0 ||
              item.recordedBalance !== 0 ||
              item.frozen,
          ),
      );
    });
  }
}

export const financeAccountBalanceService = new FinanceAccountBalanceService();
