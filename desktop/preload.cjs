'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('smartjxcDesktop', Object.freeze({
  rescue: (action) => ipcRenderer.invoke('desktop-rescue', action),
  setupState: () => ipcRenderer.invoke('desktop-setup-state'),
  setup: (input) => ipcRenderer.invoke('desktop-password', 'setup', input),
  resetPassword: (input) => ipcRenderer.invoke('desktop-password', 'password-reset', input),
  savePdf: () => ipcRenderer.invoke('desktop-save-pdf'),
  readListPreferences: (userId, list) => ipcRenderer.sendSync('desktop-list-preferences-read', { userId, list }),
  writeListPreferences: (userId, list, patch) => ipcRenderer.sendSync('desktop-list-preferences-write', { userId, list, patch }),
}));

if (window.location.protocol === 'file:') {
  window.addEventListener('DOMContentLoaded', () => {
    for (const action of ['restore', 'logs', 'quit']) {
      document.getElementById(action)?.addEventListener('click', async () => {
        const button = document.getElementById(action);
        button.disabled = true;
        try {
          document.getElementById('status').textContent = await ipcRenderer.invoke('desktop-rescue', action);
        } catch {
          document.getElementById('status').textContent = '恢复未完成，原文件与诊断已保留。';
        } finally { button.disabled = false; }
      });
    }
  });
}
