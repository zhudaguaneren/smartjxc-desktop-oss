import { createHash } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import * as fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import type { Database } from 'sqlite3';
import {
  assertStandaloneSqliteSidecarsAbsent,
  inspectClosedStandaloneSqliteFile,
  inspectStandaloneSqliteSnapshot,
} from './standaloneSqliteSnapshot';

type Driver = Parameters<typeof inspectStandaloneSqliteSnapshot>[1];
type SnapshotProof = Awaited<ReturnType<typeof inspectStandaloneSqliteSnapshot>>;
type DamageCode = 'SQLITE_NOTADB' | 'SQLITE_CORRUPT';
type RawProof = Readonly<{
  filename: string;
  sha256: string;
  bytes: number;
  identity: Readonly<{ dev: string; ino: string }>;
  mtimeNs: string;
  ctimeNs: string;
}>;

function ordinary(stat: BigIntStats): boolean {
  return (
    stat.isFile() &&
    stat.nlink === 1n &&
    stat.size > 0n &&
    stat.size <= BigInt(Number.MAX_SAFE_INTEGER)
  );
}

function sameIdentity(a: BigIntStats, b: BigIntStats): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.isFile() === b.isFile() &&
    a.isDirectory() === b.isDirectory()
  );
}

function sameFile(a: BigIntStats, b: BigIntStats): boolean {
  return (
    ordinary(a) &&
    ordinary(b) &&
    sameIdentity(a, b) &&
    a.size === b.size &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs
  );
}

function canonical(filename: string): void {
  if (
    !path.isAbsolute(filename) ||
    path.normalize(filename) !== filename ||
    Array.from(filename).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  ) {
    throw new Error('原字节保护只接受规范的绝对路径');
  }
}

