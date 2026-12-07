import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { Database, sqlite3 } from 'sqlite3';

const sqliteVersion = '3.54.1';
const sqliteSourceId =
  '2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76';
const busyTimeoutMs = 5000;
// sqlite3 绑定未导出 sqlite3.h 中的 SQLITE_OPEN_NOFOLLOW。
const openNoFollow = 0x01000000;

type SqliteDriver = Pick<
  sqlite3,
  'Database' | 'OPEN_READONLY' | 'OPEN_READWRITE' | 'OPEN_FULLMUTEX' | 'VERSION' | 'SOURCE_ID'
>;

function get<T>(database: Database, sql: string): Promise<T> {
  return new Promise((resolve, reject) => {
    database.get<T>(sql, (error, row) => {
      if (error) reject(error);
      else resolve(row);
    });
  });
}

export function closeStandaloneSqliteFile(database: Database): Promise<void> {
  return new Promise((resolve, reject) => {
    database.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

export async function openStandaloneSqliteFile(
  filename: string,
  driver: SqliteDriver,
  mode: 'create' | 'open' | 'snapshot' | 'stage',
): Promise<Database> {
  if (driver.VERSION !== sqliteVersion || driver.SOURCE_ID !== sqliteSourceId) {
    throw new Error('SQLite 引擎身份不匹配');
  }
  if (
    !path.isAbsolute(filename) ||
    path.normalize(filename) !== filename ||
    [...filename].some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  ) {
    throw new Error('SQLite 文件需要规范的绝对路径');
  }
  const directory = path.dirname(filename);
  if ((await realpath(directory)) !== directory) {
    throw new Error('SQLite 文件目录必须使用真实路径');
  }
  if (mode === 'create') {
    // 独占预留文件。初始化失败时保留该路径供诊断，不重试创建。
    const reservation = await open(filename, 'wx', 0o600);
    await reservation.close();
  }
  const file = await lstat(filename);
  if (!file.isFile() || file.nlink !== 1) {
    throw new Error('SQLite 只打开独立普通文件');
  }

  const database = await new Promise<Database>((resolve, reject) => {
    new driver.Database(
      filename,
      (mode === 'snapshot' ? driver.OPEN_READONLY : driver.OPEN_READWRITE) |
        driver.OPEN_FULLMUTEX |
        openNoFollow,
      function opened(this: Database, error) {
        if (error) reject(error);
        else resolve(this);
      },
    );
  });
  try {
    const openedFile = await lstat(filename);
    if (
      !openedFile.isFile() ||
      openedFile.nlink !== 1 ||
      openedFile.dev !== file.dev ||
      openedFile.ino !== file.ino
    ) {
      throw new Error('SQLite 打开期间文件身份发生变化');
    }
    const engine = await get<{ version: string; sourceId: string }>(
      database,
      'SELECT sqlite_version() AS version, sqlite_source_id() AS sourceId',
    );
    if (engine.version !== sqliteVersion || engine.sourceId !== sqliteSourceId) {
      throw new Error('SQLite 实际连接的引擎身份不匹配');
    }
    const timeout = await get<{ timeout: number }>(
      database,
      `PRAGMA busy_timeout = ${busyTimeoutMs}`,
    );
    await get(database, 'PRAGMA foreign_keys = ON');
    await get(database, 'PRAGMA synchronous = FULL');
    const foreignKeys = await get<{ foreign_keys: number }>(database, 'PRAGMA foreign_keys');
    const synchronous = await get<{ synchronous: number }>(database, 'PRAGMA synchronous');
    const journal = await get<{ journal_mode: string }>(
      database,
      mode === 'create' || mode === 'stage' ? 'PRAGMA journal_mode = WAL' : 'PRAGMA journal_mode',
    );
    if (
      timeout.timeout !== busyTimeoutMs ||
      foreignKeys.foreign_keys !== 1 ||
      synchronous.synchronous !== 2 ||
      journal.journal_mode !== (mode === 'snapshot' ? 'delete' : 'wal')
    ) {
      throw new Error('SQLite 连接安全设置校验失败');
    }
    return database;
  } catch (error) {
    try {
      await closeStandaloneSqliteFile(database);
    } catch (closeError) {
      throw Object.assign(new Error('SQLite 初始化失败且连接关闭未确认'), {
        cause: error,
        closeError,
      });
    }
    throw error;
  }
}
