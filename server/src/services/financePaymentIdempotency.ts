import { createHash } from 'node:crypto';
import type { Transaction } from 'sequelize';
import type { PaymentAllocationResponse } from '../../../shared/contracts/finance-payments';
import sequelize from '../config/database';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import FinancePaymentRequest from '../models/FinancePaymentRequest';

export type FinancePaymentIdentity = {
  action: 'receive' | 'pay';
  targetId: number;
  amount: number;
  orderId?: number;
  orderIds?: number[];
  remark?: string;
  paymentMethod?: string;
  operatorId?: number;
  idempotencyKey?: unknown;
  purpose?: 'prepayment';
};

const fail = (status: number, message: string): Error & { status: number } =>
  Object.assign(new Error(message), { status });

export const normalizeFinancePaymentKey = (input: FinancePaymentIdentity): string | undefined => {
  if (input.idempotencyKey === undefined) return undefined;
  if (
    typeof input.idempotencyKey !== 'string' ||
    !/^[\x21-\x7e]{1,128}$/.test(input.idempotencyKey)
  ) {
    throw fail(400, '幂等键必须是 1-128 个非空可打印 ASCII 字符');
  }
  if (!Number.isSafeInteger(input.operatorId) || Number(input.operatorId) <= 0) {
    throw fail(400, '无法识别幂等收付款的操作用户');
  }
  return input.idempotencyKey;
};

export const hashFinancePaymentRequest = (input: FinancePaymentIdentity): string =>
  createHash('sha256')
    .update(
      JSON.stringify({
        targetId: Number(input.targetId),
        amount: input.amount.toFixed(2),
        orderId: input.orderId === undefined ? null : Number(input.orderId),
        orderIds:
          input.orderIds === undefined
            ? null
            : [...input.orderIds].sort((left, right) => left - right),
        paymentMethod: input.paymentMethod || null,
        remark: input.remark || null,
        // 普通收付款不增加字段，保留既有回执的摘要兼容；专用预收预付不能跨流程重放。
        ...(input.purpose === 'prepayment' ? { purpose: input.purpose } : {}),
      }),
    )
    .digest('hex');

export const claimFinancePaymentRequest = async (
  input: FinancePaymentIdentity,
  transaction: Transaction,
): Promise<{ request?: FinancePaymentRequest; replay?: PaymentAllocationResponse }> => {
  const idempotencyKey = normalizeFinancePaymentKey(input);
  if (idempotencyKey === undefined) return {};
  const requestHash = hashFinancePaymentRequest(input);
  const sqlite = getBoundStandaloneSqliteSequelize() === sequelize;
  const now = sqlite ? "strftime('%Y-%m-%d %H:%M:%f +00:00', 'now')" : 'NOW()';
  const insertConflict = sqlite
    ? 'ON CONFLICT (created_by, action, idempotency_key) DO NOTHING'
    : 'ON DUPLICATE KEY UPDATE id = id';
  // 直接以唯一索引插入或获取排他锁，避免先查不存在的行产生间隙锁升级死锁。
  // 请求锁始终先于订单和主体锁，且结果与现金流水在同一事务提交。
  await sequelize.query(
    `INSERT INTO finance_payment_requests
      (created_by, target_id, amount, action, idempotency_key, request_hash, result_json, created_at, updated_at)
      VALUES (:createdBy, :targetId, :amount, :action, :idempotencyKey, :requestHash, NULL, ${now}, ${now})
      ${insertConflict}`,
    {
      replacements: {
        createdBy: input.operatorId,
        targetId: input.targetId,
        amount: sqlite ? input.amount.toFixed(2) : input.amount,
        action: input.action,
        idempotencyKey,
        requestHash,
      },
      transaction,
    },
  );
  const request = await FinancePaymentRequest.findOne({
    where: { createdBy: input.operatorId, action: input.action, idempotencyKey },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!request) throw fail(409, '无法锁定幂等收付款请求，请使用原幂等键重试');
  if (request.requestHash !== requestHash) throw fail(409, '该幂等键已用于不同的收付款请求');
  if (request.resultJson !== null && request.resultJson !== undefined) {
    const result = request.resultJson as Partial<PaymentAllocationResponse>;
    if (!Array.isArray(result.allocatedOrders) || !Number.isFinite(result.prepaymentAmount)) {
      throw fail(409, '幂等收付款历史结果不可用，请核对流水后处理');
    }
    return { replay: result as PaymentAllocationResponse };
  }
  return { request };
};