async function realDirectory(directory: string): Promise<BigIntStats> {
  canonical(directory);
  let current = directory;
  for (;;) {
    const stat = await fs.lstat(current, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('原字节保护拒绝目录链接');
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  const resolved = await fs.realpath(directory);
  if (
    process.platform === 'win32'
      ? resolved.toLowerCase() !== directory.toLowerCase()
      : resolved !== directory
  )
    throw new Error('原字节保护目录不是真实路径');
  return fs.lstat(directory, { bigint: true });
}

async function inputFile(filename: string): Promise<BigIntStats> {
  canonical(filename);
  await realDirectory(path.dirname(filename));
  const stat = await fs.lstat(filename, { bigint: true });
  if (!ordinary(stat)) throw new Error('原字节保护只接受独立非空普通文件');
  return stat;
}

async function noPending(filename: string): Promise<void> {
  try {
    await fs.lstat(filename + '.restore-pending');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  throw new Error('SQLite 存在未完成的物理恢复任务');
}

function proof(filename: string, stat: BigIntStats, sha256: string): RawProof {
  return Object.freeze({
    filename,
    sha256,
    bytes: Number(stat.size),
    identity: Object.freeze({ dev: stat.dev.toString(), ino: stat.ino.toString() }),
    mtimeNs: stat.mtimeNs.toString(),
    ctimeNs: stat.ctimeNs.toString(),
  });
}

function sameProof(a: RawProof, b: RawProof): boolean {
  return (
    a.filename === b.filename &&
    a.sha256 === b.sha256 &&
    a.bytes === b.bytes &&
    a.identity.dev === b.identity.dev &&
    a.identity.ino === b.identity.ino &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs
  );
}

async function readRaw(
  filename: string,
  expected: BigIntStats,
  output?: FileHandle,
): Promise<RawProof> {
  await realDirectory(path.dirname(filename));
  const handle = await fs.open(
    filename,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const before = await handle.stat({ bigint: true });
    if (!sameFile(expected, before)) throw new Error('原字节读取前文件身份或元数据变化');
    const digest = createHash('sha256');
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      digest.update(chunk);
      if (output) await output.writeFile(chunk);
    }
    const after = await handle.stat({ bigint: true });
    const named = await fs.lstat(filename, { bigint: true });
    if (!sameFile(before, after) || !sameFile(after, named)) {
      throw new Error('原字节读取期间文件身份或元数据变化');
    }
    await realDirectory(path.dirname(filename));
    return proof(filename, named, digest.digest('hex'));
  } finally {
    await handle.close();
  }
}

async function copyRaw(source: string, expected: BigIntStats, destination: string) {
  await realDirectory(path.dirname(destination));
  const output = await fs.open(destination, 'wx', 0o600);
  let sourceProof: RawProof;
  let written: BigIntStats;
  try {
    const reserved = await output.stat({ bigint: true });
    if (!reserved.isFile() || reserved.nlink !== 1n) throw new Error('原字节保护件预留身份无效');
    sourceProof = await readRaw(source, expected, output);
    await output.sync();
    written = await output.stat({ bigint: true });
    if (!ordinary(written) || !sameIdentity(reserved, written)) {
      throw new Error('原字节保护件写入期间身份变化');
    }
  } finally {
    await output.close();
  }
  const copied = await readRaw(destination, written);
  if (sourceProof.sha256 !== copied.sha256 || sourceProof.bytes !== copied.bytes) {
    throw new Error('原字节保护件与读取源双摘要不符');
  }
  return { source: sourceProof, copied };
}

async function syncDirectory(directory: string): Promise<void> {
  // Windows沿用现有文件逐件fsync边界；不宣称已证明断电目录持久化。
  if (process.platform === 'win32') return;
  const handle = await fs.open(directory, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function writeEvidence(filename: string, value: unknown): Promise<RawProof> {
  const bytes = Buffer.from(JSON.stringify(value) + '\n');
  const handle = await fs.open(filename, 'wx', 0o600);
  let written: BigIntStats;
  try {
    await handle.writeFile(bytes);
    await handle.sync();
    written = await handle.stat({ bigint: true });
  } finally {
    await handle.close();
  }
  const actual = await readRaw(filename, written);
  if (actual.sha256 !== createHash('sha256').update(bytes).digest('hex')) {
    throw new Error('原字节准备记录落盘摘要不符');
  }
  await syncDirectory(path.dirname(filename));
  return actual;
}

/** 仅在独占probe实例上观察关闭回执；不修改原driver、其原型或其他连接。 */
function observedProbeDriver(driver: Driver, filename: string) {
  const state = { opened: false, closed: false, closeFailed: false, instances: 0 };
  function ProbeDatabase(
    file: string,
    flags: number,
    callback: (this: Database, error: Error | null) => void,
  ) {
    if (file !== filename || state.instances++) throw new Error('SQLite probe连接路径或次数无效');
    const database = new driver.Database(file, flags, function (
      this: Database,
      error: Error | null,
    ) {
      if (!error) state.opened = true;
      callback.call(this, error);
    });
    const close = database.close;
    database.close = function (callback) {
      return close.call(database, (error) => {
        if (error) state.closeFailed = true;
        else state.closed = true;
        callback?.(error);
      });
    };
    return database;
  }
  return {
    state,
    driver: {
      Database: ProbeDatabase as unknown as Driver['Database'],
      OPEN_READONLY: driver.OPEN_READONLY,
      OPEN_READWRITE: driver.OPEN_READWRITE,
      OPEN_FULLMUTEX: driver.OPEN_FULLMUTEX,
      VERSION: driver.VERSION,
      SOURCE_ID: driver.SOURCE_ID,
    },
  };
}

function damageCode(error: unknown): DamageCode | undefined {
  const aggregateError = Reflect.get(globalThis, 'AggregateError') as unknown;
  const hasOwn = (value: object, key: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(value, key);
  if (
    !(error instanceof Error) ||
    (typeof aggregateError === 'function' && error instanceof aggregateError) ||
    hasOwn(error, 'cause') ||
    hasOwn(error, 'closeError')
  )
    return undefined;
  const code = Object.getOwnPropertyDescriptor(error, 'code');
  const number = Object.getOwnPropertyDescriptor(error, 'errno');
  if (!code || !hasOwn(code, 'value') || !number || !hasOwn(number, 'value')) return undefined;
  if (code.value === 'SQLITE_NOTADB' && number.value === 26) return 'SQLITE_NOTADB';
  if (code.value === 'SQLITE_CORRUPT' && number.value === 11) return 'SQLITE_CORRUPT';
  return undefined;
}

/**
 * A1仅准备原字节保护件、独占probe和分类；调用者仍须持有停机/独占证明。
 * 不安装、不创建恢复pending、不改运行配置；任何失败都保留本轮工件。
 */
export async function prepareStandaloneSqliteOpaqueRestore({
  databaseFile,
  candidate,
  driver,
}: {
  databaseFile: string;
  candidate: string;
  driver: Driver;
}) {
  if (path.basename(databaseFile) !== 'business.sqlite') throw new Error('只准备固定业务库路径');
  const originalStat = await inputFile(databaseFile);
  const candidateStat = await inputFile(candidate);
  if (
    databaseFile === candidate ||
    sameIdentity(originalStat, candidateStat) ||
    ['-wal', '-shm', '-journal', '.restore-pending'].some(
      (suffix) => candidate === databaseFile + suffix,
    )
  ) {
    throw new Error('SQLite候选与原件或辅助路径重合');
  }
  await noPending(databaseFile);
  const validated: Readonly<SnapshotProof> = Object.freeze(
    await inspectStandaloneSqliteSnapshot(candidate, driver),
  );
  if (!sameFile(candidateStat, await inputFile(candidate)))
    throw new Error('SQLite候选验证期间身份变化');
  await assertStandaloneSqliteSidecarsAbsent(databaseFile);
  if (!sameFile(originalStat, await inputFile(databaseFile))) throw new Error('原件准备前身份变化');
  const parent = path.dirname(databaseFile);
  const parentStat = await realDirectory(parent);
  const directory = await fs.mkdtemp(path.join(parent, '.smartjxc-opaque-prepare-'));
  const directoryStat = await realDirectory(directory);
  await syncDirectory(parent);
  async function guard() {
    if (
      !sameIdentity(parentStat, await realDirectory(parent)) ||
      !sameIdentity(directoryStat, await realDirectory(directory))
    )
      throw new Error('原字节独占目录身份变化');
    await noPending(databaseFile);
    await assertStandaloneSqliteSidecarsAbsent(databaseFile);
  }
  await guard();
  const copied = await copyRaw(databaseFile, originalStat, path.join(directory, 'original.opaque'));
  const protectionStat = await inputFile(copied.copied.filename);
  const cloned = await copyRaw(
    copied.copied.filename,
    protectionStat,
    path.join(directory, 'probe.sqlite'),
  );
  if (!sameProof(copied.copied, cloned.source)) throw new Error('原字节保护件在probe复制前变化');
  await guard();
  const protectedRecord = {
    format: 'smartjxc-opaque-preparation-v1',
    phase: 'protected',
    originalKind: 'opaque',
    installationAllowed: false,
    candidate: validated,
    original: copied.source,
    protection: copied.copied,
    initialProbe: cloned.copied,
  };
  await writeEvidence(path.join(directory, 'preparation.json'), protectedRecord);
  const observation = observedProbeDriver(driver, cloned.copied.filename);
  let code: DamageCode | undefined;
  try {
    await inspectClosedStandaloneSqliteFile(cloned.copied.filename, observation.driver);
  } catch (error) {
    code = damageCode(error);
    if (
      !code ||
      !observation.state.opened ||
      !observation.state.closed ||
      observation.state.closeFailed
    )
      throw error;
  }
  if (!observation.state.opened || !observation.state.closed || observation.state.closeFailed) {
    throw new Error('SQLite probe关闭未确认');
  }
  await guard();
  const originalAfter = await readRaw(databaseFile, originalStat);
  const protectionAfter = await readRaw(copied.copied.filename, protectionStat);
  if (!sameProof(copied.source, originalAfter) || !sameProof(copied.copied, protectionAfter)) {
    throw new Error('原件或原字节保护件在probe期间变化');
  }
  const candidateAfter = await readRaw(candidate, candidateStat);
  if (candidateAfter.sha256 !== validated.sha256 || candidateAfter.bytes !== validated.bytes) {
    throw new Error('SQLite候选在原字节准备期间变化');
  }
  const classification = code ? ('opaque-corrupt' as const) : ('healthy' as const);
  const document = {
    ...protectedRecord,
    phase: 'classified',
    classification,
    ...(code ? { damageCode: code } : {}),
    probeClosed: true,
  };
  await guard();
  const manifest = await writeEvidence(path.join(directory, 'classification.json'), document);
  await guard();
  return Object.freeze({
    ...document,
    directory,
    manifest,
    probe: Object.freeze({ filename: cloned.copied.filename, identity: cloned.copied.identity }),
  });
}
