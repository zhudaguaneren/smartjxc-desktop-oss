import { Transaction } from 'sequelize';
import sequelize from '../../config/database';
import { ApiError, conflict } from '../../utils/errors';
import { hasRetiredAdvanceDeliveryTableRows } from '../retiredAdvanceDeliveryTableProbe';
import { assertRetiredSqliteTables } from '../retiredSqliteTables';

const salesPurchaseLinkTables = ['sales_purchase_links', 'sales_purchase_requests'] as const;
const historicalReferenceMessage = '采购单含已退役的业务关联，无法确认入库';
const invalidSchemaMessage = '本机采销关联的退役迁移状态不完整，已拒绝操作';
const invalidSchemaCode = 'LOCAL_RETIRED_D10_SCHEMA_INVALID';
async function assertSalesPurchaseLinkSchemaRetired(transaction: Transaction): Promise<void> {
  await assertRetiredSqliteTables(sequelize, transaction, salesPurchaseLinkTables, invalidSchemaMessage, invalidSchemaCode);
}

export async function assertNoRetiredPurchaseReferences(
  transaction: Transaction,
  purchaseOrderId: number,
  purchaseItemIds: readonly number[],
  refusalMessage = historicalReferenceMessage,
): Promise<void> {
  if (
    !Number.isSafeInteger(purchaseOrderId) ||
    purchaseOrderId <= 0 ||
    purchaseItemIds.some((id) => !Number.isSafeInteger(id) || id <= 0)
  ) {
    throw new Error('采购单历史关联探测标识无效');
  }
  await assertSalesPurchaseLinkSchemaRetired(transaction);
  if (await hasRetiredAdvanceDeliveryTableRows(transaction)) throw conflict(refusalMessage);
}

export async function assertNoRetiredSalesReferences(
  transaction: Transaction,
  salesOrderId: number,
  salesItemIds: readonly number[],
): Promise<void> {
  if (
    !Number.isSafeInteger(salesOrderId) ||
    salesOrderId <= 0 ||
    salesItemIds.some((id) => !Number.isSafeInteger(id) || id <= 0)
  ) {
    throw new Error('销售单历史关联探测标识无效');
  }
  await assertSalesPurchaseLinkSchemaRetired(transaction);
}

export async function hasRetiredSalesPurchaseLinkTableRows(transaction: Transaction): Promise<boolean> {
  await assertSalesPurchaseLinkSchemaRetired(transaction);
  return false;
}

export async function hasRetiredSalesPurchaseLink(
  transaction: Transaction,
  salesOrderId: number,
): Promise<boolean> {
  if (!Number.isSafeInteger(salesOrderId) || salesOrderId <= 0) {
    throw new Error('销售单历史关联探测标识无效');
  }
  await assertSalesPurchaseLinkSchemaRetired(transaction);
  return false;
}

const retiredSalesPurchaseLinkModels = new Set(['SalesPurchaseLink', 'SalesPurchaseRequest']);

/** 空旧表与完整退役均不参与重置；任何真实旧行必须在首次DML前拒绝。 */
export async function guardSalesPurchaseLinkResetModelNames(
  modelNames: string[],
  transaction: Transaction,
): Promise<string[]> {
  if (await hasRetiredSalesPurchaseLinkTableRows(transaction)) {
    throw conflict(
      '本机数据包含已退役的采销关联或转采购请求，已拒绝重置',
      'LOCAL_RETIRED_D10_DATA_PRESENT',
    );
  }
  return modelNames.filter((name) => !retiredSalesPurchaseLinkModels.has(name));
}

export function isSalesPurchaseLinkResetRefusal(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.statusCode === 409 &&
    (error.code === 'LOCAL_RETIRED_D10_DATA_PRESENT' ||
      error.code === 'LOCAL_RETIRED_D10_SCHEMA_INVALID')
  );
}

export type RetiredSalesPurchaseLinkRow = {
  id: number;
  salesOrderId: number;
  salesItemId: number | null;
  purchaseOrderId: number;
  purchaseItemId: number | null;
  productId: number;
  quantity: number;
  status: string;
};
export type RetiredSalesPurchaseLinkFilter =
  | { kind: 'cost'; salesOrderIds: readonly number[]; productIds: readonly number[] }
  | { kind: 'ids'; ids: readonly number[] }
  | {
      kind: 'sales-groups' | 'purchase-groups';
      groups: readonly { orderId: number; productId: number }[];
    };

/** 读取历史成本前校验旧关联表确已移除。 */
export async function readRetiredSalesPurchaseLinks(
  filter: RetiredSalesPurchaseLinkFilter,
  transaction?: Transaction,
): Promise<RetiredSalesPurchaseLinkRow[]> {
  const validateIds = (values: readonly number[]) => {
    if (values.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
      throw new Error('历史采销成本探测标识无效');
    }
  };
  if (filter.kind === 'cost') {
    validateIds(filter.salesOrderIds);
    validateIds(filter.productIds);
    if (!filter.salesOrderIds.length || !filter.productIds.length) return [];
  } else if (filter.kind === 'ids') {
    validateIds(filter.ids);
    if (!filter.ids.length) return [];
  } else if (filter.kind === 'sales-groups' || filter.kind === 'purchase-groups') {
    for (const group of filter.groups) validateIds([group.orderId, group.productId]);
    if (!filter.groups.length) return [];
  } else {
    throw new Error('历史采销成本探测范围无效');
  }
  if (transaction) await assertSalesPurchaseLinkSchemaRetired(transaction);
  else {
    await sequelize.transaction(
      { type: Transaction.TYPES.DEFERRED, readOnly: true, logging: false },
      assertSalesPurchaseLinkSchemaRetired,
    );
  }
  return [];
}
