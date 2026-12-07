import { IndexHints, Op, type FindOptions, type Transaction } from 'sequelize';
import { normalizeTransactionLockIds } from '../utils/transactionLockOrder';

type LockableOrders<Row> = {
  findByPk(id: number, options: FindOptions): Promise<Row | null>;
  findAll(options: FindOptions): Promise<Row[]>;
};

/** 保留完整历史订单集合；按主键索引升序分批锁定，减少逐单网络往返。 */
export const lockFinanceOrders = async <Row>(
  model: LockableOrders<Row>,
  ids: readonly unknown[],
  transaction: Transaction,
): Promise<Row[]> => {
  const orderedIds = normalizeTransactionLockIds(ids);
  if (orderedIds.length === 1) {
    const row = await model.findByPk(orderedIds[0], { transaction, lock: transaction.LOCK.UPDATE });
    return row ? [row] : [];
  }
  const rows: Row[] = [];
  // FORCE INDEX 禁止优化器改走客户/供应商二级索引，ORDER BY 与主键扫描同序。
  // 每批最多 500 个主键；批次之间也严格升序，不能并行查询或先锁主体。
  for (let offset = 0; offset < orderedIds.length; offset += 500) {
    rows.push(
      ...(await model.findAll({
        where: { id: { [Op.in]: orderedIds.slice(offset, offset + 500) } },
        indexHints: [{ type: IndexHints.FORCE, values: ['PRIMARY'] }],
        order: [['id', 'ASC']],
        transaction,
        lock: transaction.LOCK.UPDATE,
      })),
    );
  }
  return rows;
};
