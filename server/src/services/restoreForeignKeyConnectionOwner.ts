import { QueryTypes, type Sequelize, type Transaction } from 'sequelize';
import { getBoundStandaloneSqliteSequelize } from '../config/standaloneSqliteSequelize';

/** 对恢复临时关闭外键检查的连接保留所有权，直到同一事务的恢复语句兑现。 */
export function createRestoreForeignKeyConnectionOwner(sequelize: Sequelize) {
  if (getBoundStandaloneSqliteSequelize() === sequelize) {
    return {
      async disable(transaction: Transaction): Promise<void> {
        const options = { transaction, type: QueryTypes.SELECT } as const;
        const [foreignKeys] = await sequelize.query<{ foreign_keys: number }>(
          'PRAGMA foreign_keys',
          options,
        );
        if (foreignKeys?.foreign_keys !== 1) throw new Error('SQLite 恢复要求外键始终开启');
        await sequelize.query('PRAGMA defer_foreign_keys = ON', { transaction });
        const [deferred] = await sequelize.query<{ defer_foreign_keys: number }>(
          'PRAGMA defer_foreign_keys',
          options,
        );
        if (deferred?.defer_foreign_keys !== 1) throw new Error('SQLite 恢复外键暂缓未确认');
      },
      async enable(transaction: Transaction): Promise<void> {
        // 事务结束前保持暂缓，避免清除 SQLite 的待核验外键记录。
        const violations = await sequelize.query('PRAGMA foreign_key_check', {
          transaction,
          type: QueryTypes.SELECT,
        });
        if (violations.length) throw new Error('SQLite 恢复数据存在无效外键');
      },
    };
  }
  const disabling = new WeakSet<Transaction>();
  const connections = new WeakMap<Transaction, object>();
  const owners = new WeakMap<object, Transaction>();

  sequelize.addHook('beforeQuery', (options, query) => {
    const transaction = options.transaction;
    if (!transaction || !disabling.has(transaction)) return;
    const connection = query.connection;
    const previous = connections.get(transaction);
    const owner = owners.get(connection);
    if ((previous && previous !== connection) || (owner && owner !== transaction)) {
      throw new Error('恢复事务的数据库连接归属异常');
    }

    // 先标记，再允许 SQL 发送。即使外键关闭回执丢失，原连接仍须隔离。
    connections.set(transaction, connection);
    owners.set(connection, transaction);
  });

  async function rejectDirtyBorrow(connection: object): Promise<never> {
    try {
      await sequelize.connectionManager.destroyConnection(connection);
    } catch {
      throw new Error('恢复事务的数据库连接隔离清理未确认');
    }
    throw new Error('恢复事务的数据库连接已隔离，本次借用已拒绝');
  }

  sequelize.addHook('afterPoolAcquire', (connection) => {
    if (owners.has(connection)) return rejectDirtyBorrow(connection);
  });

  return {
    async disable(transaction: Transaction): Promise<void> {
      disabling.add(transaction);
      try {
        await sequelize.query('SET FOREIGN_KEY_CHECKS = 0', { transaction });
      } finally {
        disabling.delete(transaction);
      }
    },
    async enable(transaction: Transaction): Promise<void> {
      await sequelize.query('SET FOREIGN_KEY_CHECKS = 1', { transaction });
      const connection = connections.get(transaction);
      if (connection && owners.get(connection) === transaction) {
        owners.delete(connection);
        connections.delete(transaction);
      }
    },
  };
}
