import type { Transaction } from 'sequelize';
import sequelize from '../config/database';
import { logger } from '../utils/logger';

/** 仅清理当前拥有的未结束事务；清理失败不得覆盖触发它的业务或提交错误。 */
export async function rollbackTransactionSafely(transaction: Transaction): Promise<void> {
  const finished = (transaction as Transaction & { finished?: string }).finished;
  if (finished) return;
  try {
    await transaction.rollback();
  } catch (rollbackError) {
    logger.error('transaction_rollback_failed', { error: rollbackError });
  }
}

/** 事务拥有者统一提交和清理；调用方在成功返回后构造 HTTP 响应。 */
export async function runInTransaction<T>(
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> {
  const transaction = await sequelize.transaction();
  try {
    const result = await work(transaction);
    await transaction.commit();
    return result;
  } catch (error) {
    // Sequelize 提交失败也可能已完成连接清理，此时不得再次回滚或覆盖原始错误。
    await rollbackTransactionSafely(transaction);
    throw error;
  }
}
