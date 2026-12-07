import { createHash } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import * as fs from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { endianness } from 'node:os';
import { closeStandaloneSqliteFile, openStandaloneSqliteFile } from './standaloneSqliteFile';
import { prepareStandaloneSqliteOpaqueRestore } from './standaloneSqliteOpaqueRestore';
import {
  inspectClosedStandaloneSqliteFile,
  inspectStandaloneSqliteSnapshot,
} from './standaloneSqliteSnapshot';

type Driver = Parameters<typeof inspectStandaloneSqliteSnapshot>[1];
type Suffix = '' | '-wal' | '-shm' | '-journal';
type RawProof = Readonly<{
  filename: string;
  sha256: string;
  bytes: number;
  identity: Readonly<{ dev: string; ino: string }>;
  mtimeNs: string;
  ctimeNs: string;
}>;
type Bundle = Partial<Record<Suffix, RawProof>>;
const suffixes: readonly Suffix[] = ['', '-wal', '-shm', '-journal'];

function canonical(filename: string): void {
  if (
    !path.isAbsolute(filename) ||
    path.normalize(filename) !== filename ||
    Array.from(filename).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  ) {
    throw new Error('救援探测要求规范的绝对路径');
  }
}

async function directoryIdentity(directory: string): Promise<BigIntStats> {
  canonical(directory);
  let current = directory;
  for (;;) {
    const stat = await fs.lstat(current, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('救援探测拒绝目录链接');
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
    throw new Error('救援探测目录不是真实路径');
  return fs.lstat(directory, { bigint: true });
}

function sameIdentity(a: BigIntStats, b: BigIntStats): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.isFile() === b.isFile() &&
    a.isDirectory() === b.isDirectory()
  );
}

function regular(stat: BigIntStats, main = false): boolean {
  return (
    stat.isFile() &&
    stat.nlink === 1n &&
    stat.size >= (main ? 1n : 0n) &&
    stat.size <= BigInt(Number.MAX_SAFE_INTEGER)
  );
}

function sameFile(a: BigIntStats, b: BigIntStats): boolean {
  return (
    regular(a) &&
    regular(b) &&
    sameIdentity(a, b) &&
    a.size === b.size &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs
  );
}

async function fileIdentity(filename: string, main = true): Promise<BigIntStats> {
  canonical(filename);
  await directoryIdentity(path.dirname(filename));
  const stat = await fs.lstat(filename, { bigint: true });
  if (!regular(stat, main)) throw new Error('救援探测只接受独立普通文件');
  return stat;
}

