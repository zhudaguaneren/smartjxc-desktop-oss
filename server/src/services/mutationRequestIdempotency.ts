import type { Transaction } from 'sequelize';
import sequelize from '../config/database';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import FinancePaymentRequest from '../models/FinancePaymentRequest';
import { ApiError, badRequest, conflict } from '../utils/errors';
import {
  hashMutationRequest,
  isCreationMutationAction,
  isCreationMutationResult,
  isValidMutationResult,
  mutationResultAmount,
  PURCHASE_CREATION_MUTATION_ACTION,
  SALES_CREATION_MUTATION_ACTION,
  type CreationMutationAction,
  type MutationRequestAction,
  type MutationRequestResult,
} from './mutationRequestRules';

type MutationIdentity = {
  action: MutationRequestAction;
  targetId: number;
  operatorId?: number;
  idempotencyKey?: unknown;
  payload: unknown;
};
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const creationDocument = (action: CreationMutationAction) =>
  action === PURCHASE_CREATION_MUTATION_ACTION ? '采购' : '销售';

const prepareMutationRequest = (input: MutationIdentity) => {
  // 未传键的历史内部调用保持兼容；官方 HTTP 客户端均持久化并发送请求键。
  if (input.idempotencyKey === undefined) return undefined;
  if (
    !Number.isSafeInteger(input.targetId) ||
    input.targetId <= 0 ||
    typeof input.idempotencyKey !== 'string' ||
    !/^[\x21-\x7e]{1,128}$/.test(input.idempotencyKey) ||
    !Number.isSafeInteger(input.operatorId) ||
    Number(input.operatorId) <= 0
  ) {
    if (isCreationMutationAction(input.action)) {
      throw badRequest(`${creationDocument(input.action)}创建幂等键或操作用户无效`);
    }
    throw fail(400, '退货退款幂等键或操作用户无效');
  }
  return {
    requestHash: hashMutationRequest(input.action, input.targetId, input.payload),
    scope: {
      createdBy: input.operatorId,
      action: input.action,
      idempotencyKey: input.idempotencyKey,
    },
  };
};

const resolveMutationRequest = <Result extends MutationRequestResult>(
  input: MutationIdentity,
  requestHash: string,
  request: FinancePaymentRequest | null,
): { request?: FinancePaymentRequest; replay?: Result } => {
  if (!request || request.requestHash !== requestHash) {
    if (isCreationMutationAction(input.action)) {
      throw conflict(`该幂等键已用于不同的${creationDocument(input.action)}创建请求`);
    }
    throw fail(409, '该幂等键已用于不同的退货退款请求');
  }
  const result = request.resultJson;
  if (result !== null && result !== undefined) {
    if (
      !isValidMutationResult(input.action, result, request.amount) ||
      (isCreationMutationAction(input.action) && request.targetId !== result.orderId)
    ) {
      if (isCreationMutationAction(input.action)) {
        throw conflict(`${creationDocument(input.action)}创建历史回执不可用，请核对单据`);
      }
      throw fail(409, '退货退款历史回执不可用，请核对流水');
    }
    return { replay: result as Result };
  }
  return { request };
};

/** 仅读取已完成回执；不插入、不加锁、不访问业务行，未知结果仍交原 claim 串行化。 */
export const readCompletedMutationRequest = async <Result extends MutationRequestResult>(
  input: MutationIdentity,
  transaction: Transaction,
): Promise<{ replay?: Result }> => {
  const prepared = prepareMutationRequest(input);
  if (prepared === undefined) return {};
  const { requestHash, scope } = prepared;
  const request = await FinancePaymentRequest.findOne({
    where: scope,
    transaction,
  });
  if (!request) return {};
  // 同 scope 异意图仍先报原冲突；匹配但未完成的回执只返回未命中。
  const { replay } = resolveMutationRequest<Result>(input, requestHash, request);
  return replay === undefined ? {} : { replay };
};

