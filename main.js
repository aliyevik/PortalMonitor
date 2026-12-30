const { app, BrowserWindow, Tray, Menu, nativeImage, shell, dialog, ipcMain, safeStorage } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const { fork, execFileSync, spawn } = require('child_process');
const storagePaths = require('./storagePaths');
const { createPortalEngine } = require('./portalEngine');

const PORT = Number(process.env.PORT || 8780);
const APP_URL = `http://127.0.0.1:${PORT}`;
const ICON_ICO = path.join(__dirname, 'assets', 'icon.ico');
const ICON_PNG = path.join(__dirname, 'assets', 'icon.png');
const PRELOAD_JS = path.join(__dirname, 'preload.js');

let mainWindow = null;
let tray = null;
let serverProcess = null;
let backendLogs = [];
let silentCheck = false;

try {
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
} catch (_) {}

const portalEngine = createPortalEngine({
  port: PORT,
  iconPath: ICON_ICO,
  getMainWindow: () => mainWindow,
});

let updateState = {
  status: 'idle', // idle | checking | available | up-to-date | downloading | downloaded | error
  currentVersion: app.getVersion(),
  availableVersion: '',
  percent: 0,
  message: '',
  packaged: app.isPackaged,
};

if (process.platform === 'win32') {
  try { app.setAppUserModelId('az.portalmonitor.app'); } catch (_) {}
}

if (process.env.PM_MULTI_INSTANCE !== '1' && !app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

process.on('uncaughtException', (err) => {
  console.error('[PortalMonitor main] uncaughtException:', err?.stack || err);
});
process.on('unhandledRejection', (err) => {
  console.error('[PortalMonitor main] unhandledRejection:', err?.stack || err);
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

function setUpdateState(patch) {
  updateState = { ...updateState, ...patch, currentVersion: app.getVersion(), packaged: app.isPackaged };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pm:update-state', updateState);
  }
}

function isGovPortalUrl(targetUrl) {
  return /e-taxes\.gov\.az|e-social\.gov\.az|sosial\.gov\.az|isb\.az|mygovid\.gov\.az|digital\.login\.gov\.az|asanlogin\.my\.gov\.az/i.test(String(targetUrl || ''));
}

function openExternalOrPortal(targetUrl) {
  if (isGovPortalUrl(targetUrl)) {
    portalEngine.openPortal(targetUrl);
  } else {
    shell.openExternal(String(targetUrl || ''));
  }
}

function probeServer(url) {
  return new Promise((resolve) => {
    const req = http.get(`${url}/api/app/info`, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.setTimeout(400, () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => resolve(false));
  });
}

function waitForServer(url, retries = 45) {
  return new Promise((resolve) => {
    const check = async (left) => {
      const up = await probeServer(url);
      if (up) return resolve(true);
      if (left <= 0) return resolve(false);
      setTimeout(() => check(left - 1), 250);
    };
    check(retries);
  });
}

function getOrCreateCredKeyHex() {
  try {
    const keyFile = path.join(app.getPath('userData'), 'pm_cred.dpapi');
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      if (fs.existsSync(keyFile)) {
        const dec = safeStorage.decryptString(fs.readFileSync(keyFile));
        if (/^[0-9a-f]{64}$/i.test(dec)) return dec;
      }
      const secretHex = crypto.randomBytes(32).toString('hex');
      fs.mkdirSync(path.dirname(keyFile), { recursive: true });
      fs.writeFileSync(keyFile, safeStorage.encryptString(secretHex));
      return secretHex;
    }
  } catch (_) {}
  return '';
}

async function startBackend() {
  const alreadyUp = await probeServer(APP_URL);
  if (alreadyUp) return;

  const extDir = path.join(__dirname, 'extension');
  const credKeyHex = getOrCreateCredKeyHex();
  serverProcess = fork(path.join(__dirname, 'server.js'), [], {
    cwd: __dirname,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      ELECTRON_MODE: '1',
      PM_PACKAGED: app.isPackaged ? '1' : '0',
      PM_EXT_DIR: extDir,
      PM_CRED_KEY: credKeyHex,
      PORT: String(PORT),
    },
    silent: true,
  });

  const pushLog = (chunk) => {
    const line = String(chunk || '').trim();
    if (!line) return;
    backendLogs.push(line);
    if (backendLogs.length > 40) backendLogs.shift();
  };
  serverProcess.stdout?.on('data', pushLog);
  serverProcess.stderr?.on('data', pushLog);
  serverProcess.on('exit', () => {
    serverProcess = null;
  });
}

function stopBackendSync() {
  if (!serverProcess) return;
  const pid = serverProcess.pid;
  try { serverProcess.send?.('shutdown'); } catch (_) {}
  try { serverProcess.kill('SIGTERM'); } catch (_) {}
  if (process.platform === 'win32' && pid) {
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } catch (_) {}
  }
  serverProcess = null;
}

function setupUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    setUpdateState({
      status: 'checking',
      percent: 0,
      message: silentCheck ? '' : 'Yeniləmələr yoxlanılır...',
    });
  });

  autoUpdater.on('update-available', (info) => {
    silentCheck = false;
    setUpdateState({
      status: 'available',
      availableVersion: info?.version || '',
      percent: 0,
      message: `Yeni versiya mövcuddur: v${info?.version || ''}`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    const msg = silentCheck ? '' : `Sizdə son versiya (v${app.getVersion()}) quraşdırılıb.`;
    silentCheck = false;
    setUpdateState({
      status: 'up-to-date',
      availableVersion: '',
      percent: 0,
      message: msg,
    });
  });

  autoUpdater.on('download-progress', (p) => {
    const pct = Math.max(0, Math.min(100, Math.round(Number(p?.percent || 0))));
    setUpdateState({
      status: 'downloading',
      percent: pct,
      message: `Yeniləmə endirilir: ${pct}%`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    setUpdateState({
      status: 'downloaded',
      availableVersion: info?.version || updateState.availableVersion,
      percent: 100,
      message: `v${info?.version || updateState.availableVersion} hazırdır — yenidən başladıb quraşdırın.`,
    });
  });

  autoUpdater.on('before-quit-for-update', () => {
    portalEngine.stop();
    try { tray?.destroy(); } catch (_) {}
    tray = null;
    stopBackendSync();
  });

  autoUpdater.on('error', (err) => {
    const raw = String(err?.message || err || '');
    const isSilent = silentCheck;
    silentCheck = false;
    if (isSilent) {
      setUpdateState({ status: 'idle', message: '', percent: 0 });
      return;
    }
    const noRelease = /404|latest\.yml|No published versions/i.test(raw);
    setUpdateState({
      status: noRelease ? 'up-to-date' : 'error',
      percent: 0,
      message: noRelease
        ? `Hazırda yeni buraxılış yoxdur (v${app.getVersion()} aktualdır).`
        : `Yeniləmə yoxlanılmadı: ${raw.slice(0, 140)}`,
    });
  });
}

async function checkUpdates(silent = false) {
  if (!app.isPackaged) {
    setUpdateState({
      status: 'up-to-date',
      message: silent ? '' : `Dev rejimi (v${app.getVersion()}). Onlayn yeniləmə qurulmuş Setup (.exe) tətbiqində aktivdir.`,
    });
    return updateState;
  }
  silentCheck = Boolean(silent);
  try {
    await autoUpdater.checkForUpdates();
  } catch (_) {}
  return updateState;
}

ipcMain.handle('pm:get-update-state', () => updateState);
ipcMain.handle('pm:check-updates', async () => checkUpdates(false));
ipcMain.handle('pm:download-update', async () => {
  if (!app.isPackaged) return updateState;
  setUpdateState({ status: 'downloading', percent: 0, message: 'Yeniləmə endirilir...' });
  try {
    await autoUpdater.downloadUpdate();
  } catch (err) {
    setUpdateState({ status: 'error', message: `Endirmə xətası: ${err.message}` });
  }
  return updateState;
});
ipcMain.handle('pm:install-update', () => {
  if (updateState.status !== 'downloaded') return false;
  portalEngine.stop();
  try { tray?.destroy(); } catch (_) {}
  tray = null;
  stopBackendSync();
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
  return true;
});
ipcMain.handle('pm:install-local-setup', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Yeni PortalMonitor Setup (.exe) faylını seçin',
    filters: [{ name: 'Windows Setup (.exe)', extensions: ['exe'] }],
    properties: ['openFile'],
  });
  if (res.canceled || !res.filePaths?.[0]) return { ok: false, canceled: true };
  const setupExe = res.filePaths[0];
  portalEngine.stop();
  try { tray?.destroy(); } catch (_) {}
  tray = null;
  stopBackendSync();
  const child = spawn(setupExe, [], { detached: true, stdio: 'ignore' });
  child.unref();
  setTimeout(() => app.quit(), 250);
  return { ok: true, setupExe };
});

