import { createHash, randomUUID } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { prepareStandaloneSqliteOpaqueRestore } from './standaloneSqliteOpaqueRestore';
import {
  assertStandaloneSqliteSidecarsAbsent,
  inspectClosedStandaloneSqliteFile,
  stageStandaloneSqliteSnapshot,
} from './standaloneSqliteSnapshot';

type Input = Parameters<typeof prepareStandaloneSqliteOpaqueRestore>[0];
type Driver = Input['driver'];
type Identity = { dev: string; ino: string };
type Raw = { sha256: string; bytes: number; identity: Identity; mtimeNs: string; ctimeNs: string };
const stages = [
  'prepared',
  'original-parked',
  'installed',
  'trial-claimed',
  'rollback',
  'verified',
  'rolled_back',
  'aborted',
] as const;
const suffixes = ['-wal', '-shm', '-journal'] as const;
const moveKinds = [
  'park',
  'install',
  'failed-main',
  'restore-original',
  'rotation-create',
  'rotation-park',
  'discard-park-alias',
  'discard-stage-alias',
  'discard-rotation-alias',
  ...suffixes,
] as const;
type State = {
  formatVersion: 2;
  kind: 'opaque-original';
  databaseFile: string;
  stage: (typeof stages)[number];
  original: Raw;
  protection: Raw;
  staged: Raw;
  claim?: Raw;
  rotation?: Raw;
  failedMain?: Raw;
  confirmed?: Raw;
  sidecars?: { suffix: (typeof suffixes)[number]; proof: Raw }[];
  move?: { kind: (typeof moveKinds)[number]; proof: Raw; status: 'intent' | 'linked' };
};
type Task = {
  directory: string;
  directoryIdentity: Identity;
  parentIdentity: Identity;
  journal: string;
  journalProof: Raw;
  marker: string;
  owner: Raw;
  state: State;
};
const markerFor = (file: string) => file + '.restore-pending';
const identity = (s: BigIntStats): Identity => ({ dev: s.dev.toString(), ino: s.ino.toString() });
const sameIdentity = (a: Identity, b: Identity) => a.dev === b.dev && a.ino === b.ino;
const sameRaw = (a: Raw, b: Raw) =>
  sameIdentity(a.identity, b.identity) && a.bytes === b.bytes && a.sha256 === b.sha256;
const samePath = (a: string, b: string) =>
  process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
const fixed = (task: Task, name: string) => path.join(task.directory, name);
const rotationFor = (file: string) => path.join(path.dirname(file), '.desktop-session-rotation');

