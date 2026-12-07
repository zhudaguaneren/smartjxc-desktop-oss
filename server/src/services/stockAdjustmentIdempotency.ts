import type { Transaction } from 'sequelize';
import sequelize from '../config/database';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import StockAdjustmentRequest from '../models/StockAdjustmentRequest';
import { badRequest, conflict } from '../utils/errors';
import {
  isStockAdjustmentReceipt,
  normalizeStockAdjustmentKey,
  type StockAdjustmentReceipt,
} from './stockAdjustmentRules';

export const claimStockAdjustmentRequest = async (
  input: { operatorId: number; idempotencyKey?: unknown; requestHash: string },
  transaction: Transaction,
): Promise<{ request?: StockAdjustmentRequest; replay?: StockAdjustmentReceipt }> => {
  // 内部历史调用保持兼容；HTTP 入口必须先校验请求键。
  if (input.idempotencyKey === undefined) return {};
  const idempotencyKey = normalizeStockAdjustmentKey(input.idempotencyKey);
  if (!Number.isSafeInteger(input.operatorId) || input.operatorId <= 0) {
    throw badRequest('库存调整操作用户无效');
  }
  const sqlite = getBoundStandaloneSqliteSequelize() === sequelize;
  const now = sqlite ? "strftime('%Y-%m-%d %H:%M:%f +00:00', 'now')" : 'NOW()';
  const insertConflict = sqlite
    ? 'ON CONFLICT (created_by, idempotency_key) DO NOTHING'
    : 'ON DUPLICATE KEY UPDATE id = id';
  // 先取得请求唯一键锁，再取得编号和商品锁；回执与库存写入共用外层事务。
  await sequelize.query(
    `INSERT INTO stock_adjustment_requests
      (created_by, idempotency_key, request_hash, result_json, created_at, updated_at)
     VALUES (:createdBy, :idempotencyKey, :requestHash, NULL, ${now}, ${now})
     ${insertConflict}`,
    {
      replacements: { createdBy: input.operatorId, idempotencyKey, requestHash: input.requestHash },
      transaction,
    },
  );
  const request = await StockAdjustmentRequest.findOne({
    where: { createdBy: input.operatorId, idempotencyKey },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!request) throw conflict('无法锁定库存调整请求，请使用原请求键重试');
  if (request.requestHash !== input.requestHash) throw conflict('该幂等键已用于不同的库存调整');
  if (request.resultJson !== null && request.resultJson !== undefined) {
    if (!isStockAdjustmentReceipt(request.resultJson)) throw conflict('库存调整历史回执不可用');
    return { replay: request.resultJson };
  }
  return { request };
};