export const claimMutationRequest = async <Result extends MutationRequestResult>(
  input: MutationIdentity,
  transaction: Transaction,
): Promise<{ request?: FinancePaymentRequest; replay?: Result }> => {
  const prepared = prepareMutationRequest(input);
  if (prepared === undefined) return {};
  const { requestHash, scope } = prepared;
  const sqlite = getBoundStandaloneSqliteSequelize() === sequelize;
  const zero = sqlite ? "'0.00'" : '0';
  const now = sqlite ? "strftime('%Y-%m-%d %H:%M:%f +00:00', 'now')" : 'NOW()';
  const insertConflict = sqlite
    ? 'ON CONFLICT (created_by, action, idempotency_key) DO NOTHING'
    : 'ON DUPLICATE KEY UPDATE id = id';
  // 请求锁先于业务行锁，唯一索引串行化同一意图，回执和业务变更一起提交。
  await sequelize.query(
    `INSERT INTO finance_payment_requests
    (created_by, target_id, amount, action, idempotency_key, request_hash, result_json, created_at, updated_at)
    VALUES (:createdBy, :targetId, ${zero}, :action, :idempotencyKey, :requestHash, NULL, ${now}, ${now})
    ${insertConflict}`,
    {
      replacements: {
        createdBy: input.operatorId,
        targetId: input.targetId,
        action: input.action,
        idempotencyKey: input.idempotencyKey,
        requestHash,
      },
      transaction,
    },
  );
  const request = await FinancePaymentRequest.findOne({
    where: scope,
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  return resolveMutationRequest<Result>(input, requestHash, request);
};

export const completeMutationRequest = async (
  request: FinancePaymentRequest | undefined,
  result: MutationRequestResult,
  transaction: Transaction,
): Promise<void> => {
  if (!request) return;
  const action = request.action as MutationRequestAction;
  const amount = mutationResultAmount(action, result);
  if (!isValidMutationResult(action, result, amount)) {
    if (isCreationMutationAction(action)) {
      throw conflict(`${creationDocument(action)}创建回执格式无效`);
    }
    throw fail(409, '退货退款回执格式无效');
  }
  if (isCreationMutationAction(action)) request.targetId = result.orderId;
  request.amount = amount;
  request.resultJson = result;
  await request.save({ transaction });
};

type CreationOrder = { id: number; orderNo: string; createdBy?: number | null };

/** 仅在调用方已锁定草稿的删除事务中标记同一张单据的回执。 */
async function markCreationRequestDeleted(
  action: CreationMutationAction,
  order: CreationOrder,
  transaction: Transaction,
): Promise<void> {
  if (order.createdBy == null) return;
  const requests = await FinancePaymentRequest.findAll({
    where: { createdBy: order.createdBy, action, targetId: order.id },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  let matched: FinancePaymentRequest | undefined;
  for (const request of requests) {
    const result = request.resultJson;
    if (!isCreationMutationResult(result, request.amount) || result.orderId !== order.id) {
      throw conflict(`${creationDocument(action)}创建历史回执不可用，请核对单据`);
    }
    // 恢复后同一 ID 可以对应新的单号，不能改动旧单的墓碑。
    if (result.orderNo !== order.orderNo) continue;
    if (matched || result.deleted) {
      throw conflict(`${creationDocument(action)}创建历史回执与当前单据冲突`);
    }
    matched = request;
  }
  if (!matched) return;

  matched.resultJson = { orderId: order.id, orderNo: order.orderNo, deleted: true };
  await matched.save({ transaction });
}

export function markPurchaseCreationRequestDeleted(order: CreationOrder, transaction: Transaction) {
  return markCreationRequestDeleted(PURCHASE_CREATION_MUTATION_ACTION, order, transaction);
}

export async function markSalesCreationRequestDeleted(
  order: CreationOrder,
  transaction: Transaction,
): Promise<void> {
  try {
    await markCreationRequestDeleted(SALES_CREATION_MUTATION_ACTION, order, transaction);
  } catch (error) {
    if (error instanceof ApiError && error.statusCode < 500) throw error;
    throw new ApiError(
      500,
      '销售草稿删除回执写入失败',
      'SALES_CREATE_DELETE_RECEIPT_FAILED',
      true,
      false,
    );
  }
}
