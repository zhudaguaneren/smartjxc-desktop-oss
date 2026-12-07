import { randomBytes, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, open, realpath, unlink } from 'node:fs/promises';
import path from 'node:path';

export type StandaloneSqliteRuntimeConfig = Readonly<{ formatVersion: 1; jwtSecret: string }>;
const filename = 'runtime.json';
const jwtPattern = /^[a-f0-9]{64}$/u;
const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT';
const hasControl = (value: string): boolean =>
  [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);

async function readConfig(target: string): Promise<StandaloneSqliteRuntimeConfig | undefined> {
  const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW).catch((error) => {
    if (missing(error)) return undefined;
    throw error;
  });
  if (!handle) return undefined;
  try {
    const before = await handle.stat({ bigint: true });
    if (
      !before.isFile() ||
      before.nlink !== 1n ||
      before.size > 1024n ||
      (process.platform !== 'win32' && (before.mode & 0o077n) !== 0n)
    ) {
      throw new Error('SQLite 运行配置文件类型或访问权限无效');
    }
    const bytes = await handle.readFile('utf8');
    const after = await lstat(target, { bigint: true });
    if (
      before.dev !== after.dev ||
      before.ino !== after.ino ||
      before.size !== after.size ||
      before.ctimeNs !== after.ctimeNs
    ) {
      throw new Error('SQLite 运行配置读取期间发生变化');
    }
    try {
      const input: unknown = JSON.parse(bytes);
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error();
      const { formatVersion, jwtSecret } = input as Record<string, unknown>;
      if (
        Object.keys(input).length !== 2 ||
        formatVersion !== 1 ||
        typeof jwtSecret !== 'string' ||
        !jwtPattern.test(jwtSecret)
      )
        throw new Error();
      return Object.freeze({ formatVersion, jwtSecret });
    } catch {
      throw new Error('SQLite 运行配置损坏，需要从本机恢复');
    }
  } finally {
    await handle.close();
  }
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

/** 新库可生成独占配置；已有库只读现有密钥，缺失或损坏时要求恢复。 */
export async function prepareStandaloneSqliteRuntimeConfig({
  configurationDirectory,
  databaseFile,
  mode,
}: {
  configurationDirectory: string;
  databaseFile: string;
  mode: 'create' | 'open';
}): Promise<StandaloneSqliteRuntimeConfig> {
  if (mode !== 'create' && mode !== 'open') throw new Error('SQLite 初始化模式无效');
  if (
    !path.isAbsolute(configurationDirectory) ||
    hasControl(configurationDirectory) ||
    (await realpath(configurationDirectory)) !== configurationDirectory ||
    !path.isAbsolute(databaseFile) ||
    path.normalize(databaseFile) !== databaseFile ||
    hasControl(databaseFile) ||
    (await realpath(path.dirname(databaseFile))) !== path.dirname(databaseFile)
  ) {
    throw new Error('SQLite 运行配置和数据库要求真实绝对路径');
  }
  const database = await lstat(databaseFile).catch((error) => {
    if (missing(error)) return undefined;
    throw error;
  });
  if (mode === 'create' ? database !== undefined : !database?.isFile() || database.nlink !== 1) {
    throw new Error('SQLite 数据文件与初始化模式不符');
  }
  const target = path.join(configurationDirectory, filename);
  const existing = await readConfig(target);
  if (existing) return existing;
  if (mode !== 'create') throw new Error('已有 SQLite 数据库缺少本机配置，需要恢复');

  const temporary = path.join(configurationDirectory, `.runtime-${randomUUID()}.tmp`);
  const output = await open(temporary, 'wx', 0o600);
  const config = Object.freeze({
    formatVersion: 1 as const,
    jwtSecret: randomBytes(32).toString('hex'),
  });
  try {
    try {
      await output.writeFile(JSON.stringify(config) + '\n', 'utf8');
      await output.sync();
    } finally {
      await output.close();
    }
    // 同目录的独占发布不会覆盖另一个进程已经创建的密钥。
    await link(temporary, target);
  } finally {
    await unlink(temporary);
  }
  await syncDirectory(configurationDirectory);
  return config;
}
