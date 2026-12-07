import { randomUUID } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { link, lstat, mkdtemp, open, realpath, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  claimStandaloneSqliteOpaqueRestoreTrial,
  isStandaloneSqliteOpaqueRestorePending,
  recoverInterruptedStandaloneSqliteOpaqueRestoreOffline,
} from './standaloneSqliteOpaqueInstall';
import {
  assertStandaloneSqliteSidecarsAbsent,
  copyClosedStandaloneSqliteFile,
  createStandaloneSqliteSnapshot,
  inspectClosedStandaloneSqliteFile,
  stageStandaloneSqliteSnapshot,
} from './standaloneSqliteSnapshot';

type Driver = Parameters<typeof stageStandaloneSqliteSnapshot>[2];
type Proof = Awaited<ReturnType<typeof inspectClosedStandaloneSqliteFile>>;
type FileIdentity = { dev: string; ino: string };
const stages = [
  'prepared',
  'protected',
  'installed',
  'verified',
  'rolled_back',
  'aborted',
] as const;
type State = {
  formatVersion: 1;
  databaseFile: string;
  stage: (typeof stages)[number];
  candidate: Proof;
  staged: Proof;
  previous?: Proof;
  installedIdentity?: FileIdentity;
  original?: Proof;
  protection?: Proof;
  failed?: Proof;
};

export const standaloneSqliteRestoreMarker = (filename: string) => filename + '.restore-pending';
let trial = false;
export const isStandaloneSqliteRestoreTrial = () => trial;

