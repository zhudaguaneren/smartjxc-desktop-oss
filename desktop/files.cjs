'use strict';
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

/** 只传递运行时必需的系统项；本机配置和临时文件固定到宿主明确选定的目录。 */
function buildUtilityEnvironment(directory, parent = process.env) {
  const environment = {
    PATH: '/usr/bin:/bin', HOME: directory, TMPDIR: directory,
    NODE_ENV: 'production', PORT: '0', TZ: 'Asia/Shanghai',
  };
  if (process.platform !== 'win32') return environment;
  const value = (key) => {
    const actual = Object.keys(parent).find((name) => name.toLowerCase() === key.toLowerCase());
    return actual && typeof parent[actual] === 'string' ? parent[actual] : undefined;
  };
  const systemRoot = value('SystemRoot') || value('WINDIR');
  if (!systemRoot || !path.win32.isAbsolute(systemRoot)) throw new Error('Windows系统目录无效');
  environment.PATH = value('PATH') || [path.win32.join(systemRoot, 'System32'), systemRoot].join(';');
  environment.SystemRoot = systemRoot;
  environment.WINDIR = value('WINDIR') || systemRoot;
  for (const key of ['ComSpec', 'PATHEXT']) {
    const current = value(key);
    if (current !== undefined) environment[key] = current;
  }
  for (const key of ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP']) environment[key] = directory;
  return environment;
}

async function syncPrivateDirectory(directory) {
  // Windows不支持此POSIX目录句柄；文件内容仍由调用方逐件sync。
  if (process.platform === 'win32') return;
  const parent = await fs.open(directory, 'r');
  try { await parent.sync(); } finally { await parent.close(); }
}

function syncPrivateDirectorySync(directory) {
  if (process.platform === 'win32') return;
  const parent = fsSync.openSync(directory, 'r');
  try { fsSync.fsyncSync(parent); } finally { fsSync.closeSync(parent); }
}

/** 同目录完成写入和落盘后独占发布，失败不留下用户可见的半文件。 */
async function savePrivateFile(destination, bytes) {
  const directory = path.dirname(destination);
  const temporary = path.join(directory, '.smartjxc-save-' + randomUUID());
  const output = await fs.open(temporary, 'wx', 0o600);
  try {
    try {
      await output.writeFile(bytes);
      await output.sync();
    } finally {
      await output.close();
    }
    await fs.link(temporary, destination);
  } finally {
    await fs.unlink(temporary);
  }
  await syncPrivateDirectory(directory);
}
module.exports = { buildUtilityEnvironment, savePrivateFile, syncPrivateDirectorySync };
