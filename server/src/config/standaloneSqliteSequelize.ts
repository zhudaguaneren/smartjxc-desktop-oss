import { Model, Sequelize, Transaction, type ModelStatic } from 'sequelize';
import type { Database } from 'sqlite3';
import { standaloneSqliteBusinessManifest } from './standaloneSqliteBusinessCatalog';
import { attachStandaloneSqliteDecimalCodec } from './standaloneSqliteDecimals';
import { closeStandaloneSqliteFile, openStandaloneSqliteFile } from './standaloneSqliteFile';
import { migrateStandaloneSqlite } from './standaloneSqliteMigrations';
import { attachStandaloneSqliteWriteQueue } from './standaloneSqliteWriteQueue';

type SqliteDriver = Parameters<typeof openStandaloneSqliteFile>[1];
type Options = {
  filename: string;
  driver: SqliteDriver;
  migrationsDirectory: string;
  mode: 'create' | 'open';
};

const verifiedInstances = new WeakSet<Sequelize>();
let boundInstance: Sequelize | undefined;
let databaseConfigurationLoaded = false;

function attachJsonHydration(sequelize: Sequelize): void {
  sequelize.addHook('afterDefine', (defined) => {
    const model = defined as ModelStatic<Model>;
    const keys = Object.entries(model.getAttributes())
      .filter(([, { type }]) => typeof type === 'object' && type.key === 'JSON')
      .map(([name]) => name);
    if (!keys.length) return;
    // STRICT 的物理 TEXT 不触发 Sequelize SQLite 的 JSON 类型解析。
    model.addHook('afterFind', (result: unknown) => {
      for (const row of Array.isArray(result) ? result : [result]) {
        if (!row) continue;
        const modelRow = row instanceof Model;
        const decoded: Record<string, unknown> = {};
        for (const key of keys) {
          const value = modelRow ? row.getDataValue(key) : row[key];
          if (typeof value === 'string') decoded[key] = JSON.parse(value);
        }
        if (modelRow) row.set(decoded, { raw: true });
        else Object.assign(row, decoded);
      }
    });
  });
}

// 专用进程先打开和迁移，再加载共享模型。模型加载后拒绝切换方言。
export function bindStandaloneSqliteSequelize(instance: Sequelize): void {
  if (databaseConfigurationLoaded || boundInstance || !verifiedInstances.has(instance)) {
    throw new Error('SQLite 必须在加载业务模型前绑定本轮已迁移实例');
  }
  boundInstance = instance;
}

export function getBoundStandaloneSqliteSequelize(): Sequelize | undefined {
  databaseConfigurationLoaded = true;
  return boundInstance;
}

export async function createStandaloneSqliteSequelize({
  filename,
  driver,
  migrationsDirectory,
  mode,
}: Options): Promise<Sequelize> {
  const migrationConnection = await openStandaloneSqliteFile(filename, driver, mode);
  try {
    await migrateStandaloneSqlite(
      migrationConnection,
      migrationsDirectory,
      standaloneSqliteBusinessManifest,
      mode,
    );
  } catch (error) {
    try {
      await closeStandaloneSqliteFile(migrationConnection);
    } catch (closeError) {
      throw Object.assign(new Error('SQLite 迁移连接关闭未确认'), { cause: error, closeError });
    }
    throw error;
  }
  await closeStandaloneSqliteFile(migrationConnection);

  const sequelize = new Sequelize({
    dialect: 'sqlite',
    dialectModule: driver,
    storage: filename,
    transactionType: Transaction.TYPES.IMMEDIATE,
    retry: { max: 0 },
    logging: false,
    define: { timestamps: true, underscored: true, freezeTableName: true },
  });
  attachStandaloneSqliteDecimalCodec(sequelize);
  attachJsonHydration(sequelize);
  attachStandaloneSqliteWriteQueue(sequelize, filename);
  const manager = sequelize.connectionManager;
  const originalClose = manager.close.bind(manager);
  const acquiring = new Map<string, Promise<Database>>();
  const owners = new WeakMap<object, { key: string; closed?: Promise<void> }>();
  const pendingClose = new Set<Promise<void>>();
  let closeFailure: unknown;
  let shutdown: Promise<void> | undefined;

  // SQLite 方言默认会先发布裸连接。这里交付已完成逐连接设置的同一个 Promise。
  manager.getConnection = (
    options?: Parameters<typeof manager.getConnection>[0] & { uuid?: string },
  ) => {
    if (shutdown || closeFailure) return Promise.reject(new Error('SQLite 连接管理器已停止'));
    const key = options?.uuid ?? 'default';
    const existing = acquiring.get(key);
    if (existing) return existing;
    const opening = openStandaloneSqliteFile(filename, driver, 'open').then(
      (database) => {
        owners.set(database, { key });
        return database;
      },
      (error) => {
        acquiring.delete(key);
        throw error;
      },
    );
    acquiring.set(key, opening);
    return opening;
  };

  function retire(database: object): Promise<void> {
    const owner = owners.get(database);
    if (!owner) return Promise.reject(new Error('SQLite 连接归属未知'));
    if (owner.closed) return owner.closed;
    acquiring.delete(owner.key);
    const closed = closeStandaloneSqliteFile(database as Database);
    owner.closed = closed;
    pendingClose.add(closed);
    void closed.then(
      () => pendingClose.delete(closed),
      (error) => {
        closeFailure ??= error;
        pendingClose.delete(closed);
      },
    );
    return closed;
  }

  manager.releaseConnection = (database) => {
    const owner = owners.get(database);
    if (owner && owner.key !== 'default') void retire(database);
  };
  manager.destroyConnection = retire;
  manager.close = () => {
    shutdown ??= (async () => {
      const opened = await Promise.allSettled(acquiring.values());
      for (const result of opened) {
        if (result.status === 'fulfilled') void retire(result.value);
      }
      await Promise.allSettled(pendingClose);
      await originalClose();
      if (closeFailure) throw closeFailure;
    })();
    return shutdown;
  };

  verifiedInstances.add(sequelize);
  return sequelize;
}