function canonical(file: string) {
  if (
    !path.isAbsolute(file) ||
    path.normalize(file) !== file ||
    Array.from(file).some(
      (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    throw new Error('原字节恢复路径无效');
}
async function realDirectory(directory: string) {
  canonical(directory);
  let current = directory;
  for (;;) {
    const stat = await fs.lstat(current, { bigint: true });
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('原字节恢复拒绝目录链接');
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  if (!samePath(await fs.realpath(directory), directory)) throw new Error('原字节恢复目录路径不符');
  return identity(await fs.lstat(directory, { bigint: true }));
}
async function absent(file: string) {
  try {
    await fs.lstat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  throw new Error('原字节恢复目标已存在，保留现场');
}
async function optionalStat(file: string) {
  try {
    return await fs.lstat(file, { bigint: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
async function syncDirectory(directory: string) {
  if (process.platform === 'win32') return;
  const handle = await fs.open(directory, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
async function raw(
  file: string,
  maxLinks = 1,
  allowEmpty = false,
  maxBytes = Number.MAX_SAFE_INTEGER,
): Promise<Raw> {
  canonical(file);
  await realDirectory(path.dirname(file));
  const before = await fs.lstat(file, { bigint: true });
  if (
    !before.isFile() ||
    before.nlink < 1n ||
    before.nlink > BigInt(maxLinks) ||
    before.size < (allowEmpty ? 0n : 1n) ||
    before.size > BigInt(maxBytes)
  )
    throw new Error('原字节恢复只接受已知普通文件');
  const handle = await fs.open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const opened = await handle.stat({ bigint: true });
    const same = (a: BigIntStats, b: BigIntStats) =>
      b.isFile() &&
      sameIdentity(identity(a), identity(b)) &&
      a.size === b.size &&
      a.nlink === b.nlink &&
      a.mtimeNs === b.mtimeNs &&
      a.ctimeNs === b.ctimeNs;
    if (!same(before, opened)) throw new Error('原字节恢复读取前身份变化');
    const hash = createHash('sha256');
    let total = 0n;
    for await (const chunk of handle.createReadStream({ autoClose: false })) {
      total += BigInt(chunk.length);
      if (total > before.size) throw new Error('原字节恢复文件在读取时增长');
      hash.update(chunk);
    }
    const after = await handle.stat({ bigint: true });
    if (!same(opened, after) || !same(after, await fs.lstat(file, { bigint: true })))
      throw new Error('原字节恢复读取期间变化');
    return {
      identity: identity(after),
      bytes: Number(after.size),
      sha256: hash.digest('hex'),
      mtimeNs: after.mtimeNs.toString(),
      ctimeNs: after.ctimeNs.toString(),
    };
  } finally {
    await handle.close();
  }
}
async function requireRaw(file: string, expected: Raw, maxLinks = 1, allowEmpty = false) {
  if (!sameRaw(await raw(file, maxLinks, allowEmpty, expected.bytes), expected))
    throw new Error('原字节恢复文件身份或内容未知，保留现场');
}
async function writeExclusive(file: string, contents: string): Promise<Raw> {
  await realDirectory(path.dirname(file));
  const handle = await fs.open(file, 'wx', 0o600);
  let reserved: Identity;
  try {
    reserved = identity(await handle.stat({ bigint: true }));
    await handle.writeFile(contents);
    await handle.sync();
  } finally {
    await handle.close();
  }
  const proof = await raw(file);
  if (
    !sameIdentity(proof.identity, reserved) ||
    proof.sha256 !== createHash('sha256').update(contents).digest('hex')
  )
    throw new Error('原字节恢复记录落盘不符');
  await syncDirectory(path.dirname(file));
  return proof;
}
async function readJson(file: string, maxLinks = 1) {
  const proof = await raw(file, maxLinks, false, 64 * 1024);
  if (proof.bytes > 64 * 1024) throw new Error('原字节恢复记录过大');
  const handle = await fs.open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  let bytes: Buffer;
  try {
    const before = await handle.stat({ bigint: true });
    const matches = (stat: BigIntStats) =>
      stat.isFile() &&
      sameIdentity(identity(stat), proof.identity) &&
      Number(stat.size) === proof.bytes &&
      stat.nlink >= 1n &&
      stat.nlink <= BigInt(maxLinks) &&
      stat.mtimeNs.toString() === proof.mtimeNs &&
      stat.ctimeNs.toString() === proof.ctimeNs;
    if (!matches(before)) throw new Error('原字节任务JSON读取句柄身份或元数据不符');
    bytes = Buffer.alloc(proof.bytes);
    let position = 0;
    while (position < bytes.length) {
      const read = await handle.read(bytes, position, bytes.length - position, position);
      if (!read.bytesRead) throw new Error('原字节任务JSON在读取时缩短');
      position += read.bytesRead;
    }
    const extra = await handle.read(Buffer.alloc(1), 0, 1, position);
    if (
      extra.bytesRead ||
      !matches(await handle.stat({ bigint: true })) ||
      createHash('sha256').update(bytes).digest('hex') !== proof.sha256
    )
      throw new Error('原字节任务JSON读取字节或元数据变化');
  } finally {
    await handle.close();
  }
  await requireRaw(file, proof, maxLinks);
  return { value: JSON.parse(bytes.toString('utf8')) as unknown, proof };
}
async function requireUnchangedRaw(file: string, expected: Raw) {
  const actual = await raw(file);
  if (
    !sameRaw(actual, expected) ||
    actual.mtimeNs !== expected.mtimeNs ||
    actual.ctimeNs !== expected.ctimeNs
  )
    throw new Error('原字节恢复输入身份、内容或元数据变化');
}
function isIdentity(value: unknown): value is Identity {
  const v = value as Identity | null;
  return (
    !!v &&
    typeof v.dev === 'string' &&
    /^\d+$/u.test(v.dev) &&
    typeof v.ino === 'string' &&
    /^\d+$/u.test(v.ino)
  );
}
function isRaw(value: unknown, empty = false): value is Raw {
  const v = value as Raw | null;
  return (
    !!v &&
    isIdentity(v.identity) &&
    typeof v.sha256 === 'string' &&
    /^[a-f0-9]{64}$/u.test(v.sha256) &&
    Number.isSafeInteger(v.bytes) &&
    v.bytes >= (empty ? 0 : 1) &&
    typeof v.mtimeNs === 'string' &&
    /^-?\d+$/u.test(v.mtimeNs) &&
    typeof v.ctimeNs === 'string' &&
    /^-?\d+$/u.test(v.ctimeNs)
  );
}
async function readTask(databaseFile: string): Promise<Task> {
  canonical(databaseFile);
  if (path.basename(databaseFile) !== 'business.sqlite')
    throw new Error('原字节恢复只接受固定业务库');
  const marker = markerFor(databaseFile);
  const m = await readJson(marker, 2);
  const owner = m.value as {
    formatVersion?: unknown;
    kind?: unknown;
    directory?: unknown;
    databaseFile?: unknown;
    directoryIdentity?: unknown;
    parentIdentity?: unknown;
  };
  if (
    owner.formatVersion !== 2 ||
    owner.kind !== 'opaque-original' ||
    owner.databaseFile !== databaseFile ||
    typeof owner.directory !== 'string' ||
    path.dirname(owner.directory) !== path.dirname(databaseFile) ||
    !path.basename(owner.directory).startsWith('.smartjxc-opaque-restore-') ||
    !isIdentity(owner.directoryIdentity) ||
    !isIdentity(owner.parentIdentity)
  )
    throw new Error('原字节恢复所有权记录无效');
  const directory = owner.directory;
  if (
    !sameIdentity(await realDirectory(directory), owner.directoryIdentity) ||
    !sameIdentity(await realDirectory(path.dirname(databaseFile)), owner.parentIdentity)
  )
    throw new Error('原字节恢复目录身份已变化');
  await requireRaw(path.join(directory, 'owner.json'), m.proof, 2);
  if (
    (await fs.lstat(marker, { bigint: true })).nlink !== 2n ||
    (await fs.lstat(path.join(directory, 'owner.json'), { bigint: true })).nlink !== 2n
  )
    throw new Error('原字节恢复所有权硬链接已变化');
  const journal = path.join(directory, 'task.json');
  const journalRecord = await readJson(journal);
  const state = journalRecord.value as State;
  if (
    state?.formatVersion !== 2 ||
    state.kind !== 'opaque-original' ||
    state.databaseFile !== databaseFile ||
    !stages.includes(state.stage) ||
    !isRaw(state.original) ||
    !isRaw(state.protection) ||
    !isRaw(state.staged) ||
    state.original.sha256 !== state.protection.sha256 ||
    state.original.bytes !== state.protection.bytes ||
    sameIdentity(state.original.identity, state.protection.identity) ||
    sameIdentity(state.original.identity, state.staged.identity) ||
    sameIdentity(state.protection.identity, state.staged.identity) ||
    (state.claim !== undefined && !isRaw(state.claim)) ||
    (state.rotation !== undefined && !isRaw(state.rotation)) ||
    (state.failedMain !== undefined &&
      (!isRaw(state.failedMain) ||
        !sameIdentity(state.failedMain.identity, state.staged.identity))) ||
    (state.confirmed !== undefined &&
      (!isRaw(state.confirmed) ||
        !sameIdentity(state.confirmed.identity, state.staged.identity))) ||
    (state.stage === 'verified' && !state.confirmed) ||
    (state.sidecars !== undefined &&
      (!Array.isArray(state.sidecars) ||
        state.sidecars.length > 3 ||
        state.sidecars.some(
          (s, i, all) =>
            !suffixes.includes(s.suffix) ||
            !isRaw(s.proof, true) ||
            all.findIndex((other) => other.suffix === s.suffix) !== i,
        ))) ||
    (state.move !== undefined &&
      (!moveKinds.includes(state.move.kind) ||
        !isRaw(state.move.proof, true) ||
        !['intent', 'linked'].includes(state.move.status)))
  )
    throw new Error('原字节恢复阶段或摘要无效');
  return {
    directory,
    directoryIdentity: owner.directoryIdentity,
    parentIdentity: owner.parentIdentity,
    journal,
    journalProof: journalRecord.proof,
    marker,
    owner: m.proof,
    state,
  };
}
async function guard(task: Task) {
  if (
    !sameIdentity(await realDirectory(task.directory), task.directoryIdentity) ||
    !sameIdentity(await realDirectory(path.dirname(task.state.databaseFile)), task.parentIdentity)
  )
    throw new Error('原字节恢复目录身份在操作前变化');
  await requireRaw(task.marker, task.owner, 2);
  await requireRaw(fixed(task, 'owner.json'), task.owner, 2);
  await requireRaw(task.journal, task.journalProof);
}
async function record(task: Task) {
  await guard(task);
  const before = task.journalProof;
  const temporary = fixed(task, randomUUID() + '.tmp');
  await writeExclusive(temporary, JSON.stringify(task.state) + '\n');
  await requireRaw(task.journal, before);
  await fs.rename(temporary, task.journal);
  await syncDirectory(task.directory);
  task.journalProof = await raw(task.journal);
}
async function release(task: Task) {
  await guard(task);
  await fs.unlink(task.marker);
  await syncDirectory(path.dirname(task.marker));
}
async function stage(task: Task, next: State['stage']) {
  task.state.stage = next;
  await record(task);
}

// link(CreateNew)+unlink 实现不覆盖目标的移名；两名称短暂共用已登记inode时只允许nlink=2。
// 每步意图先fsync。断在link与unlink之间也能由新进程按固定两路径收口。
async function move(
  task: Task,
  kind: (typeof moveKinds)[number],
  source: string,
  destination: string,
  proof: Raw,
  allowEmpty = false,
) {
  task.state.move = { kind, proof, status: 'intent' };
  await record(task);
  let from = await optionalStat(source);
  const to = await optionalStat(destination);
  if (!from && !to) throw new Error('原字节恢复移名两端均缺失');
  if (from) await requireRaw(source, proof, to ? 2 : 1, allowEmpty);
  if (to) await requireRaw(destination, proof, from ? 2 : 1, allowEmpty);
  if (from && !to) {
    await fs.link(source, destination);
    await syncDirectory(path.dirname(destination));
  }
  from = await optionalStat(source);
  if (from) {
    await requireRaw(source, proof, 2, allowEmpty);
    await requireRaw(destination, proof, 2, allowEmpty);
    if ((await fs.lstat(source, { bigint: true })).nlink !== 2n)
      throw new Error('原字节恢复移名链接数未知');
    task.state.move.status = 'linked';
    await record(task);
    await fs.unlink(source);
    await syncDirectory(path.dirname(source));
  }
  await requireRaw(destination, proof, 1, allowEmpty);
  delete task.state.move;
  await record(task);
}
async function removeAlias(
  task: Task,
  kind: (typeof moveKinds)[number],
  alias: string,
  kept: string,
  proof: Raw,
) {
  await requireRaw(alias, proof, 2);
  await requireRaw(kept, proof, 2);
  if ((await fs.lstat(alias, { bigint: true })).nlink !== 2n)
    throw new Error('原字节恢复别名链接数未知');
  task.state.move = { kind, proof, status: 'intent' };
  await record(task);
  await fs.unlink(alias);
  await syncDirectory(path.dirname(alias));
  await requireRaw(kept, proof);
  delete task.state.move;
  await record(task);
}
async function copyRaw(source: string, destination: string) {
  const before = await raw(source);
  const input = await fs.open(
    source,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  let output: fs.FileHandle | undefined;
  let reserved: Identity | undefined;
  try {
    const sourceStat = await input.stat({ bigint: true });
    if (
      !sameIdentity(identity(sourceStat), before.identity) ||
      sourceStat.nlink !== 1n ||
      Number(sourceStat.size) !== before.bytes
    )
      throw new Error('原字节复制前源身份变化');
    output = await fs.open(destination, 'wx', 0o600);
    reserved = identity(await output.stat({ bigint: true }));
    for await (const chunk of input.createReadStream({ autoClose: false }))
      await output.writeFile(chunk);
    await output.sync();
    const written = await output.stat({ bigint: true });
    if (!written.isFile() || written.nlink !== 1n || !sameIdentity(identity(written), reserved))
      throw new Error('原字节复制输出身份变化');
  } finally {
    await output?.close();
    await input.close();
  }
  await requireRaw(source, before);
  const copied = await raw(destination);
  if (
    !reserved ||
    !sameIdentity(copied.identity, reserved) ||
    before.sha256 !== copied.sha256 ||
    before.bytes !== copied.bytes ||
    sameIdentity(before.identity, copied.identity)
  )
    throw new Error('原字节恢复保护复制不符');
  await syncDirectory(path.dirname(destination));
  return copied;
}
async function validateOriginal(task: Task) {
  await requireRaw(fixed(task, 'protection.opaque'), task.state.protection);
  const active = await optionalStat(task.state.databaseFile);
  const parked = await optionalStat(fixed(task, 'original.opaque'));
  const originalActive = active && sameIdentity(identity(active), task.state.original.identity);
  if (parked)
    await requireRaw(fixed(task, 'original.opaque'), task.state.original, originalActive ? 2 : 1);
  if (originalActive)
    await requireRaw(task.state.databaseFile, task.state.original, parked ? 2 : 1);
  if (!parked && !originalActive) throw new Error('原字节恢复原件身份未知或缺失');
  if (active && !originalActive && !sameIdentity(identity(active), task.state.staged.identity))
    throw new Error('原字节恢复活动文件身份未知');
  return { active, parked, originalActive: !!originalActive };
}
async function parkRotation(task: Task) {
  const rotation = rotationFor(task.state.databaseFile);
  const active = await optionalStat(rotation);
  const failed = fixed(task, 'failed-rotation');
  const failedStat = await optionalStat(failed);
  if (!task.state.rotation) {
    if (active || failedStat) throw new Error('原字节恢复会话标记归属未知');
    return;
  }
  const ready = fixed(task, 'rotation.ready');
  const readyStat = await optionalStat(ready);
  if (active) {
    await requireRaw(rotation, task.state.rotation, readyStat ? 2 : failedStat ? 2 : 1);
    if (readyStat)
      await removeAlias(task, 'discard-rotation-alias', ready, rotation, task.state.rotation);
    await move(task, 'rotation-park', rotation, failed, task.state.rotation);
  } else if (failedStat) await requireRaw(failed, task.state.rotation);
  else if (readyStat) await requireRaw(ready, task.state.rotation);
  else throw new Error('原字节恢复已登记会话标记缺失');
}
async function validateSidecars(task: Task) {
  for (const suffix of suffixes) {
    const active = task.state.databaseFile + suffix;
    const failed = fixed(task, 'failed' + suffix);
    const a = await optionalStat(active);
    const b = await optionalStat(failed);
    const entry = task.state.sidecars?.find((s) => s.suffix === suffix);
    if ((a || b) && !entry) throw new Error('原字节恢复试启动侧车未登记，保留待处理任务');
    if (entry) {
      if (!a && !b) throw new Error('原字节恢复已登记侧车缺失');
      if (a) await requireRaw(active, entry.proof, b ? 2 : 1, true);
      if (b) await requireRaw(failed, entry.proof, a ? 2 : 1, true);
    }
  }
}
async function rollbackTask(task: Task): Promise<'aborted' | 'rolled_back'> {
  const before = await validateOriginal(task);
  await validateSidecars(task);
  const terminal = before.originalActive && !task.state.failedMain ? 'aborted' : 'rolled_back';
  await parkRotation(task);
  await stage(task, 'rollback');
  for (const entry of task.state.sidecars ?? [])
    await move(
      task,
      entry.suffix,
      task.state.databaseFile + entry.suffix,
      fixed(task, 'failed' + entry.suffix),
      entry.proof,
      true,
    );
  const current = await validateOriginal(task);
  if (current.active && !current.originalActive) {
    const sourceAlias = fixed(task, 'staged.sqlite');
    if (await optionalStat(sourceAlias)) {
      const actual = await raw(task.state.databaseFile, 2);
      await removeAlias(task, 'discard-stage-alias', sourceAlias, task.state.databaseFile, actual);
    }
    const failed = await optionalStat(fixed(task, 'failed-main.sqlite'));
    if (failed && !task.state.failedMain) throw new Error('原字节恢复失败件归属未知');
    const actual = await raw(task.state.databaseFile, failed ? 2 : 1);
    if (failed) await requireRaw(fixed(task, 'failed-main.sqlite'), task.state.failedMain!, 2);
    if (task.state.failedMain && !sameRaw(task.state.failedMain, actual))
      throw new Error('原字节恢复失败件在保全前变化');
    task.state.failedMain = actual;
    await record(task);
    await move(
      task,
      'failed-main',
      task.state.databaseFile,
      fixed(task, 'failed-main.sqlite'),
      actual,
    );
  } else if (await optionalStat(fixed(task, 'failed-main.sqlite'))) {
    if (!task.state.failedMain) throw new Error('原字节恢复失败件归属未知');
    await requireRaw(fixed(task, 'failed-main.sqlite'), task.state.failedMain);
  }
  const original = await validateOriginal(task);
  if (original.originalActive && original.parked)
    await removeAlias(
      task,
      'discard-park-alias',
      fixed(task, 'original.opaque'),
      task.state.databaseFile,
      task.state.original,
    );
  else if (!original.originalActive)
    await move(
      task,
      'restore-original',
      fixed(task, 'original.opaque'),
      task.state.databaseFile,
      task.state.original,
    );
  await assertStandaloneSqliteSidecarsAbsent(task.state.databaseFile);
  await requireRaw(task.state.databaseFile, task.state.original);
  await stage(task, terminal);
  await release(task);
  return terminal;
}

/** 仅供持有应用独占权且已确认API停机的可信桌面宿主；不接受原件侧车。 */
export async function installStandaloneSqliteOpaqueSnapshotOffline(input: Input) {
  await absent(rotationFor(input.databaseFile));
  const candidateBefore = await raw(input.candidate);
  const prepared = await prepareStandaloneSqliteOpaqueRestore(input);
  await requireUnchangedRaw(input.candidate, candidateBefore);
  await requireUnchangedRaw(prepared.protection.filename, prepared.protection);
  if (prepared.classification !== 'opaque-corrupt') throw new Error('健康原件必须使用原v1恢复路径');
  const parent = path.dirname(input.databaseFile);
  const staged = await stageStandaloneSqliteSnapshot(input.candidate, parent, input.driver);
  await requireUnchangedRaw(input.candidate, candidateBefore);
  if (
    staged.source.sha256 !== prepared.candidate.sha256 ||
    staged.source.bytes !== prepared.candidate.bytes ||
    staged.source.sha256 !== candidateBefore.sha256 ||
    staged.source.bytes !== candidateBefore.bytes
  )
    throw new Error('原字节恢复候选在准备与stage之间变化');
  await requireUnchangedRaw(prepared.protection.filename, prepared.protection);
  const directory = await fs.mkdtemp(path.join(parent, '.smartjxc-opaque-restore-'));
  const protection = await copyRaw(
    prepared.protection.filename,
    path.join(directory, 'protection.opaque'),
  );
  await requireUnchangedRaw(prepared.protection.filename, prepared.protection);
  const stagedProof = await copyRaw(staged.staged.filename, path.join(directory, 'staged.sqlite'));
  const original = await raw(input.databaseFile);
  if (
    !sameRaw(original, prepared.original) ||
    protection.sha256 !== original.sha256 ||
    protection.bytes !== original.bytes
  )
    throw new Error('原字节恢复准备后原件变化');
  const state: State = {
    formatVersion: 2,
    kind: 'opaque-original',
    databaseFile: input.databaseFile,
    stage: 'prepared',
    original,
    protection,
    staged: stagedProof,
  };
  const journal = path.join(directory, 'task.json');
  const journalProof = await writeExclusive(journal, JSON.stringify(state) + '\n');
  const directoryIdentity = await realDirectory(directory);
  const parentIdentity = await realDirectory(parent);
  const owner = await writeExclusive(
    path.join(directory, 'owner.json'),
    JSON.stringify({
      formatVersion: 2,
      kind: 'opaque-original',
      directory,
      databaseFile: input.databaseFile,
      directoryIdentity,
      parentIdentity,
    }) + '\n',
  );
  const marker = markerFor(input.databaseFile);
  await fs.link(path.join(directory, 'owner.json'), marker);
  await syncDirectory(parent);
  const task: Task = {
    directory,
    directoryIdentity,
    parentIdentity,
    journal,
    journalProof,
    marker,
    owner,
    state,
  };
  await requireRaw(input.databaseFile, original);
  await requireRaw(path.join(directory, 'protection.opaque'), protection);
  await assertStandaloneSqliteSidecarsAbsent(input.databaseFile);
  await absent(rotationFor(input.databaseFile));
  await requireUnchangedRaw(input.candidate, candidateBefore);
  await requireUnchangedRaw(prepared.protection.filename, prepared.protection);
  await move(task, 'park', input.databaseFile, fixed(task, 'original.opaque'), original);
  await stage(task, 'original-parked');
  await move(task, 'install', fixed(task, 'staged.sqlite'), input.databaseFile, stagedProof);
  await stage(task, 'installed');
  let settling = false;
  async function current() {
    if (settling) throw new Error('原字节恢复已进入结算');
    const loaded = await readTask(input.databaseFile);
    if (
      loaded.directory !== directory ||
      !['installed', 'trial-claimed'].includes(loaded.state.stage)
    )
      throw new Error('原字节恢复任务不在试启动阶段');
    return loaded;
  }
  return {
    kind: 'opaque-original' as const,
    directory,
    journal,
    async createSessionRotation() {
      const loaded = await current();
      if (!loaded.state.claim || loaded.state.rotation)
        throw new Error('原字节恢复会话轮换阶段无效');
      await requireRaw(fixed(loaded, 'trial.claim'), loaded.state.claim);
      await absent(rotationFor(input.databaseFile));
      loaded.state.rotation = await writeExclusive(fixed(loaded, 'rotation.ready'), 'rotate-v1');
      await record(loaded);
      await move(
        loaded,
        'rotation-create',
        fixed(loaded, 'rotation.ready'),
        rotationFor(input.databaseFile),
        loaded.state.rotation,
      );
    },
    async confirm() {
      const loaded = await current();
      if (!loaded.state.claim || !loaded.state.rotation)
        throw new Error('原字节恢复未确认试启动或会话轮换');
      await requireRaw(fixed(loaded, 'trial.claim'), loaded.state.claim);
      await requireRaw(rotationFor(input.databaseFile), loaded.state.rotation);
      const actual = await validateOriginal(loaded);
      if (actual.originalActive || !actual.active) throw new Error('原字节恢复替换件未安装');
      await assertStandaloneSqliteSidecarsAbsent(input.databaseFile);
      loaded.state.confirmed = await raw(input.databaseFile);
      if (!sameIdentity(loaded.state.confirmed.identity, loaded.state.staged.identity))
        throw new Error('原字节恢复确认时替换件身份变化');
      settling = true;
      await stage(loaded, 'verified');
      await release(loaded);
    },
    async rollback() {
      const loaded = await current();
      settling = true;
      return rollbackTask(loaded);
    },
  };
}

export async function isStandaloneSqliteOpaqueRestorePending(
  databaseFile: string,
): Promise<boolean> {
  if (!(await optionalStat(markerFor(databaseFile)))) return false;
  const owner = (await readJson(markerFor(databaseFile), 2)).value as { formatVersion?: unknown };
  if (owner.formatVersion === 1) return false;
  await readTask(databaseFile);
  return true;
}

export async function claimStandaloneSqliteOpaqueRestoreTrial(
  databaseFile: string,
  journal: string,
  driver: Driver,
): Promise<void> {
  const task = await readTask(databaseFile);
  if (journal !== task.journal || task.state.stage !== 'installed')
    throw new Error('原字节恢复试启动阶段无效');
  const actual = await validateOriginal(task);
  if (!actual.active || actual.originalActive) throw new Error('原字节恢复试启动替换件身份无效');
  await requireRaw(databaseFile, task.state.staged);
  task.state.claim = await writeExclusive(
    fixed(task, 'trial.claim'),
    JSON.stringify({ formatVersion: 2, kind: 'opaque-original' }) + '\n',
  );
  const valid = await inspectClosedStandaloneSqliteFile(databaseFile, driver);
  if (valid.sha256 !== task.state.staged.sha256 || valid.bytes !== task.state.staged.bytes)
    throw new Error('原字节恢复试启动替换件内容不符');
  await stage(task, 'trial-claimed');
}

/** 可信宿主确认试启动已关闭后登记；崩溃前未登记的任意侧车绝不推断来源。 */
export async function registerStandaloneSqliteOpaqueTrialSidecars(
  databaseFile: string,
  journal: string,
): Promise<void> {
  const task = await readTask(databaseFile);
  if (
    task.journal !== journal ||
    !['installed', 'trial-claimed'].includes(task.state.stage) ||
    task.state.sidecars !== undefined
  )
    throw new Error('原字节恢复侧车登记阶段无效');
  const active = await validateOriginal(task);
  if (!active.active || active.originalActive) throw new Error('原字节恢复侧车缺少已知替换件');
  const rows: NonNullable<State['sidecars']> = [];
  for (const suffix of suffixes)
    if (await optionalStat(databaseFile + suffix))
      rows.push({ suffix, proof: await raw(databaseFile + suffix, 1, true) });
  task.state.sidecars = rows;
  await validateSidecars(task);
  await record(task);
}

/** 原件永不SQLite-open。confirm前须确认试启动已关闭；未知身份/侧车/保护件变化保留pending。 */
export async function recoverInterruptedStandaloneSqliteOpaqueRestoreOffline(
  databaseFile: string,
): Promise<'idle' | 'aborted' | 'rolled_back' | 'verified'> {
  if (!(await optionalStat(markerFor(databaseFile)))) return 'idle';
  const task = await readTask(databaseFile);
  if (task.state.stage === 'verified') {
    const active = await validateOriginal(task);
    if (!active.active || active.originalActive || !task.state.claim || !task.state.rotation)
      throw new Error('原字节恢复已验证状态不符');
    await assertStandaloneSqliteSidecarsAbsent(databaseFile);
    if (!task.state.confirmed) throw new Error('原字节恢复缺少确认时摘要');
    await requireRaw(databaseFile, task.state.confirmed);
    await requireRaw(rotationFor(databaseFile), task.state.rotation);
    await release(task);
    return 'verified';
  }
  return rollbackTask(task);
}
