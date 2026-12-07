import type { FindOptions, Transaction } from 'sequelize';

import {
  Customer,
  Product,
  PurchaseItem,
  PurchaseOrder,
  SalesItem,
  SalesOrder,
  Supplier,
} from '../models';

export const TRANSACTION_LOCK_RESOURCE_ORDER = [
  'PurchaseOrder',
  'SalesOrder',
  'PurchaseItem',
  'SalesItem',
  'Product',
  'Customer',
  'Supplier',
] as const;

export type TransactionLockPlan = {
  purchaseOrderIds?: readonly unknown[];
  salesOrderIds?: readonly unknown[];
  purchaseItemIds?: readonly unknown[];
  salesItemIds?: readonly unknown[];
  productIds?: readonly unknown[];
  customerIds?: readonly unknown[];
  supplierIds?: readonly unknown[];
};

export type LockedTransactionResources = {
  purchaseOrders: PurchaseOrder[];
  salesOrders: SalesOrder[];
  purchaseItems: PurchaseItem[];
  salesItems: SalesItem[];
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
};

export const normalizeTransactionLockIds = (ids: readonly unknown[] | undefined): number[] =>
  Array.from(
    new Set(
      (ids ?? []).filter(
        (id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0,
      ),
    ),
  ).sort((left, right) => left - right);

const lockRowsInAscendingOrder = async <Row>(
  ids: readonly unknown[] | undefined,
  transaction: Transaction,
  findByPk: (id: number, options: FindOptions) => Promise<Row | null>,
): Promise<Row[]> => {
  const normalizedIds = normalizeTransactionLockIds(ids);
  if (normalizedIds.length === 0) {
    return [];
  }

  const rows: Row[] = [];
  for (const id of normalizedIds) {
    const row = await findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (row) {
      rows.push(row);
    }
  }
  return rows;
};

export const lockPurchaseOrdersInAscendingOrder = (
  ids: readonly unknown[] | undefined,
  transaction: Transaction,
): Promise<PurchaseOrder[]> =>
  lockRowsInAscendingOrder(ids, transaction, (id, options) => PurchaseOrder.findByPk(id, options));

export const lockSalesOrdersInAscendingOrder = (
  ids: readonly unknown[] | undefined,
  transaction: Transaction,
): Promise<SalesOrder[]> =>
  lockRowsInAscendingOrder(ids, transaction, (id, options) => SalesOrder.findByPk(id, options));

export const lockPurchaseItemsInAscendingOrder = (
  ids: readonly unknown[] | undefined,
  transaction: Transaction,
): Promise<PurchaseItem[]> =>
  lockRowsInAscendingOrder(ids, transaction, (id, options) => PurchaseItem.findByPk(id, options));

export const lockSalesItemsInAscendingOrder = (
  ids: readonly unknown[] | undefined,
  transaction: Transaction,
): Promise<SalesItem[]> =>
  lockRowsInAscendingOrder(ids, transaction, (id, options) => SalesItem.findByPk(id, options));

export const lockProductsInTransactionOrder = (
  ids: readonly unknown[] | undefined,
  transaction: Transaction,
): Promise<Product[]> =>
  lockRowsInAscendingOrder(ids, transaction, (id, options) => Product.findByPk(id, options));

export const lockCustomersInAscendingOrder = (
  ids: readonly unknown[] | undefined,
  transaction: Transaction,
): Promise<Customer[]> =>
  lockRowsInAscendingOrder(ids, transaction, (id, options) => Customer.findByPk(id, options));

export const lockSuppliersInAscendingOrder = (
  ids: readonly unknown[] | undefined,
  transaction: Transaction,
): Promise<Supplier[]> =>
  lockRowsInAscendingOrder(ids, transaction, (id, options) => Supplier.findByPk(id, options));

export const lockTransactionResources = async (
  plan: TransactionLockPlan,
  transaction: Transaction,
): Promise<LockedTransactionResources> => {
  const purchaseOrders = await lockPurchaseOrdersInAscendingOrder(
    plan.purchaseOrderIds,
    transaction,
  );
  const salesOrders = await lockSalesOrdersInAscendingOrder(plan.salesOrderIds, transaction);
  const purchaseItems = await lockPurchaseItemsInAscendingOrder(plan.purchaseItemIds, transaction);
  const salesItems = await lockSalesItemsInAscendingOrder(plan.salesItemIds, transaction);
  const products = await lockProductsInTransactionOrder(plan.productIds, transaction);
  const customers = await lockCustomersInAscendingOrder(plan.customerIds, transaction);
  const suppliers = await lockSuppliersInAscendingOrder(plan.supplierIds, transaction);

  return {
    purchaseOrders,
    salesOrders,
    purchaseItems,
    salesItems,
    products,
    customers,
    suppliers,
  };
};
