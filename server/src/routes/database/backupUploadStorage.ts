import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import type { StorageEngine } from 'multer';
import type { Request } from 'express';

const uploadOwnership = Symbol('backupUploadOwnership');

type UploadOwnership = {
  path: string;
  output: fs.WriteStream;
  closed: Promise<void>;
  created: boolean;
  removal?: Promise<void>;
};

type OwnedUpload = Express.Multer.File & { [uploadOwnership]?: UploadOwnership };

// Multer 会复制文件对象；Symbol 随对象复制，清理状态仍由同一个上传持有。
export const removeOwnedBackupUpload = async (file: Express.Multer.File): Promise<void> => {
  const ownership = (file as OwnedUpload)[uploadOwnership];
  if (!ownership) return;
  if (!ownership.removal) {
    ownership.removal = (async () => {
      ownership.output.destroy();
      await ownership.closed;
      // wx 在 EEXIST 等打开失败时没有创建文件，因此绝不能删除该路径。
      if (!ownership.created) return;
      try {
        await fs.promises.unlink(ownership.path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      ownership.created = false;
    })();
  }
  await ownership.removal;
};

export type BackupUploadWorkOwner = (req: Request, kind: 'operation' | 'cleanup') => () => void;

/** 可信owner的finish须同步且不抛错；不观察callback返回的任意Promise。 */
const runOwnedStorageCall = <Args extends unknown[]>(
  owner: BackupUploadWorkOwner,
  req: Request,
  file: OwnedUpload,
  kind: 'operation' | 'cleanup',
  callback: (...args: Args) => unknown,
  run: (done: (...args: Args) => unknown) => unknown,
): unknown => {
  // 必须在调用原存储实现之前取得租约，创建/写入/删除均不能先于登记。
  const finishOwner = owner(req, kind);
  if (typeof finishOwner !== 'function') throw new Error('上传工作owner未提供有效租约');
  let released = false;
  let completionStarted = false;
  let callbackFailed = false;
  const release = () => {
    if (released) return;
    released = true;
    finishOwner();
  };
  const complete = (failed: boolean) => {
    callbackFailed ||= failed;
    if (completionStarted) return;
    completionStarted = true;
    const afterClose = () => {
      // 已知callback抛错的原异常仍走原调用栈/原Promise链；只给既有fatal渠道事件机会。
      // 不主动标fatal，显式捕获的同步异常不会被改成未处理拒绝。
      if (callbackFailed) setImmediate(release);
      else release();
    };
    const ownership = file[uploadOwnership];
    if (ownership) void ownership.closed.then(afterClose);
    else afterClose();
  };
  const done = function (this: unknown, ...args: Args) {
    let failed = false;
    try {
      // 不去重原callback/next；回调可先登记下一清理工作，再结束本次存储租约。
      return Reflect.apply(callback, this, args);
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      complete(failed);
    }
  };
  try {
    return run(done);
  } catch (error) {
    // 同步构造/调用异常仍原样抛出，不替换为callback，也不擅改原文件清理策略。
    complete(true);
    throw error;
  }
};

export const createBackupUploadStorage = (
  destination: string,
  getFilename: (originalName: string) => string,
  workOwner?: BackupUploadWorkOwner,
): StorageEngine => {
  const storage: StorageEngine = {
    _handleFile(_req, file: OwnedUpload, callback) {
      let filename: string;
      try {
        filename = getFilename(file.originalname);
        if (
          filename === '.' ||
          filename === '..' ||
          path.basename(filename) !== filename ||
          filename.includes('\\')
        ) {
          throw new Error('备份文件名无效');
        }
      } catch (error) {
        callback(error);
        return;
      }
      const filepath = path.join(destination, filename);
      const output = fs.createWriteStream(filepath, { flags: 'wx', mode: 0o600 });
      const ownership: UploadOwnership = {
        path: filepath,
        output,
        closed: new Promise<void>((resolve) => output.once('close', resolve)),
        created: false,
      };
      file[uploadOwnership] = ownership;
      // 提前登记候选路径，让 Multer 在打开尚未完成时中断也会等待写流关闭。
      // 路径本身不授予删除权，必须收到排他创建成功的 open 事件。
      file.path = filepath;
      output.once('open', () => {
        ownership.created = true;
      });
      pipeline(file.stream, output, (error) => {
        if (error) {
          void removeOwnedBackupUpload(file).then(
            () => callback(error),
            (cleanupError: unknown) => callback(cleanupError),
          );
          return;
        }
        callback(null, {
          destination,
          filename,
          path: filepath,
          size: output.bytesWritten,
        });
      });
    },
    _removeFile(_req, file, callback) {
      void removeOwnedBackupUpload(file).then(
        () => callback(null),
        (error: Error) => callback(error),
      );
    },
  };
  // 未注入时返回原存储对象；不改正式HTTP、Multer默认回调或原资源owned-file合同。
  if (workOwner === undefined) return storage;
  return {
    _handleFile(req, file: OwnedUpload, callback) {
      return runOwnedStorageCall(workOwner, req, file, 'operation', callback, (done) =>
        storage._handleFile(req, file, done),
      );
    },
    _removeFile(req, file: OwnedUpload, callback) {
      return runOwnedStorageCall(workOwner, req, file, 'cleanup', callback, (done) =>
        storage._removeFile(req, file, done),
      );
    },
  };
};
