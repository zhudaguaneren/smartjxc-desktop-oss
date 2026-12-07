import { assertCanonicalOrderHeaderState } from '../../utils/orderHeaderState';
import { assertNoRetiredPurchaseReferences } from './retiredPurchaseReferenceProbe';
import { PurchaseItem, PurchaseOrder, sequelize } from '../../models';
import { rollbackTransactionSafely } from '../transactionService';
import { badRequest } from '../../utils/errors';
import {
  lockTransactionResources,
  normalizeTransactionLockIds,
} from '../../utils/transactionLockOrder';

type DbTransaction = Awaited<ReturnType<typeof sequelize.transaction>>;

type PurchaseStateMutationHttpError = Error & { status: 400 | 404 | 409 };

export type LockedPurchaseStateMutation = {
  transaction: DbTransaction;
  order: PurchaseOrder;
  purchaseItems: PurchaseItem[];
};

type BeginLockedPurchaseStateMutationInput = {
  orderId: number;
  expectedOrderNo?: string;
  allowedStatuses: readonly string[];
  invalidStatusMessage: (order: PurchaseOrder) => string;
  invalidStatusCode?: 400 | 409;
  retiredReferenceRefusalMessage?: string;
  transaction?: DbTransaction;
};

export function readExpectedPurchaseOrderNo(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.trim() || Array.from(value).length > 50) {
    throw badRequest('采购单号格式无效');
  }
  return value;
}

const createPurchaseStateMutationHttpError = (
  status: PurchaseStateMutationHttpError['status'],
  message: string,
): PurchaseStateMutationHttpError => {
  const error = new Error(message) as PurchaseStateMutationHttpError;
  error.status = status;
  return error;
};

export const isPurchaseStateMutationHttpError = (
  error: unknown,
): error is PurchaseStateMutationHttpError =>
  error instanceof Error &&
  (error as Partial<PurchaseStateMutationHttpError>).status !== undefined &&
  [400, 404, 409].includes(Number((error as Partial<PurchaseStateMutationHttpError>).status));

const haveSameIds = (left: readonly unknown[], right: readonly unknown[]): boolean => {
  const normalizedLeft = normalizeTransactionLockIds(left);
  const normalizedRight = normalizeTransactionLockIds(right);
  return (
    normalizedLeft.length === normalizedRight.length &&
    normalizedLeft.every((id, index) => id === normalizedRight[index])
  );
};

export const beginLockedPurchaseStateMutation = async ({
  orderId,
  expectedOrderNo,
  allowedStatuses,
  invalidStatusMessage,
  invalidStatusCode = 409,
  retiredReferenceRefusalMessage = '采购单含已退役的业务关联，无法执行当前操作',
  transaction: existingTransaction,
}: BeginLockedPurchaseStateMutationInput): Promise<LockedPurchaseStateMutation> => {
  if (!Number.isSafeInteger(orderId) || orderId <= 0) {
    throw createPurchaseStateMutationHttpError(404, '采购单不存在');
  }

  const transaction = existingTransaction || (await sequelize.transaction());
  const ownsTransaction = !existingTransaction;

  try {
    const headerLocks = await lockTransactionResources(
      { purchaseOrderIds: [orderId] },
      transaction,
    );
    const order = headerLocks.purchaseOrders.find((candidate) => candidate.id === orderId);
    if (!order) {
      throw createPurchaseStateMutationHttpError(404, '采购单不存在');
    }
    // 同 ID 的采购单可能在完整恢复后换号，按当前已锁定行核对原身份。
    if (expectedOrderNo !== undefined && order.orderNo !== expectedOrderNo) {
      throw createPurchaseStateMutationHttpError(409, '采购单标识已变化，请刷新后重试');
    }
    assertCanonicalOrderHeaderState('purchase', order.status);
    if (!allowedStatuses.includes(order.status)) {
      throw createPurchaseStateMutationHttpError(invalidStatusCode, invalidStatusMessage(order));
    }

    const purchaseItemRows = await PurchaseItem.findAll({
      where: { orderId },
      attributes: ['id'],
      transaction,
      order: [['id', 'ASC']],
    });
    await assertNoRetiredPurchaseReferences(
      transaction,
      order.id,
      purchaseItemRows.map((item) => Number(item.id)),
      retiredReferenceRefusalMessage,
    );
    const detailLocks = await lockTransactionResources(
      { purchaseItemIds: purchaseItemRows.map((item) => item.id) },
      transaction,
    );
    const finalItems = await PurchaseItem.findAll({
      where: { orderId },
      attributes: ['id'],
      transaction,
      lock: transaction.LOCK.UPDATE,
      order: [['id', 'ASC']],
    });
    if (
      !haveSameIds(
        purchaseItemRows.map((item) => item.id),
        detailLocks.purchaseItems.map((item) => item.id),
      ) ||
      !haveSameIds(
        finalItems.map((item) => item.id),
        detailLocks.purchaseItems.map((item) => item.id),
      )
    ) {
      throw createPurchaseStateMutationHttpError(409, '采购单明细已变化，请刷新后重试');
    }

    return {
      transaction,
      order,
      purchaseItems: detailLocks.purchaseItems,
    };
  } catch (error) {
    if (ownsTransaction) {
      await rollbackTransactionSafely(transaction);
    }
    throw error;
  }
};
