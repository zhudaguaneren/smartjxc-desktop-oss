'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { syncPrivateDirectorySync } = require('./files.cjs');
async function restore() {
  const root = fs.realpathSync.native(path.dirname(__dirname));
  const [directory, candidate] = process.argv.slice(2);
  const manifest = require('../native/manifest.json');
  for (const [name, expected] of Object.entries(manifest)) {
    if (createHash('sha256').update(fs.readFileSync(path.join(root, 'native', name))).digest('hex') !== expected) throw new Error('原生文件不符');
  }
  const driver = require('../native/node_modules/sqlite3/lib/sqlite3.js');
  const recovery = require('../server/dist/config/standaloneSqlitePhysicalRestore.js');
  const opaque = require('../server/dist/config/standaloneSqliteOpaqueInstall.js');
  const filename = path.join(directory, 'business.sqlite');
  const rotation = path.join(directory, '.desktop-session-rotation');
  if (candidate === '--rotate') {
    const record = fs.lstatSync(rotation);
    if (!record.isFile() || record.nlink !== 1 || fs.readFileSync(rotation, 'utf8') !== 'rotate-v1') throw new Error('会话轮换登记无效');
    const files = require('../server/dist/config/standaloneSqliteFile.js');
    const database = await files.openStandaloneSqliteFile(filename, driver, 'open');
    try {
      const run = (sql, values = []) => new Promise((resolve, reject) => database.run(sql, values, error => error ? reject(error) : resolve()));
      await run('BEGIN IMMEDIATE');
      await run('UPDATE users SET auth_epoch = ? WHERE id = 1', [require('node:crypto').randomUUID()]);
      await run('COMMIT');
    } finally { await files.closeStandaloneSqliteFile(database); }
    fs.unlinkSync(rotation);
    syncPrivateDirectorySync(directory);
    process.parentPort.postMessage({ type: 'recovered' });
    process.exit(0);
  }
  if (candidate === '--recover' || candidate === '--recover-opaque') {
    if (await opaque.isStandaloneSqliteOpaqueRestorePending(filename)) {
      await opaque.recoverInterruptedStandaloneSqliteOpaqueRestoreOffline(filename);
    } else if (candidate === '--recover') {
      await recovery.recoverInterruptedStandaloneSqliteRestoreOffline(filename, driver);
    } else if (fs.existsSync(filename + '.restore-pending')) {
      throw new Error('已有其他恢复任务，保留现场并停止启动');
    }
    process.parentPort.postMessage({ type: 'recovered' });
    process.exit(0);
  }
  const files = require('../server/dist/config/standaloneSqliteFile.js');
  const probe = await require('../server/dist/config/standaloneSqliteRescueProbe.js')
    .prepareStandaloneSqliteRescueProbe({ databaseFile: filename, candidate, driver });
  await probe.guard();
  let task;
  if (probe.classification === 'healthy') {
    const checkpoint = await files.openStandaloneSqliteFile(filename, driver, 'open');
    await files.closeStandaloneSqliteFile(checkpoint);
    task = await recovery.installStandaloneSqliteSnapshotOffline({ databaseFile: filename, candidate, driver });
  } else if (probe.classification === 'opaque-corrupt') {
    task = await opaque.installStandaloneSqliteOpaqueSnapshotOffline({ databaseFile: filename, candidate, driver });
  } else throw new Error('原库救援分类无效');
  let confirming = false;
  process.parentPort.on('message', async ({ data }) => {
    if (data !== 'confirm-restore' || confirming) return;
    confirming = true;
    try {
      await require('../server/dist/index.js').stopStandaloneSqliteRestoreTrial();
      if (task.createSessionRotation) await task.createSessionRotation();
      else {
        const intent = fs.openSync(rotation, 'wx', 0o600);
        try { fs.writeFileSync(intent, 'rotate-v1'); fs.fsyncSync(intent); } finally { fs.closeSync(intent); }
        syncPrivateDirectorySync(directory);
      }
      await task.confirm();
      process.parentPort.postMessage({ type: 'restore-confirmed' });
      process.exit(0);
    } catch {
      process.parentPort.postMessage({ type: 'restore-failed' });
      process.emit('SIGTERM');
    }
  });
  await require('../server/dist/standaloneSqliteApi.js').startStandaloneSqliteApi({
    filename, configurationDirectory: directory, driver, mode: 'open',
    migrationsDirectory: path.join(root, 'server/sqlite-migrations'),
    restoreVerificationJournal: task.journal,
  });
}
restore().catch(() => {
  try { process.parentPort.postMessage({ type: 'restore-failed' }); } catch {}
  process.exit(1);
});