export async function assertStandaloneSqliteRestoreIdle(filename: string): Promise<void> {
  try {
    await lstat(standaloneSqliteRestoreMarker(filename));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  throw new Error('SQLite 存在未完成的物理恢复任务');
}

async function syncDirectory(directory: string): Promise<void> {
  if (process.platform === 'win32') return;
  const handle = await open(directory, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function writeSynced(filename: string, contents: unknown): Promise<void> {
  const handle = await open(filename, 'wx', 0o600);
  try {
    await handle.writeFile(JSON.stringify(contents) + '\n', 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

const sameBytes = (left: Proof, right: Proof) =>
  left.sha256 === right.sha256 && left.bytes === right.bytes;

function requireSameBytes(left: Proof, right: Proof) {
  if (!sameBytes(left, right)) {
    throw new Error('SQLite 物理恢复文件与已记录摘要不一致');
  }
}

async function readTaskRecord(filename: string): Promise<unknown> {
  const handle = await open(
    filename,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 1 || stat.size > 16 * 1024) {
      throw new Error('SQLite 物理恢复任务文件无效');
    }
    return JSON.parse(await handle.readFile('utf8'));
  } finally {
    await handle.close();
  }
}

const fileIdentity = ({ dev, ino }: BigIntStats): FileIdentity => ({
  dev: dev.toString(),
  ino: ino.toString(),
});

function isInstalledFile(file: BigIntStats, expected: FileIdentity | undefined): boolean {
  return (
    expected !== undefined &&
    file.isFile() &&
    file.nlink === 1n &&
    file.dev.toString() === expected.dev &&
    file.ino.toString() === expected.ino
  );
}

function isProof(proof: unknown): proof is Proof {
  const candidate = proof as Partial<Proof> | null;
  return Boolean(
    candidate &&
    typeof candidate.filename === 'string' &&
    path.isAbsolute(candidate.filename) &&
    typeof candidate.sha256 === 'string' &&
    /^[0-9a-f]{64}$/u.test(candidate.sha256) &&
    Number.isSafeInteger(candidate.bytes) &&
    Number(candidate.bytes) > 0,
  );
}

async function readOwnedTask(databaseFile: string) {
  const marker = standaloneSqliteRestoreMarker(databaseFile);
  const markerStat = await lstat(marker, { bigint: true });
  const owner = (await readTaskRecord(marker)) as { formatVersion?: unknown; directory?: unknown };
  if (
    !markerStat.isFile() ||
    owner?.formatVersion !== 1 ||
    typeof owner.directory !== 'string' ||
    path.dirname(owner.directory) !== path.dirname(databaseFile) ||
    !path.basename(owner.directory).startsWith('.smartjxc-restore-') ||
    (await realpath(owner.directory)) !== owner.directory
  ) {
    throw new Error('SQLite 物理恢复任务所有权不匹配');
  }
  const directory = owner.directory;
  const ownerStat = await lstat(path.join(directory, 'owner.json'), { bigint: true });
  if (!ownerStat.isFile() || ownerStat.dev !== markerStat.dev || ownerStat.ino !== markerStat.ino) {
    throw new Error('SQLite 物理恢复待处理标记已变化');
  }
  const journal = path.join(directory, 'task.json');
  const state = (await readTaskRecord(journal)) as State;
  if (
    state?.formatVersion !== 1 ||
    !stages.includes(state.stage) ||
    state.databaseFile !== databaseFile ||
    !isProof(state.staged) ||
    (state.previous !== undefined && !isProof(state.previous)) ||
    (state.original !== undefined && !isProof(state.original))
  ) {
    throw new Error('SQLite 物理恢复任务阶段或摘要无效');
  }
  return { directory, journal, marker, state };
}

async function record(directory: string, state: State, stage: State['stage']) {
  const temporary = path.join(directory, randomUUID() + '.tmp');
  await writeSynced(temporary, { ...state, stage });
  await rename(temporary, path.join(directory, 'task.json'));
  await syncDirectory(directory);
  state.stage = stage;
}

async function releaseMarker(marker: string) {
  await unlink(marker);
  await syncDirectory(path.dirname(marker));
}

/** 只允许可信启动方对本次已安装的替换件申请一次只读就绪试启动。 */
export async function claimStandaloneSqliteRestoreTrial(
  databaseFile: string,
  journal: string,
  driver: Driver,
): Promise<void> {
  if (await isStandaloneSqliteOpaqueRestorePending(databaseFile)) {
    if (trial) throw new Error('SQLite 物理恢复试启动已申请');
    await claimStandaloneSqliteOpaqueRestoreTrial(databaseFile, journal, driver);
    trial = true;
    return;
  }
  const task = await readOwnedTask(databaseFile);
  const { directory, state } = task;
  if (trial || journal !== task.journal || state.stage !== 'installed') {
    throw new Error('SQLite 物理恢复试启动任务或阶段不匹配');
  }
  await writeSynced(path.join(directory, 'trial.claim'), { formatVersion: 1 });
  await syncDirectory(directory);
  requireSameBytes(state.staged, await inspectClosedStandaloneSqliteFile(databaseFile, driver));
  trial = true;
}

async function restorePreviousFile(directory: string, state: State, driver: Driver) {
  const { databaseFile, original } = state;
  const originalFile = path.join(directory, 'original.sqlite');
  if (!original || original.filename !== originalFile) {
    throw new Error('SQLite 物理恢复缺少已核验的原库副本');
  }
  if (state.previous) requireSameBytes(state.previous, original);
  requireSameBytes(original, await inspectClosedStandaloneSqliteFile(originalFile, driver));
  const replacement = path.join(directory, 'rollback-' + randomUUID() + '.sqlite');
  requireSameBytes(original, await copyClosedStandaloneSqliteFile(originalFile, replacement));
  requireSameBytes(original, await inspectClosedStandaloneSqliteFile(replacement, driver));
  const failed = path.join(directory, 'failed-' + randomUUID() + '.sqlite');
  const copied = await copyClosedStandaloneSqliteFile(databaseFile, failed);
  state.failed = { ...copied, filename: failed };
  await record(directory, state, state.stage);
  await rename(replacement, databaseFile);
  await syncDirectory(path.dirname(databaseFile));
  await syncDirectory(directory);
  requireSameBytes(original, await inspectClosedStandaloneSqliteFile(databaseFile, driver));
}

/**
 * 仅供已持有应用独占权、确认服务停止的可信进程。试启动和发布由调用者负责。
 * 一旦写入待处理标记，任何未知结果保留标记及所有文件，交给恢复入口。
 */
export async function installStandaloneSqliteSnapshotOffline({
  databaseFile,
  candidate,
  driver,
}: {
  databaseFile: string;
  candidate: string;
  driver: Driver;
}) {
  const parent = path.dirname(databaseFile);
  await assertStandaloneSqliteRestoreIdle(databaseFile);
  const previous = await inspectClosedStandaloneSqliteFile(databaseFile, driver);
  const prepared = await stageStandaloneSqliteSnapshot(candidate, parent, driver);
  const directory = await mkdtemp(path.join(parent, '.smartjxc-restore-'));
  const journal = path.join(directory, 'task.json');
  const marker = standaloneSqliteRestoreMarker(databaseFile);
  const state: State = {
    formatVersion: 1,
    databaseFile,
    stage: 'prepared',
    candidate: prepared.source,
    staged: prepared.staged,
    previous,
  };
  await record(directory, state, 'prepared');
  const owner = path.join(directory, 'owner.json');
  await writeSynced(owner, { formatVersion: 1, directory });
  await syncDirectory(directory);
  await link(owner, marker);
  await syncDirectory(parent);

  const protection = await createStandaloneSqliteSnapshot(databaseFile, directory, driver);
  await syncDirectory(path.dirname(protection.filename));
  const original = path.join(directory, 'original.sqlite');
  requireSameBytes(previous, await copyClosedStandaloneSqliteFile(databaseFile, original));
  state.original = await inspectClosedStandaloneSqliteFile(original, driver);
  requireSameBytes(previous, state.original);
  state.protection = protection;
  await syncDirectory(path.dirname(prepared.staged.filename));

  requireSameBytes(previous, await inspectClosedStandaloneSqliteFile(databaseFile, driver));
  requireSameBytes(
    prepared.staged,
    await inspectClosedStandaloneSqliteFile(prepared.staged.filename, driver),
  );
  const installed = fileIdentity(await lstat(prepared.staged.filename, { bigint: true }));
  state.installedIdentity = installed;
  await record(directory, state, 'protected');
  await rename(prepared.staged.filename, databaseFile);
  await syncDirectory(parent);
  await syncDirectory(path.dirname(prepared.staged.filename));
  requireSameBytes(prepared.staged, await inspectClosedStandaloneSqliteFile(databaseFile, driver));
  await record(directory, state, 'installed');

  let settling = false;
  async function settle(stage: 'verified' | 'rolled_back', work: () => Promise<void>) {
    if (settling || state.stage !== 'installed') {
      throw new Error('SQLite 物理恢复任务已进入终态或正在结算');
    }
    settling = true;
    try {
      const active = await lstat(databaseFile, { bigint: true });
      if (!isInstalledFile(active, installed)) {
        throw new Error('SQLite 物理恢复替换件的文件身份已变化');
      }
      await work();
      await record(directory, state, stage);
      await releaseMarker(marker);
    } finally {
      settling = false;
    }
  }
  return Object.freeze({
    journal,
    /** 仅在本次替换件的实际 API 完成就绪检查后确认。 */
    confirm: () => settle('verified', async () => {}),
    /** 再次确认试启动服务已停机后，保全失败件并逐字节还原。 */
    rollback: () => settle('rolled_back', () => restorePreviousFile(directory, state, driver)),
  });
}

/** 可信宿主确认没有活跃 API 后，按实际文件和任务阶段处理上次中断。 */
export async function recoverInterruptedStandaloneSqliteRestoreOffline(
  databaseFile: string,
  driver: Driver,
): Promise<'idle' | 'aborted' | 'rolled_back' | 'verified'> {
  const marker = standaloneSqliteRestoreMarker(databaseFile);
  try {
    await lstat(marker);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'idle';
    throw error;
  }
  if (await isStandaloneSqliteOpaqueRestorePending(databaseFile)) {
    return recoverInterruptedStandaloneSqliteOpaqueRestoreOffline(databaseFile);
  }
  const { directory, state } = await readOwnedTask(databaseFile);
  await assertStandaloneSqliteSidecarsAbsent(databaseFile);
  const active = await lstat(databaseFile, { bigint: true });
  const knownReplacement = isInstalledFile(active, state.installedIdentity);
  const actual = await inspectClosedStandaloneSqliteFile(databaseFile, driver).catch((error) => {
    if (!knownReplacement || !['protected', 'installed'].includes(state.stage)) throw error;
    return undefined;
  });
  const previous = state.previous ?? state.original;
  let terminal: 'aborted' | 'rolled_back' | 'verified';
  if (state.stage === 'verified') {
    if (!actual) throw new Error('SQLite 已验证的替换件不可读取');
    requireSameBytes(state.staged, actual);
    terminal = 'verified';
  } else if (state.stage === 'prepared' || state.stage === 'aborted') {
    if (!actual) throw new Error('SQLite 物理恢复原库不可读取');
    if (previous) requireSameBytes(previous, actual);
    terminal = 'aborted';
  } else if (actual && previous && sameBytes(previous, actual)) {
    terminal = 'rolled_back';
  } else if (
    state.stage !== 'rolled_back' &&
    (knownReplacement || (actual && sameBytes(state.staged, actual)))
  ) {
    await restorePreviousFile(directory, state, driver);
    terminal = 'rolled_back';
  } else {
    throw new Error('SQLite 物理恢复活动文件身份未知，保留待处理任务');
  }
  await record(directory, state, terminal);
  await releaseMarker(marker);
  return terminal;
}
