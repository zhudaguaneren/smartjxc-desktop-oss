import fs from 'node:fs';
import path from 'node:path';

type FileIdentity = { dev: bigint; ino: bigint };
type CloseResult = { ok: true } | { ok: false; error: unknown };

export type BackupFileCleanupResult =
  | { outcome: 'removed' }
  | {
      outcome: 'not-removed';
      reason: 'close-unconfirmed' | 'identity-unconfirmed' | 'cleanup-failed';
    };

export interface BackupFileArtifact {
  write(content: string): void;
  finish(): Readonly<{ size: number }>;
  verify(): void;
  /** 仅用于发布前失败；成功登记尝试可能已提交时，调用方须保留文件。 */
  discard(): Readonly<BackupFileCleanupResult>;
}

const stateFailure = () =>
  Object.assign(new Error('备份文件身份或状态无法确认，已停止操作'), {
    code: 'BACKUP_FILE_STATE_UNCONFIRMED',
  });

const identityOf = (stat: fs.BigIntStats): FileIdentity => ({ dev: stat.dev, ino: stat.ino });
const sameIdentity = (stat: fs.BigIntStats, identity: FileIdentity): boolean =>
  stat.dev === identity.dev && stat.ino === identity.ino;
const singleRegularFile = (stat: fs.BigIntStats): boolean =>
  stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1n;

function createExclusive(directory: string, filename: string): BackupFileArtifact {
  if (
    arguments.length !== 2 ||
    typeof directory !== 'string' ||
    !path.isAbsolute(directory) ||
    typeof filename !== 'string' ||
    !filename ||
    filename === '.' ||
    filename === '..' ||
    path.basename(filename) !== filename ||
    /[\\/\0:*?"<>|]/.test(filename)
  ) {
    throw stateFailure();
  }
  const directoryPath = path.resolve(directory);
  const directoryStat = fs.lstatSync(directoryPath, { bigint: true });
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) throw stateFailure();
  const directoryIdentity = identityOf(directoryStat);
  const physicalDirectory = fs.realpathSync(directoryPath);
  const filepath = path.join(physicalDirectory, filename);
  const verifyDirectory = () => {
    const current = fs.lstatSync(directoryPath, { bigint: true });
    if (
      !current.isDirectory() ||
      current.isSymbolicLink() ||
      !sameIdentity(current, directoryIdentity) ||
      fs.realpathSync(directoryPath) !== physicalDirectory
    )
      throw stateFailure();
  };
  verifyDirectory();
  // wx拒绝既有普通文件、硬链接或符号链接；写入只经本次成功创建的fd。
  const fd = fs.openSync(filepath, 'wx', 0o600);
  let identity: FileIdentity | undefined;
  let closeResult: CloseResult | undefined;
  let cleanupResult: Readonly<BackupFileCleanupResult> | undefined;
  let writeAttempted = false;
  let writeComplete = false;
  let finished: Readonly<{ size: number }> | undefined;

  const closeOnce = (): CloseResult => {
    if (closeResult !== undefined) return closeResult;
    // close抛错后fd可能已关闭，不得重试以免关闭已复用的其他描述符。
    closeResult = { ok: false, error: stateFailure() };
    try {
      fs.closeSync(fd);
      closeResult = { ok: true };
    } catch (error) {
      closeResult = { ok: false, error };
    }
    return closeResult;
  };
  const readPath = (size?: number): fs.BigIntStats => {
    verifyDirectory();
    const current = fs.lstatSync(filepath, { bigint: true });
    if (
      identity === undefined ||
      !singleRegularFile(current) ||
      !sameIdentity(current, identity) ||
      (size !== undefined && current.size !== BigInt(size))
    )
      throw stateFailure();
    return current;
  };
  const readDescriptor = (): fs.BigIntStats => {
    if (closeResult !== undefined) throw stateFailure();
    const current = fs.fstatSync(fd, { bigint: true });
    if (identity === undefined || !singleRegularFile(current) || !sameIdentity(current, identity)) {
      throw stateFailure();
    }
    return current;
  };
  const artifact: BackupFileArtifact = Object.freeze({
    write(content: string) {
      if (
        typeof content !== 'string' ||
        writeAttempted ||
        closeResult !== undefined ||
        cleanupResult !== undefined
      )
        throw stateFailure();
      readDescriptor();
      readPath();
      writeAttempted = true;
      fs.writeFileSync(fd, content, { encoding: 'utf8' });
      writeComplete = true;
    },
    finish() {
      if (cleanupResult !== undefined) throw stateFailure();
      if (finished !== undefined) {
        readPath(finished.size);
        return finished;
      }
      if (!writeComplete) throw stateFailure();
      const current = readDescriptor();
      if (current.size < 0n || current.size > BigInt(Number.MAX_SAFE_INTEGER)) throw stateFailure();
      const size = Number(current.size);
      readPath(size);
      const closed = closeOnce();
      if (!closed.ok) throw closed.error;
      readPath(size);
      finished = Object.freeze({ size });
      return finished;
    },
    verify() {
      if (finished === undefined || cleanupResult !== undefined) throw stateFailure();
      readPath(finished.size);
    },
    discard() {
      if (cleanupResult !== undefined) return cleanupResult;
      const retain = (
        reason: Extract<BackupFileCleanupResult, { outcome: 'not-removed' }>['reason'],
      ) => (cleanupResult = Object.freeze({ outcome: 'not-removed' as const, reason }));
      if (!closeOnce().ok) return retain('close-unconfirmed');
      try {
        readPath(finished?.size);
      } catch {
        return retain('identity-unconfirmed');
      }
      // 仅用于受控私有目录；本进程无await地检查后删除。
      // Node没有按inode条件unlink，不能据此声称消除了外部进程的TOCTOU。
      try {
        fs.unlinkSync(filepath);
      } catch {
        return retain('cleanup-failed');
      }
      cleanupResult = Object.freeze({ outcome: 'removed' });
      return cleanupResult;
    },
  });
  try {
    const initial = fs.fstatSync(fd, { bigint: true });
    if (!singleRegularFile(initial)) throw stateFailure();
    identity = identityOf(initial);
    readPath();
    return artifact;
  } catch (error) {
    artifact.discard();
    throw error;
  }
}

/** 文件描述符及其身份只保存在私有闭包中。 */
export const backupFileStorage = { createExclusive };
