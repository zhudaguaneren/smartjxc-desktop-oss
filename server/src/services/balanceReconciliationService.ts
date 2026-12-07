import type Decimal from 'decimal.js';
import { Transaction } from 'sequelize';
import { Customer, Supplier, sequelize } from '../models';
import {
  ReconciliationDecimal,
  readCustomerOrderTotals,
  readLedgerTotals,
  readSupplierOrderTotals,
} from './balanceReconciliationReader';

type MoneyValue = Decimal.Value | null | undefined;

type DifferenceFields = {
  orderToLedgerDifference: number;
  orderToLedgerDiscrepancy: number;
  hasOrderToLedgerDiscrepancy: boolean;
  ledgerToRecordedDifference: number;
  ledgerToRecordedDiscrepancy: number;
  hasLedgerToRecordedDiscrepancy: boolean;
  signedDifference: number;
  discrepancy: number;
  hasDiscrepancy: boolean;
};

export type CustomerReconciliationItem = DifferenceFields & {
  id: number;
  code: string;
  name: string;
  shortName: string;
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
};

export type SupplierReconciliationItem = DifferenceFields & {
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
};

export type CustomerReconciliationOptions = { customerId?: number };
export type SupplierReconciliationOptions = { supplierId?: number };

const ZERO = new ReconciliationDecimal(0);
const DISCREPANCY_THRESHOLD = new ReconciliationDecimal('0.01');

const toDecimal = (value: MoneyValue): Decimal => {
  if (value === null || value === undefined || value === '') {
    return ZERO;
  }

  try {
    const decimal = new ReconciliationDecimal(value);
    return decimal.isFinite() ? decimal : ZERO;
  } catch {
    return ZERO;
  }
};

const sumMoney = (values: MoneyValue[]): Decimal =>
  values.reduce<Decimal>((total, value) => total.plus(toDecimal(value)), ZERO);

const toMoneyNumber = (value: Decimal): number => Number(value.toDecimalPlaces(2).toFixed(2));

const buildDifferenceFields = (
  orderCalculated: Decimal,
  ledgerCalculated: Decimal,
  recorded: Decimal,
  additionalDiscrepancy: Decimal = ZERO,
): DifferenceFields => {
  const orderToLedgerDifference = orderCalculated.minus(ledgerCalculated);
  const orderToLedgerDiscrepancy = orderToLedgerDifference.abs();
  const ledgerToRecordedDifference = ledgerCalculated.minus(recorded);
  const ledgerToRecordedDiscrepancy = ledgerToRecordedDifference.abs();
  const discrepancy = ReconciliationDecimal.max(
    orderToLedgerDiscrepancy,
    ledgerToRecordedDiscrepancy,
    additionalDiscrepancy.abs(),
  );

  return {
    orderToLedgerDifference: toMoneyNumber(orderToLedgerDifference),
    orderToLedgerDiscrepancy: toMoneyNumber(orderToLedgerDiscrepancy),
    hasOrderToLedgerDiscrepancy: orderToLedgerDiscrepancy.gt(DISCREPANCY_THRESHOLD),
    ledgerToRecordedDifference: toMoneyNumber(ledgerToRecordedDifference),
    ledgerToRecordedDiscrepancy: toMoneyNumber(ledgerToRecordedDiscrepancy),
    hasLedgerToRecordedDiscrepancy: ledgerToRecordedDiscrepancy.gt(DISCREPANCY_THRESHOLD),
    signedDifference: toMoneyNumber(ledgerToRecordedDifference),
    discrepancy: toMoneyNumber(discrepancy),
    hasDiscrepancy: discrepancy.gt(DISCREPANCY_THRESHOLD),
  };
};

export class BalanceReconciliationService {
  async getCustomerReport(options: CustomerReconciliationOptions = {}): Promise<{
    list: CustomerReconciliationItem[];
    summary: { totalCustomers: number; discrepancyCount: number; totalDiscrepancy: number };
  }> {
    return sequelize.transaction(
      {
        isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ,
        readOnly: true,
      },
      async (transaction) => {
        const customerWhere = options.customerId ? { id: options.customerId } : undefined;
        const customers = await Customer.findAll({
          attributes: ['id', 'code', 'name', 'shortName', 'balance'],
          where: customerWhere,
          transaction,
        });
        const orderTotalsByCustomer = await readCustomerOrderTotals(
          transaction,
          options.customerId,
        );
        const ledgerTotals = await readLedgerTotals(transaction, 'customer', options.customerId);
        const list = customers
          .map<CustomerReconciliationItem>((customer) => {
            const orderTotals = orderTotalsByCustomer.get(Number(customer.id));
            const ledger = ledgerTotals.get(Number(customer.id));
            const salesTotal = orderTotals?.salesTotal || ZERO;
            const allocatedReceipts = orderTotals?.allocatedReceipts || ZERO;
            const unboundPrepayment = ledger?.prepayment || ZERO;
            const unclassifiedPayments = ledger?.unclassified || ZERO;
            const receiveFromLogs = ledger?.payment || ZERO;
            const refundFromLogs = ledger?.refund || ZERO;
            const receivableChange = ledger?.movement || ZERO;
            const orderCalculatedBalance = salesTotal
              .minus(allocatedReceipts)
              .minus(unboundPrepayment);
            const ledgerCalculatedBalance = receivableChange
              .minus(receiveFromLogs)
              .plus(refundFromLogs);
            const recordedBalance = toDecimal(customer.balance);

            return {
              id: customer.id,
              code: customer.code || '',
              name: customer.name,
              shortName: customer.shortName || '',
              salesTotal: toMoneyNumber(salesTotal),
              allocatedReceipts: toMoneyNumber(allocatedReceipts),
              receivedFromOrders: toMoneyNumber(allocatedReceipts),
              unboundPrepayment: toMoneyNumber(unboundPrepayment),
              unclassifiedPayments: toMoneyNumber(unclassifiedPayments),
              receiveFromLogs: toMoneyNumber(receiveFromLogs),
              refundFromLogs: toMoneyNumber(refundFromLogs),
              receivableChange: toMoneyNumber(receivableChange),
              orderCalculatedBalance: toMoneyNumber(orderCalculatedBalance),
              ledgerCalculatedBalance: toMoneyNumber(ledgerCalculatedBalance),
              calculatedBalance: toMoneyNumber(ledgerCalculatedBalance),
              recordedBalance: toMoneyNumber(recordedBalance),
              ...buildDifferenceFields(
                orderCalculatedBalance,
                ledgerCalculatedBalance,
                recordedBalance,
              ),
            };
          })
          .filter(
            (item) =>
              item.salesTotal !== 0 || item.recordedBalance !== 0 || item.calculatedBalance !== 0,
          );

        return {
          list,
          summary: {
            totalCustomers: list.length,
            discrepancyCount: list.filter((item) => item.hasDiscrepancy).length,
            totalDiscrepancy: toMoneyNumber(
              sumMoney(list.filter((item) => item.hasDiscrepancy).map((item) => item.discrepancy)),
            ),
          },
        };
      },
    );
  }

