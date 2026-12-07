'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Windows access(W_OK)不验证DACL；只创建并移除本次独占探针，不打开既有数据文件。
function verifyWritableDataDirectory(directory, io = fs, identifier = randomUUID) {
  if (!path.isAbsolute(directory)) throw new Error('数据目录必须为绝对路径');
  io.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const canonical = io.realpathSync(directory);
  const probe = path.join(canonical, '.smartjxc-write-probe-' + identifier());
  let handle;
  let owned;
  try {
    handle = io.openSync(probe, 'wx', 0o600);
    owned = io.fstatSync(handle);
    if (!owned.isFile() || owned.nlink !== 1) throw new Error('探针文件身份无效');
    if (io.writeSync(handle, Buffer.from([0])) !== 1) throw new Error('探针写入未完成');
    io.fsyncSync(handle);
  } finally {
    if (handle !== undefined) io.closeSync(handle);
    if (owned) {
      const current = io.lstatSync(probe);
      if (!current.isFile() || current.isSymbolicLink() || current.dev !== owned.dev || current.ino !== owned.ino || current.nlink !== 1) throw new Error('探针身份变化，保留文件');
      io.unlinkSync(probe);
    }
  }
  return canonical;
}

module.exports = { verifyWritableDataDirectory };
