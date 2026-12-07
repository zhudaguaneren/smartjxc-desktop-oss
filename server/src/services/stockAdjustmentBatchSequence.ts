import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import sequelize from '../config/database';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';
import { badRequest } from '../utils/errors';

const sequenceKey = { orderType: 'stock_adjustment_batch', counterDate: '1970-01-01' };

export const createStockAdjustmentBatchSequence = (database: Sequelize) => ({
  // 必须在新事务的第一次业务查询处调用：先锁定计数行，再建立历史日志读取快照。
  // 固定日期使编号跨日递增；orderCounters 已随全量/业务备份一起恢复。
  async nextRefId(transaction: Transaction): Promise<number> {
    const sqlite = getBoundStandaloneSqliteSequelize() === database;
    const now = sqlite ? "strftime('%Y-%m-%d %H:%M:%f +00:00', 'now')" : 'NOW()';
    const insertConflict = sqlite
      ? 'ON CONFLICT (order_type, counter_date) DO NOTHING'
      : 'ON DUPLICATE KEY UPDATE current_counter = current_counter';
    await database.query(
      `INSERT INTO order_counters
        (order_type, counter_date, current_counter, created_at, updated_at)
       VALUES (:orderType, :counterDate, 0, ${now}, ${now})
       ${insertConflict}`,
      { replacements: sequenceKey, transaction },
    );
    const [counter] = await database.query<{ currentCounter: number }>(
      `SELECT current_counter AS currentCounter FROM order_counters
       WHERE order_type = :orderType AND counter_date = :counterDate${sqlite ? '' : ' FOR UPDATE'}`,
      { replacements: sequenceKey, type: QueryTypes.SELECT, transaction },
    );
    // 历史无 refId 的调整记录以日志 id 分组，也必须纳入编号下限。
    // 每次取号均校正，兼容无计数器或计数器落后的历史备份。
    const [history] = await database.query<{ lastRefId: number | null }>(
      `SELECT MAX(CASE WHEN ref_id > 0 THEN ref_id ELSE id END) AS lastRefId
       FROM stock_logs
       WHERE type = 'adjust'
         AND ref_type IN ('adjust', 'adjust:profit', 'adjust:loss', 'adjust:damage')`,
      { type: QueryTypes.SELECT, transaction },
    );
    const nextRefId =
      Math.max(Number(counter?.currentCounter || 0), Number(history?.lastRefId || 0)) + 1;
    if (!Number.isSafeInteger(nextRefId) || nextRefId > 2_147_483_647 || nextRefId <= 0) {
      throw badRequest('库存调整编号已达到上限', 'STOCK_ADJUSTMENT_SEQUENCE_EXHAUSTED');
    }
    await database.query(
      `UPDATE order_counters SET current_counter = :nextRefId, updated_at = ${now}
       WHERE order_type = :orderType AND counter_date = :counterDate`,
      { replacements: { ...sequenceKey, nextRefId }, transaction },
    );
    return nextRefId;
  },
});

export const stockAdjustmentBatchSequence = createStockAdjustmentBatchSequence(sequelize);
