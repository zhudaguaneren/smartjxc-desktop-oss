import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import {
  QueryTypes,
  Transaction,
  type QueryOptions,
  type Sequelize,
  type TransactionOptions,
} from 'sequelize';

type Writer = { enter: () => void };
type Queue = { entries: Writer[] };
type Work<T> = (transaction: Transaction) => PromiseLike<T>;

const queues = new Map<string, Queue>();
const managedWriter = new AsyncLocalStorage<string>();
const maxQueueWaitMs = 5_000;
const writeTypes = new Set<string>([
  QueryTypes.INSERT,
  QueryTypes.UPDATE,
  QueryTypes.BULKUPDATE,
  QueryTypes.DELETE,
  QueryTypes.BULKDELETE,
  QueryTypes.UPSERT,
]);

function enqueue(filename: string) {
  const queue: Queue = queues.get(filename) ?? { entries: [] };
  queues.set(filename, queue);
  let enter!: () => void;
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const writer: Writer = { enter };
  queue.entries.push(writer);
  if (queue.entries.length === 1) writer.enter();
  function leave() {
    const index = queue.entries.indexOf(writer);
    if (index < 0) return;
    queue.entries.splice(index, 1);
    if (index !== 0) return;
    const next = queue.entries[0];
    if (next) next.enter();
    else queues.delete(filename);
  }
  return {
    leave,
    async wait() {
      let timer: NodeJS.Timeout | undefined;
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                Object.assign(new Error('SQLite 写队列等待超时'), {
                  code: 'SQLITE_BUSY',
                }),
              ),
            maxQueueWaitMs,
          );
        });
        await Promise.race([entered, timeout]);
      } catch (error) {
        leave();
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

function sqliteBusy(error: unknown): boolean {
  const failure = error as {
    code?: string;
    parent?: { code?: string };
    original?: { code?: string };
  };
  return [failure?.code, failure?.parent?.code, failure?.original?.code].includes('SQLITE_BUSY');
}

async function beginWithRetry<T>(attempt: (onWork: () => void) => Promise<T>): Promise<T> {
  let workStarted = false;
  const onWork = () => {
    workStarted = true;
  };
  const start = performance.now();
  try {
    return await attempt(onWork);
  } catch (error) {
    // 仅重试立即返回的起锁失败。业务回调、提交失败和已耗尽忙等待的请求不得重放。
    if (workStarted || !sqliteBusy(error) || performance.now() - start >= 100) throw error;
    await delay(25);
    return attempt(onWork);
  }
}

export function attachStandaloneSqliteWriteQueue(sequelize: Sequelize, filename: string): void {
  const original = sequelize.transaction.bind(sequelize);
  const originalQuery = sequelize.query.bind(sequelize);
  const readOnlyTransactions = new WeakSet<Transaction>();

  async function query(sql: Parameters<Sequelize['query']>[0], options?: QueryOptions) {
    const statement = typeof sql === 'string' ? sql : sql.query;
    const writing =
      (options?.type !== undefined && writeTypes.has(options.type)) ||
      /^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/iu.test(statement);
    if (!writing) return originalQuery(sql, options);
    if (options?.transaction) {
      if (readOnlyTransactions.has(options.transaction)) throw new Error('SQLite 只读事务拒绝写入');
      return originalQuery(sql, options);
    }
    if (managedWriter.getStore() === filename) {
      throw new Error('SQLite 写操作必须复用当前事务');
    }
    const ticket = enqueue(filename);
    await ticket.wait();
    try {
      return await originalQuery(sql, options);
    } finally {
      ticket.leave();
    }
  }

  function transaction<T>(options: TransactionOptions, work: Work<T>): Promise<T>;
  function transaction<T>(work: Work<T>): Promise<T>;
  function transaction(options?: TransactionOptions): Promise<Transaction>;
  async function transaction<T>(
    input: TransactionOptions | Work<T> = {},
    callback?: Work<T>,
  ): Promise<T | Transaction> {
    const work = typeof input === 'function' ? input : callback;
    const options = typeof input === 'function' ? {} : { ...input };
    if (options.transaction && readOnlyTransactions.has(options.transaction))
      options.readOnly = true;
    options.type = options.readOnly ? Transaction.TYPES.DEFERRED : Transaction.TYPES.IMMEDIATE;
    // 只读事务使用 WAL 读快照并绕开写队列，子事务继承只读边界。
    if (options.readOnly) {
      if (work) {
        return original(options, (active) => {
          readOnlyTransactions.add(active);
          return work(active);
        });
      }
      const active = await original(options);
      readOnlyTransactions.add(active);
      return active;
    }
    if (options.transaction) {
      return work ? original(options, work) : original(options);
    }
    if (managedWriter.getStore() === filename) {
      throw new Error('SQLite 子写事务必须显式复用当前事务');
    }

    const ticket = enqueue(filename);
    await ticket.wait();
    if (work) {
      try {
        return await beginWithRetry((onWork) =>
          original(options, (active) => {
            onWork();
            return managedWriter.run(filename, () => work(active));
          }),
        );
      } finally {
        ticket.leave();
      }
    }

    try {
      const active = await beginWithRetry(() => original(options));
      let finishing = false;
      const finish = async (operation: () => Promise<void>) => {
        if (finishing) throw new Error('SQLite 写事务正在结束或已结束');
        finishing = true;
        try {
          await operation();
        } finally {
          ticket.leave();
        }
      };
      const commit = active.commit.bind(active);
      const rollback = active.rollback.bind(active);
      active.commit = () => finish(commit);
      active.rollback = () => finish(rollback);
      return active;
    } catch (error) {
      ticket.leave();
      throw error;
    }
  }

  sequelize.transaction = transaction;
  sequelize.query = query as Sequelize['query'];
}