function createTray() {
  try {
    const imgPath = fs.existsSync(ICON_PNG) ? ICON_PNG : ICON_ICO;
    const icon = nativeImage.createFromPath(imgPath);
    tray = new Tray(icon.isEmpty() ? imgPath : icon);
    tray.setToolTip(`PortalMonitor v${app.getVersion()} · Vergi / ƏMAS / İSB`);
    tray.on('double-click', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
    const menu = Menu.buildFromTemplate([
      {
        label: 'PortalMonitor-u Aç',
        click: () => {
          if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        label: 'Baza Qovluğunu Aç',
        click: () => shell.openPath(storagePaths.getRootDataDir()),
      },
      {
        label: 'Yeniləməni Yoxla',
        click: () => {
          if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          }
          checkUpdates(false);
        },
      },
      { type: 'separator' },
      {
        label: 'Çıxış',
        click: () => app.quit(),
      },
    ]);
    tray.setContextMenu(menu);
  } catch (_) {}
}

async function createWindow() {
  const iconPath = fs.existsSync(ICON_ICO) ? ICON_ICO : ICON_PNG;
  const isSilentTest = process.env.PM_TEST_SILENT === '1';
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 740,
    minWidth: 980,
    minHeight: 640,
    title: `PortalMonitor v${app.getVersion()} · Vergi / ƏMAS / İSB`,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#f4f6f9',
    autoHideMenuBar: true,
    show: false,
    ...(isSilentTest ? { x: -3200, y: -3200, skipTaskbar: true } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: PRELOAD_JS,
    },
  });

  Menu.setApplicationMenu(null);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank' || url.startsWith('about:blank#')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 960,
          height: 780,
          autoHideMenuBar: true,
          title: 'Çap / PDF · PortalMonitor',
          icon: fs.existsSync(iconPath) ? iconPath : undefined,
        },
      };
    }
    openExternalOrPortal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(APP_URL) && url !== 'about:blank') {
      e.preventDefault();
      openExternalOrPortal(url);
    }
  });

  const ready = await waitForServer(APP_URL, 45);
  if (!ready) {
    dialog.showErrorBox(
      'PortalMonitor Başlatma Xətası',
      `Lokal server (port ${PORT}) işə düşmədi.\n\n${backendLogs.slice(-6).join('\n')}`
    );
    app.quit();
    return;
  }

  portalEngine.startBridgeLoop();
  await mainWindow.loadURL(APP_URL);
  if (isSilentTest) {
    mainWindow.setPosition(-3200, -3200);
    mainWindow.showInactive();
  } else {
    mainWindow.show();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    portalEngine.stop();
    app.quit();
  });

  if (app.isPackaged) {
    setTimeout(() => { checkUpdates(true); }, 3500);
  }
}

app.whenReady().then(async () => {
  setupUpdater();
  portalEngine.registerHandlers();
  await startBackend();
  if (process.env.PM_TEST_SILENT !== '1') createTray();
  await createWindow();
});

app.on('before-quit', () => {
  portalEngine.stop();
  try { tray?.destroy(); } catch (_) {}
  tray = null;
  stopBackendSync();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
