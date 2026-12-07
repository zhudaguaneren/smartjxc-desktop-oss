import { createHash, randomUUID } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { type FileHandle, lstat, mkdtemp, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { Database } from 'sqlite3';
import { standaloneSqliteBusinessManifest } from './standaloneSqliteBusinessCatalog';
import { closeStandaloneSqliteFile, openStandaloneSqliteFile } from './standaloneSqliteFile';
import { readStandaloneSqliteMigrationNames } from './standaloneSqliteMigrations';

type Driver = Parameters<typeof openStandaloneSqliteFile>[1];
const auxiliaries = ['-wal', '-shm', '-journal'];

function all(database: Database, sql: string): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    database.all<Record<string, unknown>>(sql, (error, rows) =>
      error ? reject(error) : resolve(rows),
    );
  });
}

function run(database: Database, sql: string, values: string[] = []): Promise<void> {
  return new Promise((resolve, reject) => {
    database.run(sql, values, (error) => (error ? reject(error) : resolve()));
  });
}

function sameFile(left: BigIntStats, right: BigIntStats): boolean {
  return left.dev === right.dev && left.ino === right.ino && right.isFile() && right.nlink === 1n;
}

export async function assertStandaloneSqliteSidecarsAbsent(filename: string): Promise<void> {
  for (const suffix of auxiliaries) {
    try {
      await lstat(filename + suffix);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    throw new Error('SQLite 候选快照存在独立日志文件');
  }
}

async function withOwnedConnection<T>(database: Database, work: () => Promise<T>): Promise<T> {
  let result: T;
  try {
    result = await work();
  } catch (error) {
    try {
      await closeStandaloneSqliteFile(database);
    } catch (closeError) {
      throw Object.assign(new Error('SQLite 快照操作和连接关闭失败'), {
        cause: error,
        closeError,
      });
    }
    throw error;
  }
  await closeStandaloneSqliteFile(database);
  return result;
}

async function verifyDatabase(database: Database): Promise<void> {
  const integrity = await all(database, 'PRAGMA integrity_check');
  if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
    throw new Error('SQLite 快照完整性检查失败');
  }
  if ((await all(database, 'PRAGMA foreign_key_check')).length) {
    throw new Error('SQLite 快照包含无效外键');
  }
  const applied = await readStandaloneSqliteMigrationNames(
    async (sql) => [await all(database, sql)],
    standaloneSqliteBusinessManifest,
  );
  if (applied.length !== standaloneSqliteBusinessManifest.length) {
    throw new Error('SQLite 快照结构版本与当前业务版本不同');
  }
}

async function readFileProof(filename: string, original: BigIntStats, copy?: FileHandle) {
  const handle = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await handle.stat({ bigint: true });
    if (
      !sameFile(original, before) ||
      original.size !== before.size ||
      original.mtimeNs !== before.mtimeNs ||
      original.ctimeNs !== before.ctimeNs
    ) {
      throw new Error('SQLite 快照在检查期间发生变化');
    }
    const digest = createHash('sha256');
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      digest.update(chunk);
      if (copy) await copy.writeFile(chunk);
    }
    const current = await lstat(filename, { bigint: true });
    if (
      !sameFile(before, current) ||
      before.size !== current.size ||
      before.mtimeNs !== current.mtimeNs ||
      before.ctimeNs !== current.ctimeNs
    ) {
      throw new Error('SQLite 快照在读取期间发生变化');
    }
    await assertStandaloneSqliteSidecarsAbsent(filename);
    return { filename, sha256: digest.digest('hex'), bytes: Number(current.size) };
  } finally {
    await handle.close();
  }
}

/** 仅接受独立、当前业务版本且完整性与外键检查通过的物理快照。 */
export async function inspectStandaloneSqliteSnapshot(filename: string, driver: Driver) {
  const original = await lstat(filename, { bigint: true });
  await assertStandaloneSqliteSidecarsAbsent(filename);
  const database = await openStandaloneSqliteFile(filename, driver, 'snapshot');
  await withOwnedConnection(database, () => verifyDatabase(database));
  return readFileProof(filename, original);
}

/** 用于已排空并关停的活动文件或替换件。 */
export async function inspectClosedStandaloneSqliteFile(filename: string, driver: Driver) {
  const original = await lstat(filename, { bigint: true });
  await assertStandaloneSqliteSidecarsAbsent(filename);
  const database = await openStandaloneSqliteFile(filename, driver, 'open');
  await withOwnedConnection(database, () => verifyDatabase(database));
  return readFileProof(filename, original);
}

export async function copyClosedStandaloneSqliteFile(source: string, destination: string) {
  await assertStandaloneSqliteSidecarsAbsent(source);
  const original = await lstat(source, { bigint: true });
  const output = await open(destination, 'wx', 0o600);
  try {
    const proof = await readFileProof(source, original, output);
    await output.sync();
    return proof;
  } finally {
    await output.close();
  }
}

async function createOwnedPath(parent: string, prefix: string): Promise<string> {
  if (!path.isAbsolute(parent) || (await realpath(parent)) !== parent) {
    throw new Error('SQLite 快照目录需要真实绝对路径');
  }
  return path.join(await mkdtemp(path.join(parent, prefix)), 'data.sqlite');
}

/** 独占输出文件，从在线源库读取一致快照，失败时保留候选供诊断。 */
export async function createStandaloneSqliteSnapshot(
  source: string,
  snapshotsDirectory: string,
  driver: Driver,
) {
  const filename = await createOwnedPath(snapshotsDirectory, 'snapshot-');
  const reservation = await open(filename, 'wx', 0o600);
  const reserved = await reservation.stat({ bigint: true }).finally(() => reservation.close());
  const database = await openStandaloneSqliteFile(source, driver, 'open');
  await withOwnedConnection(database, () => run(database, 'VACUUM INTO ?', [filename]));
  if (!sameFile(reserved, await lstat(filename, { bigint: true }))) {
    throw new Error('SQLite 快照输出文件身份发生变化');
  }
  return inspectStandaloneSqliteSnapshot(filename, driver);
}

/** 在目标卷独占准备替换件。候选、活动库与运行配置均保持原样。 */
export async function stageStandaloneSqliteSnapshot(
  candidate: string,
  destinationDirectory: string,
  driver: Driver,
) {
  const source = await inspectStandaloneSqliteSnapshot(candidate, driver);
  const filename = await createOwnedPath(destinationDirectory, 'restore-');
  const copied = await copyClosedStandaloneSqliteFile(candidate, filename);
  if (copied.sha256 !== source.sha256 || copied.bytes !== source.bytes) {
    throw new Error('SQLite 快照复制内容与已验证候选不一致');
  }
  const database = await openStandaloneSqliteFile(filename, driver, 'stage');
  await withOwnedConnection(database, async () => {
    await run(database, 'BEGIN IMMEDIATE');
    await run(database, 'UPDATE users SET auth_epoch = ?', [randomUUID()]);
    await run(database, 'DELETE FROM api_access_keys');
    await run(database, 'DELETE FROM backup_logs');
    await verifyDatabase(database);
    await run(database, 'COMMIT');
  });
  return {
    source,
    staged: await readFileProof(filename, await lstat(filename, { bigint: true })),
  };
}
