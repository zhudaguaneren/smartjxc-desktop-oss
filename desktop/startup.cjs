'use strict';

// Windows 冷启动会检查原生模块和 SQLite 文件，允许 API 在 45 秒内就绪。Mac 的等待上限为 15 秒。
function waitForDesktopApi({ service, readiness, handoff, platform }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (code, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      service.off('message', onMessage);
      service.off('exit', onExit);
      readiness.close();
      handoff.close();
      if (code) reject(Object.assign(new Error('桌面API启动交接失败'), { code }));
      else resolve(result);
    };
    const onExit = () => finish('DESKTOP_API_EXITED_BEFORE_READY');
    const onMessage = message => {
      try {
        if (message.type === 'desktop-start-failed') {
          finish('DESKTOP_API_START_FAILED');
          return;
        }
        if (message.type === 'smartjxc-startup-instance-v1') handoff.acceptFromOwnedUtility(service, message);
        readiness.acceptFromOwnedApi(service, message);
        const port = readiness.getListeningPort();
        if (port) finish(undefined, { port, credential: handoff.exportForTrustedSessionHandoff() });
      } catch {
        finish('DESKTOP_API_HANDOFF_REJECTED');
      }
    };
    const timer = setTimeout(() => finish('DESKTOP_API_READY_TIMEOUT'), platform === 'win32' ? 45000 : 15000);
    service.once('exit', onExit);
    service.on('message', onMessage);
  });
}

module.exports = { waitForDesktopApi };
