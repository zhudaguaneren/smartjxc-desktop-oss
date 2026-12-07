'use strict';
const { app, BrowserWindow, ipcMain, utilityProcess, dialog, shell, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { verifyWritableDataDirectory } = require('./data-directory.cjs');
const { buildUtilityEnvironment, savePrivateFile } = require('./files.cjs');
const { waitForDesktopApi } = require('./startup.cjs');
const { createStartupInstanceReadinessReceiver } = require('../server/dist/services/startupInstanceRuntime.js');
const { createStartupInstanceHandoffReceiver } = require('../server/dist/services/startupInstanceHandoff.js');

const branding = require('../shared/desktop-branding.json');
app.setName(branding.dataDirectoryName);
app.setAppUserModelId(branding.appId);
if (process.argv.some(value => value.startsWith('--isolated-data='))) {
  throw new Error('指定独立数据目录请使用 --user-data-dir=<绝对路径>');
}
let service;
let window;
let origin;
let credential;
let exiting = false;
let settled = false;
let deadline;
let startupBlocked = false;
let ownsLock = false;
try {
  verifyWritableDataDirectory(app.getPath('userData'));
  ownsLock = app.requestSingleInstanceLock();
} catch {
  startupBlocked = true;
  try { dialog.showErrorBox('数据目录无法写入', '请检查数据文件夹的写入权限和剩余空间后重试。现有业务数据未被修改。'); } catch {}
  app.exit(1);
}
if (!startupBlocked && !ownsLock) app.quit();
app.on('second-instance', () => {
  window?.show();
  window?.focus();
});
app.on('before-quit', (event) => {
  if (settled || !service) return;
  event.preventDefault();
  if (exiting) return;
  exiting = true;
  credential = undefined;
  service.postMessage('smartjxc-shutdown-v1');
  deadline = setTimeout(() => {
    service.kill();
    app.exit(1);
  }, 30000);
});
app.on('window-all-closed', () => { if (!rescuing) app.quit(); });
process.on('SIGTERM', () => app.quit());
process.on('SIGINT', () => app.quit());

function trusted(event) {
  if (!window || event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame ||
      new URL(event.senderFrame.url).origin !== origin || exiting) {
    throw new Error('桌面请求来源无效');
  }
}

async function start() {
  if (startupBlocked) return;
  await app.whenReady();
  if (!ownsLock) return;
  const data = app.getPath('userData');
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  const realData = fs.realpathSync(data);
  if (fs.existsSync(path.join(realData, 'business.sqlite.restore-pending'))) {
    await runRecovery(realData, '--recover-opaque', false);
  }
  if (fs.existsSync(path.join(realData, '.desktop-session-rotation'))) {
    await runRecovery(realData, '--rotate', false);
  }
  const env = buildUtilityEnvironment(realData);
  service = utilityProcess.fork(path.join(__dirname, 'utility.cjs'), [realData, String(process.pid)], {
    cwd: realData, env, stdio: 'pipe', serviceName: 'SmartJXC SQLite API',
  });
  const readiness = createStartupInstanceReadinessReceiver(service);
  const handoff = createStartupInstanceHandoffReceiver(service);
  const log = fs.createWriteStream(path.join(realData, 'desktop-service.log'), { flags: 'a', mode: 0o600 });
  service.stdout.pipe(log, { end: false });
  service.stderr.pipe(log, { end: false });
  const exit = new Promise((resolve) => service.once('exit', resolve));
  exit.then((code) => {
    clearTimeout(deadline);
    log.end();
    settled = true;
    credential = undefined;
    readiness.close();
    handoff.close();
    if (exiting) app.exit(code);
    else rescue();
  });
  const startup = await waitForDesktopApi({ service, readiness, handoff, platform: process.platform });
  const port = startup.port;
  credential = startup.credential;
  origin = 'http://127.0.0.1:' + port;
  const response = await fetch(origin + '/ready', { signal: AbortSignal.timeout(5000) });
  if (!response.ok || !(await response.json()).ready) throw new Error('API 未就绪');
  window = new BrowserWindow({
    width: 1280, height: 850, title: branding.productName,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault();
  });
  window.webContents.session.webRequest.onBeforeRequest((details, callback) => {
    const allowed = details.url.startsWith(origin + '/') || details.url.startsWith('devtools:');
    callback({ cancel: !allowed });
  });
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  await window.loadURL(origin);
}
function runRecovery(directory, candidate, trial) {
  const environment = buildUtilityEnvironment(directory);
  return new Promise((resolve, reject) => {
    const worker = utilityProcess.fork(path.join(__dirname, 'recovery.cjs'), [directory, candidate], {
      cwd: directory, env: environment, stdio: 'pipe', serviceName: 'SmartJXC 文件恢复',
    });
    let confirmed = false;
    const timer = setTimeout(() => worker.kill(), 30000);
    worker.stdout.on('data', () => {});
    worker.stderr.on('data', () => {});
    worker.on('message', async (message) => {
      if (message.type === 'restore-confirmed' || message.type === 'recovered') confirmed = true;
      if (trial && message.type === 'smartjxc-api-listening-v1') {
        try {
          if (message.host !== '127.0.0.1' || !Number.isInteger(message.port) || message.port < 1 || message.port > 65535) throw new Error();
          const reply = await fetch('http://127.0.0.1:' + message.port + '/ready', { signal: AbortSignal.timeout(5000) });
          if (!reply.ok || !(await reply.json()).ready) throw new Error();
          worker.postMessage('confirm-restore');
        } catch { worker.kill(); }
      }
    });
    worker.once('exit', (code) => {
      clearTimeout(timer);
      if (code === 0 && confirmed) resolve();
      else reject(new Error('恢复试启动失败'));
    });
  });
}

let rescuing = false;
function rescue() {
  if (rescuing || exiting) return;
  rescuing = true;
  window?.destroy();
  window = new BrowserWindow({
    width: 800, height: 600,
    webPreferences: { partition: 'smartjxc-rescue', preload: path.join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.on('closed', () => app.quit());
  window.loadFile(path.join(__dirname, 'rescue.html'));
}
ipcMain.handle('desktop-rescue', async (event, action) => {
  if (!rescuing || !window || event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame ||
      event.senderFrame.url !== require('node:url').pathToFileURL(path.join(__dirname, 'rescue.html')).href) throw new Error('救援来源无效');
  if (action === 'quit') { app.quit(); return '退出'; }
  if (action === 'logs') {
    shell.showItemInFolder(path.join(app.getPath('userData'), 'desktop-service.log'));
    return '已打开日志目录';
  }
  if (action !== 'restore') throw new Error('救援动作无效');
  if (service && !settled) throw new Error('业务服务尚未确认退出');
  const choice = await dialog.showOpenDialog(window, {
    title: '选择 SQLite 文件快照', properties: ['openFile'],
    filters: [{ name: 'SQLite 快照', extensions: ['sqlite', 'db', 'sqlite3'] }],
  });
  if (choice.canceled) return '已取消';
  const confirmation = await dialog.showMessageBox(window, {
    type: 'warning', buttons: ['取消', '恢复快照'], defaultId: 0, cancelId: 0,
    message: '确认恢复所选快照？', detail: '系统先校验候选并保留当前保护点，再试启动核验。失败将保留诊断和原库。',
  });
  if (confirmation.response !== 1) return '已取消';
  const directory = fs.realpathSync(app.getPath('userData'));
  try {
    await runRecovery(directory, choice.filePaths[0], true);
  } catch {
    await runRecovery(directory, '--recover', false);
    return '恢复未通过，已核对原库保护。请查看日志。';
  }
  return '恢复已通过实际 API 就绪检查。请退出并重新启动 SmartJXC。';
});
ipcMain.handle('desktop-setup-state', async (event) => {
  trusted(event);
  const reply = await fetch(origin + '/api/auth/local/setup', {
    headers: { 'x-smartjxc-instance': credential },
    signal: AbortSignal.timeout(5000),
  });
  const body = await reply.json();
  if (!reply.ok || !['setup-required', 'ready'].includes(body.data?.state)) throw new Error('本机状态读取失败');
  return body.data.state;
});
ipcMain.handle('desktop-password', async (event, mode, input) => {
  trusted(event);
  if (!['setup', 'password-reset'].includes(mode) || !input ||
      Object.keys(input).sort().join() !== 'confirmPassword,newPassword' ||
      typeof input.newPassword !== 'string' || typeof input.confirmPassword !== 'string' ||
      input.newPassword.length > 1024 || input.confirmPassword.length > 1024) throw new Error('密码输入无效');
  const reply = await fetch(origin + '/api/auth/local/' + mode, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, 'x-smartjxc-instance': credential },
    body: JSON.stringify(input), signal: AbortSignal.timeout(10000),
  });
  return { status: reply.ok ? 'confirmed' : reply.status === 409 ? 'already-ready' : 'rejected' };
});
async function savePdf() {
  if (!window || rescuing || exiting) throw new Error('当前窗口不能打印');
  const result = await dialog.showSaveDialog(window, { defaultPath: 'SmartJXC 打印.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (result.canceled) return { status: 'cancelled' };
  const bytes = await window.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
  await savePrivateFile(result.filePath, bytes);
  return { status: 'saved' };
}
// 选中userData已在文件开头完成；首次可信偏好请求才打开固定UI偏好文件。
let listPreferenceStore;
function preferencesStore() {
  if (!listPreferenceStore) listPreferenceStore = require('./list-preferences.cjs').createDesktopListPreferenceStore(app.getPath('userData'));
  return listPreferenceStore;
}
for (const action of ['read', 'write']) {
  ipcMain.on('desktop-list-preferences-' + action, (event, input) => {
    try {
      trusted(event);
      const store = preferencesStore();
      if (action === 'read') event.returnValue = { ok: true, value: store.read(input) };
      else { store.write(input); event.returnValue = { ok: true }; }
    } catch { event.returnValue = { ok: false }; }
  });
}
ipcMain.handle('desktop-save-pdf', async (event) => {
  trusted(event);
  return savePdf();
});
app.whenReady().then(() => {
  if (startupBlocked) return;
  app.setAboutPanelOptions({
    applicationName: branding.productName, applicationVersion: branding.version,
    version: branding.version, copyright: 'SmartJXC', credits: branding.channel,
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: branding.productName, submenu: [{ role: 'about', label: '关于' + branding.productName }, { type: 'separator' }, { role: 'quit', label: '退出' + branding.productName }] },
    { label: '文件', submenu: [
      { label: '保存 PDF', accelerator: 'CmdOrCtrl+Shift+P', click: () => {
        savePdf().catch(() => dialog.showErrorBox('保存失败', '请检查所选位置的权限、剩余空间和文件是否已存在。'));
      } },
      { label: '打印', accelerator: 'CmdOrCtrl+P', click: () => {
        if (window && !rescuing && !exiting) window.webContents.print({ silent: false, printBackground: true });
      } },
    ] },
    { role: 'editMenu', label: '编辑' },
  ]));
});
start().catch(rescue);