  async getSupplierReport(options: SupplierReconciliationOptions = {}): Promise<{
    list: SupplierReconciliationItem[];
    summary: { totalSuppliers: number; discrepancyCount: number; totalDiscrepancy: number };
  }> {
    return sequelize.transaction(
      {
        isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ,
        readOnly: true,
      },
      async (transaction) => {
        const supplierWhere = options.supplierId ? { id: options.supplierId } : undefined;
        const suppliers = await Supplier.findAll({
          attributes: ['id', 'code', 'name', 'balance'],
          where: supplierWhere,
          transaction,
        });

        const orderTotals = await readSupplierOrderTotals(transaction, options.supplierId);
        const ledgerTotals = await readLedgerTotals(transaction, 'supplier', options.supplierId);
        const list = suppliers
          .map<SupplierReconciliationItem>((supplier) => {
            const orderPaymentTotals = orderTotals.get(Number(supplier.id));
            const ledger = ledgerTotals.get(Number(supplier.id));
            const purchaseTotal = orderPaymentTotals?.purchaseTotal || ZERO;
            const allocatedPayments = orderPaymentTotals?.allocatedPayments || ZERO;
            const unboundPrepayment = ledger?.prepayment || ZERO;
            const unclassifiedPayments = ledger?.unclassified || ZERO;
            const paidFromOrders = orderPaymentTotals?.paidFromOrders || ZERO;
            const orderPaymentAllocationDifference =
              orderPaymentTotals?.orderPaymentAllocationDifference || ZERO;
            const invalidOrderPaymentReferenceAmount = ledger?.invalidReference || ZERO;
            const payFromLogs = ledger?.payment || ZERO;
            const refundFromLogs = ledger?.refund || ZERO;
            const payableChange = ledger?.movement || ZERO;
            const orderCalculatedBalance = purchaseTotal
              .minus(paidFromOrders)
              .minus(unboundPrepayment);
            const ledgerCalculatedBalance = payableChange.minus(payFromLogs).plus(refundFromLogs);
            const recordedBalance = toDecimal(supplier.balance);

            return {
              id: supplier.id,
              code: supplier.code || '',
              name: supplier.name,
              purchaseTotal: toMoneyNumber(purchaseTotal),
              allocatedPayments: toMoneyNumber(allocatedPayments),
              paidFromOrders: toMoneyNumber(paidFromOrders),
              orderPaymentAllocationDifference: toMoneyNumber(orderPaymentAllocationDifference),
              invalidOrderPaymentReferenceAmount: toMoneyNumber(invalidOrderPaymentReferenceAmount),
              unboundPrepayment: toMoneyNumber(unboundPrepayment),
              unclassifiedPayments: toMoneyNumber(unclassifiedPayments),
              payFromLogs: toMoneyNumber(payFromLogs),
              refundFromLogs: toMoneyNumber(refundFromLogs),
              payableChange: toMoneyNumber(payableChange),
              orderCalculatedBalance: toMoneyNumber(orderCalculatedBalance),
              ledgerCalculatedBalance: toMoneyNumber(ledgerCalculatedBalance),
              calculatedBalance: toMoneyNumber(ledgerCalculatedBalance),
              recordedBalance: toMoneyNumber(recordedBalance),
              ...buildDifferenceFields(
                orderCalculatedBalance,
                ledgerCalculatedBalance,
                recordedBalance,
                invalidOrderPaymentReferenceAmount,
              ),
            };
          })
          .filter(
            (item) =>
              item.purchaseTotal !== 0 ||
              item.recordedBalance !== 0 ||
              item.calculatedBalance !== 0 ||
              item.invalidOrderPaymentReferenceAmount !== 0,
          );

        return {
          list,
          summary: {
            totalSuppliers: list.length,
            discrepancyCount: list.filter((item) => item.hasDiscrepancy).length,
            totalDiscrepancy: toMoneyNumber(
              sumMoney(list.filter((item) => item.hasDiscrepancy).map((item) => item.discrepancy)),
            ),
          },
        };
      },
    );
  }
}

export const balanceReconciliationService = new BalanceReconciliationService();