async function noPending(databaseFile: string): Promise<void> {
  try {
    await fs.lstat(databaseFile + '.restore-pending');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  throw new Error('救援探测存在未完成恢复任务');
}

async function capture(databaseFile: string): Promise<Partial<Record<Suffix, BigIntStats>>> {
  await noPending(databaseFile);
  const result: Partial<Record<Suffix, BigIntStats>> = {};
  for (const suffix of suffixes) {
    try {
      result[suffix] = await fileIdentity(databaseFile + suffix, suffix === '');
    } catch (error) {
      if (suffix && (error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
  }
  return result;
}

async function readRaw(
  filename: string,
  expected: BigIntStats,
  output?: FileHandle,
): Promise<RawProof> {
  await directoryIdentity(path.dirname(filename));
  const handle = await fs.open(
    filename,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const before = await handle.stat({ bigint: true });
    if (!sameFile(expected, before)) throw new Error('救援原字节读取前身份或元数据变化');
    const digest = createHash('sha256');
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      digest.update(chunk);
      if (output) await output.writeFile(chunk);
    }
    const after = await handle.stat({ bigint: true });
    const named = await fs.lstat(filename, { bigint: true });
    if (!sameFile(before, after) || !sameFile(after, named))
      throw new Error('救援原字节读取期间身份或元数据变化');
    await directoryIdentity(path.dirname(filename));
    return Object.freeze({
      filename,
      sha256: digest.digest('hex'),
      bytes: Number(named.size),
      identity: Object.freeze({ dev: named.dev.toString(), ino: named.ino.toString() }),
      mtimeNs: named.mtimeNs.toString(),
      ctimeNs: named.ctimeNs.toString(),
    });
  } finally {
    await handle.close();
  }
}

async function copyRaw(source: string, expected: BigIntStats, destination: string) {
  const output = await fs.open(destination, 'wx', 0o600);
  let sourceProof: RawProof;
  let written: BigIntStats;
  try {
    const reserved = await output.stat({ bigint: true });
    sourceProof = await readRaw(source, expected, output);
    await output.sync();
    written = await output.stat({ bigint: true });
    if (!regular(written) || !sameIdentity(reserved, written))
      throw new Error('救援复制件身份变化');
  } finally {
    await output.close();
  }
  const copied = await readRaw(destination, written);
  if (copied.sha256 !== sourceProof.sha256 || copied.bytes !== sourceProof.bytes)
    throw new Error('救援双复制摘要不符');
  return { source: sourceProof, copied };
}

async function syncDirectory(directory: string): Promise<void> {
  if (process.platform === 'win32') return;
  const handle = await fs.open(directory, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function verifyBundle(databaseFile: string, expected: Readonly<Bundle>): Promise<void> {
  const current = await capture(databaseFile);
  if (suffixes.some((suffix) => Boolean(current[suffix]) !== Boolean(expected[suffix])))
    throw new Error('救援原bundle集合变化');
  for (const suffix of suffixes) {
    const item = expected[suffix];
    const stat = current[suffix];
    if (!item || !stat) continue;
    const actual = await readRaw(databaseFile + suffix, stat);
    if (JSON.stringify(actual) !== JSON.stringify(item))
      throw new Error('救援原bundle身份或内容变化');
  }
  const after = await capture(databaseFile);
  if (
    suffixes.some(
      (suffix) =>
        Boolean(after[suffix]) !== Boolean(current[suffix]) ||
        (after[suffix] && current[suffix] && !sameFile(after[suffix]!, current[suffix]!)),
    )
  )
    throw new Error('救援核对期间bundle集合或身份变化');
}

async function withRawHandle<T>(
  proof: RawProof,
  work: (handle: FileHandle) => Promise<T>,
): Promise<T> {
  const stat = await fileIdentity(proof.filename, false);
  if (JSON.stringify(await readRaw(proof.filename, stat)) !== JSON.stringify(proof))
    throw new Error('救援probe辅助件在格式检查前变化');
  const handle = await fs.open(
    proof.filename,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!sameFile(stat, await handle.stat({ bigint: true })))
      throw new Error('救援probe格式读取身份变化');
    const result = await work(handle);
    if (
      !sameFile(stat, await handle.stat({ bigint: true })) ||
      !sameFile(stat, await fs.lstat(proof.filename, { bigint: true }))
    )
      throw new Error('救援probe格式读取期间变化');
    return result;
  } finally {
    await handle.close();
  }
}

async function readExact(handle: FileHandle, bytes: number, position: number): Promise<Buffer> {
  const result = Buffer.alloc(bytes);
  let offset = 0;
  while (offset < bytes) {
    const read = await handle.read(result, offset, bytes - offset, position + offset);
    if (!read.bytesRead) throw new Error('救援probe辅助件截断');
    offset += read.bytesRead;
  }
  return result;
}

function checksum(
  bytes: Buffer,
  bigEndian: boolean,
  initial: readonly number[] = [0, 0],
): [number, number] {
  if (bytes.length % 8) throw new Error('救援WAL校验长度无效');
  let [a, b] = initial;
  const word = (offset: number) =>
    bigEndian ? bytes.readUInt32BE(offset) : bytes.readUInt32LE(offset);
  for (let offset = 0; offset < bytes.length; offset += 8) {
    a = (a + word(offset) + b) >>> 0;
    b = (b + word(offset + 4) + a) >>> 0;
  }
  return [a, b];
}

/**
 * 只正向接纳完整提交边界的WAL集合，避免SQLite忽略坏WAL后误判main健康。
 * 未提交/旧salt尾帧、热rollback journal及未知SHM状态保守拒绝，全原件保持。
 * https://www.sqlite.org/fileformat2.html#walformat
 * https://www.sqlite.org/walformat.html
 */
async function validateWalBundle(bundle: Readonly<Bundle>): Promise<void> {
  const main = bundle[''];
  const wal = bundle['-wal'];
  const shm = bundle['-shm'];
  if (!main || !wal || bundle['-journal'])
    throw new Error('救援只正向支持已核WAL集合，其他辅助状态保留');
  const mainHeader = await withRawHandle(main, (handle) => readExact(handle, 32, 0));
  if (
    !mainHeader.subarray(0, 16).equals(Buffer.from('SQLite format 3\0')) ||
    mainHeader[18] !== 2 ||
    mainHeader[19] !== 2
  )
    throw new Error('救援WAL集合主文件头无效');
  const declaredPage = mainHeader.readUInt16BE(16);
  const mainPage = declaredPage === 1 ? 65536 : declaredPage;
  const walState = await withRawHandle(wal, async (handle) => {
    const header = await readExact(handle, 32, 0);
    const magic = header.readUInt32BE(0);
    const pageSize = header.readUInt32BE(8);
    const bigEndian = magic === 0x377f0683;
    if (
      ![0x377f0682, 0x377f0683].includes(magic) ||
      header.readUInt32BE(4) !== 3007000 ||
      pageSize < 512 ||
      pageSize > 65536 ||
      pageSize & (pageSize - 1) ||
      pageSize !== mainPage ||
      (wal.bytes - 32) % (24 + pageSize)
    )
      throw new Error('救援WAL格式或长度无效');
    let rolling = checksum(header.subarray(0, 24), bigEndian);
    if (rolling[0] !== header.readUInt32BE(24) || rolling[1] !== header.readUInt32BE(28))
      throw new Error('救援WAL头校验失败');
    let commitPages = 0;
    const frames = (wal.bytes - 32) / (24 + pageSize);
    for (let index = 0; index < frames; index++) {
      const frame = await readExact(handle, 24 + pageSize, 32 + index * (24 + pageSize));
      if (
        !frame.readUInt32BE(0) ||
        frame.readUInt32BE(0) === 0xffffffff ||
        frame.readUInt32BE(4) === 0xffffffff ||
        !frame.subarray(8, 16).equals(header.subarray(16, 24))
      )
        throw new Error('救援WAL帧盐值或页号无效');
      rolling = checksum(frame.subarray(0, 8), bigEndian, rolling);
      rolling = checksum(frame.subarray(24), bigEndian, rolling);
      if (rolling[0] !== frame.readUInt32BE(16) || rolling[1] !== frame.readUInt32BE(20))
        throw new Error('救援WAL帧校验失败');
      commitPages = frame.readUInt32BE(4);
    }
    if (frames && !commitPages) throw new Error('救援WAL未处于完整提交边界');
    return { header, frames, commitPages, rolling, pageSize, bigEndian };
  });
  if (shm)
    await withRawHandle(shm, async (handle) => {
      if (!shm.bytes || shm.bytes % 32768) throw new Error('救援SHM长度无效');
      const header = await readExact(handle, 136, 0);
      const bigEndian = endianness() === 'BE';
      const word = (offset: number) =>
        bigEndian ? header.readUInt32BE(offset) : header.readUInt32LE(offset);
      const short = (offset: number) =>
        bigEndian ? header.readUInt16BE(offset) : header.readUInt16LE(offset);
      const size = short(14) === 1 ? 65536 : short(14);
      const sum = checksum(header.subarray(0, 40), bigEndian);
      if (
        !header.subarray(0, 48).equals(header.subarray(48, 96)) ||
        word(0) !== 3007000 ||
        word(4) !== 0 ||
        header[12] !== 1 ||
        header[13] !== Number(walState.bigEndian) ||
        size !== walState.pageSize ||
        word(16) !== walState.frames ||
        (walState.frames && word(20) !== walState.commitPages) ||
        word(24) !== walState.rolling[0] ||
        word(28) !== walState.rolling[1] ||
        !header.subarray(32, 40).equals(walState.header.subarray(16, 24)) ||
        sum[0] !== word(40) ||
        sum[1] !== word(44) ||
        word(96) > walState.frames ||
        word(128) > walState.frames
      )
        throw new Error('救援SHM与已核WAL提交边界不符');
    });
}

/** 仅给已确认停机且持有数据目录独占权的可信救援调用；本函数不会安装或发布pending。 */
export async function prepareStandaloneSqliteRescueProbe({
  databaseFile,
  candidate,
  driver,
}: {
  databaseFile: string;
  candidate: string;
  driver: Driver;
}) {
  if (path.basename(databaseFile) !== 'business.sqlite')
    throw new Error('救援探测只接受固定业务库');
  const originalStat = await fileIdentity(databaseFile);
  const candidateStat = await fileIdentity(candidate);
  if (
    sameIdentity(originalStat, candidateStat) ||
    suffixes.some((suffix) => candidate === databaseFile + suffix) ||
    candidate === databaseFile + '.restore-pending'
  )
    throw new Error('救援候选与原件辅助路径重合');
  const validated = Object.freeze(await inspectStandaloneSqliteSnapshot(candidate, driver));
  if (!sameFile(candidateStat, await fileIdentity(candidate)))
    throw new Error('救援候选检查期间变化');
  const candidateProof = await readRaw(candidate, candidateStat);
  if (candidateProof.sha256 !== validated.sha256 || candidateProof.bytes !== validated.bytes)
    throw new Error('救援候选与严格准入摘要不符');
  const initial = await capture(databaseFile);
  if (!sameFile(originalStat, initial['']!)) throw new Error('救援原件准备前变化');
  if (Object.keys(initial).length === 1) {
    const single = await prepareStandaloneSqliteOpaqueRestore({ databaseFile, candidate, driver });
    const originalBundle = Object.freeze({ '': single.original });
    const singleDirectory = await directoryIdentity(single.directory);
    const protectionStat = await fileIdentity(single.protection.filename);
    async function guard() {
      if (!sameIdentity(singleDirectory, await directoryIdentity(single.directory)))
        throw new Error('救援原字节准备目录身份变化');
      await verifyBundle(databaseFile, originalBundle);
      if (
        JSON.stringify(await readRaw(single.protection.filename, protectionStat)) !==
        JSON.stringify(single.protection)
      )
        throw new Error('救援原字节保护件变化');
      if (
        JSON.stringify(await readRaw(candidate, candidateStat)) !== JSON.stringify(candidateProof)
      )
        throw new Error('救援候选变化');
    }
    await guard();
    return Object.freeze({
      ...single,
      route: 'single-file' as const,
      requiresHealthyCheckpoint: single.classification === 'healthy',
      originalBundle,
      guard,
    });
  }
  const parent = path.dirname(databaseFile);
  const parentStat = await directoryIdentity(parent);
  const directory = await fs.mkdtemp(path.join(parent, '.smartjxc-rescue-probe-'));
  const directoryStat = await directoryIdentity(directory);
  const protectionDirectory = path.join(directory, 'protection');
  const probeDirectory = path.join(directory, 'probe');
  await fs.mkdir(protectionDirectory, { mode: 0o700 });
  await fs.mkdir(probeDirectory, { mode: 0o700 });
  const protectionDirectoryStat = await directoryIdentity(protectionDirectory);
  const probeDirectoryStat = await directoryIdentity(probeDirectory);
  const originalBundle: Bundle = {};
  const protectionBundle: Bundle = {};
  const initialProbeBundle: Bundle = {};
  async function directories() {
    for (const [name, stat] of [
      [parent, parentStat],
      [directory, directoryStat],
      [protectionDirectory, protectionDirectoryStat],
      [probeDirectory, probeDirectoryStat],
    ] as const) {
      if (!sameIdentity(stat, await directoryIdentity(name)))
        throw new Error('救援独占目录身份变化');
    }
    await noPending(databaseFile);
  }
  for (const suffix of suffixes) {
    const stat = initial[suffix];
    if (!stat) continue;
    await directories();
    const copied = await copyRaw(
      databaseFile + suffix,
      stat,
      path.join(protectionDirectory, 'business.sqlite' + suffix),
    );
    originalBundle[suffix] = copied.source;
    protectionBundle[suffix] = copied.copied;
  }
  Object.freeze(originalBundle);
  Object.freeze(protectionBundle);
  await verifyBundle(databaseFile, originalBundle);
  for (const suffix of suffixes) {
    const protectedItem = protectionBundle[suffix];
    if (!protectedItem) continue;
    await directories();
    const copied = await copyRaw(
      protectedItem.filename,
      await fileIdentity(protectedItem.filename, suffix === ''),
      path.join(probeDirectory, 'business.sqlite' + suffix),
    );
    if (JSON.stringify(copied.source) !== JSON.stringify(protectedItem))
      throw new Error('救援保护bundle复制前变化');
    initialProbeBundle[suffix] = copied.copied;
  }
  async function guard() {
    await directories();
    await verifyBundle(databaseFile, originalBundle);
    await verifyBundle(path.join(protectionDirectory, 'business.sqlite'), protectionBundle);
    if (JSON.stringify(await readRaw(candidate, candidateStat)) !== JSON.stringify(candidateProof))
      throw new Error('救援候选变化');
    await directories();
  }
  await guard();
  const bytes = Buffer.from(
    JSON.stringify({
      format: 'smartjxc-rescue-bundle-v1',
      installationAllowed: false,
      candidate: validated,
      originalBundle,
      protectionBundle,
      initialProbeBundle,
    }) + '\n',
  );
  const manifestFile = path.join(directory, 'bundle.json');
  const manifest = await fs.open(manifestFile, 'wx', 0o600);
  let manifestStat: BigIntStats;
  try {
    const reserved = await manifest.stat({ bigint: true });
    await manifest.writeFile(bytes);
    await manifest.sync();
    manifestStat = await manifest.stat({ bigint: true });
    if (!sameIdentity(reserved, manifestStat)) throw new Error('救援清单写入期间身份变化');
  } finally {
    await manifest.close();
  }
  const manifestProof = await readRaw(manifestFile, manifestStat);
  if (
    manifestProof.sha256 !== createHash('sha256').update(bytes).digest('hex') ||
    manifestProof.bytes !== bytes.length
  )
    throw new Error('救援清单落盘摘要不符');
  await syncDirectory(protectionDirectory);
  await syncDirectory(probeDirectory);
  await syncDirectory(directory);
  await syncDirectory(parent);
  await guard();
  await validateWalBundle(initialProbeBundle);
  await guard();
  const probeFile = path.join(probeDirectory, 'business.sqlite');
  const database = await openStandaloneSqliteFile(probeFile, driver, 'open');
  await closeStandaloneSqliteFile(database);
  const inspected = await inspectClosedStandaloneSqliteFile(probeFile, driver);
  await guard();
  return Object.freeze({
    route: 'bundle' as const,
    classification: 'healthy' as const,
    requiresHealthyCheckpoint: true,
    installationAllowed: false,
    probeClosed: true,
    directory,
    candidate: validated,
    originalBundle,
    protectionBundle,
    initialProbeBundle: Object.freeze(initialProbeBundle),
    probe: Object.freeze(inspected),
    manifest: manifestProof,
    guard,
  });
}
