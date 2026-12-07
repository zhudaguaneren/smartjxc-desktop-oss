'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

async function start() {
  if (!process.parentPort) throw new Error('桌面 API 需要 utility 父通道');
  const root = fs.realpathSync.native(path.dirname(__dirname));
  const data = process.argv[2];
  const ownerPid = Number(process.argv[3]);
  if (!Number.isInteger(ownerPid) || ownerPid < 1) throw new Error('桌面父进程身份无效');
  const ownerWatch = setInterval(() => {
    try { process.kill(ownerPid, 0); }
    catch (error) {
      if (error.code === 'ESRCH') {
        clearInterval(ownerWatch);
        process.emit('SIGTERM');
      }
    }
  }, 1000);
  ownerWatch.unref();
  if (!path.isAbsolute(data) || fs.realpathSync(data) !== data) throw new Error('数据目录无效');
  const manifest = require(path.join(root, 'native', 'manifest.json'));
  for (const [name, hash] of Object.entries(manifest)) {
    const bytes = fs.readFileSync(path.join(root, 'native', name));
    if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('原生资源摘要不符');
  }
  const driver = require(path.join(root, 'native/node_modules/sqlite3/lib/sqlite3.js'));
  const { startStandaloneSqliteApi } = require(path.join(root, 'server/dist/standaloneSqliteApi.js'));
  const filename = path.join(data, 'business.sqlite');
  await startStandaloneSqliteApi({
    filename,
    configurationDirectory: data,
    migrationsDirectory: path.join(root, 'server/sqlite-migrations'),
    mode: fs.existsSync(filename) ? 'open' : 'create',
    driver,
  });
}
start().catch(() => {
  try {
    process.parentPort?.postMessage({ type: 'desktop-start-failed' });
  } catch {
    // 父通道已关闭时仍结束失败的初始化，不向日志暴露原始异常。
  } finally {
    // 初始化Promise已拒绝；仅设置exitCode会被仍引用的父通道挂住，阻塞救援。
    process.exit(1);
  }
});
