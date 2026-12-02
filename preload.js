const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexoraDesktop', {
  platform: process.platform,
  onAuthCallback: (callback) => {
    ipcRenderer.removeAllListeners('auth-callback');
    ipcRenderer.on('auth-callback', (_event, url) => callback(url));
  },
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  onUpdateStatus: (callback) => {
    ipcRenderer.removeAllListeners('update-status');
    ipcRenderer.on('update-status', (_event, data) => callback(data));
  }
});