const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const { autoUpdater } = require('electron-updater');

let mainWindow;
let pendingAuthUrl = null;

function handleAuthUrl(url) {
  if (!url || !url.startsWith('nexora://')) return;
  pendingAuthUrl = url;
  if (mainWindow && !mainWindow.isDestroyed()) {
    const deliver = () => mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.send('auth-callback', url);
    if (mainWindow.webContents.isLoading()) mainWindow.webContents.once('did-finish-load', deliver);
    else deliver();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
}

function sendUpdateStatus(status, detail = '') {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update-status', { status, detail });
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#17191f',
    title: 'Nexora',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile('index.html');
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const authUrl = argv.find(arg => arg.startsWith('nexora://'));
    if (authUrl) handleAuthUrl(authUrl);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleAuthUrl(url);
  });
}

app.whenReady().then(() => {
  if (!gotLock) return;
  app.setAsDefaultProtocolClient('nexora');
  createWindow();
  const startupAuthUrl = process.argv.find(arg => arg.startsWith('nexora://'));
  if (startupAuthUrl) handleAuthUrl(startupAuthUrl);
  if (pendingAuthUrl) handleAuthUrl(pendingAuthUrl);
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => sendUpdateStatus('checking'));
  autoUpdater.on('update-available', info => sendUpdateStatus('available', info.version));
  autoUpdater.on('update-not-available', () => sendUpdateStatus('current'));
  autoUpdater.on('download-progress', p => sendUpdateStatus('downloading', Math.round(p.percent) + '%'));
  autoUpdater.on('update-downloaded', info => sendUpdateStatus('downloaded', info.version));
  autoUpdater.on('error', error => sendUpdateStatus('error', error.message));

  ipcMain.handle('check-for-updates', async () => {
    try {
      const result = await autoUpdater.checkForUpdates();
      return { ok: true, version: result?.updateInfo?.version ?? null };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  });

  ipcMain.handle('install-update', () => {
    autoUpdater.quitAndInstall();
    return true;
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});