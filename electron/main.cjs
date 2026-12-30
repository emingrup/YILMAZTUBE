const { app, BrowserWindow, dialog, ipcMain, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs/promises');
const path = require('node:path');

let mainWindow = null;
let serverProcess = null;
let appOrigin = null;
let chromeExtensionConfig = { path: null, enabled: false };
let loadedChromeExtension = null;
let chromeExtensionInfo = null;
let chromeExtensionError = null;

function chromeExtensionConfigPath() {
  return path.join(app.getPath('userData'), 'chrome-extension.json');
}

async function saveChromeExtensionConfig(config) {
  const filePath = chromeExtensionConfigPath();
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp`;
  await fs.writeFile(temporaryPath, JSON.stringify(config), { mode: 0o600 });
  await fs.rename(temporaryPath, filePath);
}

async function inspectChromeExtension(folderPath) {
  const resolvedPath = await fs.realpath(folderPath);
  const stats = await fs.stat(resolvedPath);
  if (!stats.isDirectory()) throw new Error('Uzantı seçimi bir klasör olmalıdır.');

  const manifestPath = path.join(resolvedPath, 'manifest.json');
  let manifest;
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  } catch {
    throw new Error('Seçilen klasörde geçerli bir manifest.json bulunamadı.');
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('Uzantı manifest.json içeriği geçersiz.');
  }
  if (manifest.manifest_version !== 3) {
    throw new Error('Yalnızca Manifest V3 Chrome uzantıları destekleniyor.');
  }
  if (typeof manifest.name !== 'string' || typeof manifest.version !== 'string') {
    throw new Error('Uzantı manifest.json dosyasında ad ve sürüm bulunmalıdır.');
  }

  return { path: resolvedPath, name: manifest.name, version: manifest.version };
}

function getChromeExtensionStatus() {
  return {
    supported: true,
    enabled: Boolean(loadedChromeExtension),
    installed: Boolean(chromeExtensionConfig.path),
    name: loadedChromeExtension?.name ?? chromeExtensionInfo?.name ?? null,
    version: loadedChromeExtension?.version ?? chromeExtensionInfo?.version ?? null,
    error: chromeExtensionError,
  };
}

async function unloadChromeExtension() {
  if (!loadedChromeExtension) return;
  session.defaultSession.removeExtension(loadedChromeExtension.id);
  loadedChromeExtension = null;
}

async function loadChromeExtension(folderPath) {
  const info = await inspectChromeExtension(folderPath);
  const extension = await session.defaultSession.loadExtension(info.path);
  loadedChromeExtension = extension;
  chromeExtensionInfo = {
    path: info.path,
    name: extension.name || info.name,
    version: extension.version || info.version,
  };
  chromeExtensionError = null;
  return info;
}

async function initializeChromeExtension() {
  try {
    const saved = JSON.parse(await fs.readFile(chromeExtensionConfigPath(), 'utf8'));
    if (
      saved &&
      typeof saved.path === 'string' &&
      typeof saved.enabled === 'boolean'
    ) {
      chromeExtensionConfig = saved;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      chromeExtensionError = error.message || 'Uzantı ayarları okunamadı.';
      console.error('Could not read Chrome extension settings:', error);
    }
    return;
  }

  if (!chromeExtensionConfig.enabled || !chromeExtensionConfig.path) return;
  try {
    await loadChromeExtension(chromeExtensionConfig.path);
  } catch (error) {
    chromeExtensionConfig = { ...chromeExtensionConfig, enabled: false };
    chromeExtensionError = error.message || 'Chrome uzantısı yüklenemedi.';
    console.error('Could not load saved Chrome extension:', error);
    try {
      await saveChromeExtensionConfig(chromeExtensionConfig);
    } catch (saveError) {
      console.error('Could not update Chrome extension settings:', saveError);
    }
  }
}

function assertTrustedRenderer(event) {
  let senderOrigin = null;
  try {
    senderOrigin = new URL(event.senderFrame?.url).origin;
  } catch {
    // Reject invalid or unavailable frame URLs below.
  }
  if (!appOrigin || senderOrigin !== appOrigin) {
    throw new Error('Chrome uzantı ayarlarına yalnızca uygulama içinden erişilebilir.');
  }
}

ipcMain.handle('chrome-extensions:get-status', (event) => {
  assertTrustedRenderer(event);
  return getChromeExtensionStatus();
});

ipcMain.handle('chrome-extensions:search-store', async (event, query) => {
  assertTrustedRenderer(event);
  if (typeof query !== 'string' || !query.trim() || query.trim().length > 100) {
    throw new TypeError('Arama terimi 1-100 karakter arasında olmalıdır.');
  }
  const searchUrl = `https://chromewebstore.google.com/search/${encodeURIComponent(query.trim())}`;
  await shell.openExternal(searchUrl);
});

ipcMain.handle('chrome-extensions:choose', async (event) => {
  assertTrustedRenderer(event);
  if (!mainWindow) throw new Error('Uygulama penceresi hazır değil.');
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Chrome uzantı klasörünü seçin',
    buttonLabel: 'Uzantıyı ekle',
    properties: ['openDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return getChromeExtensionStatus();

  const info = await inspectChromeExtension(result.filePaths[0]);
  const nextConfig = { path: info.path, enabled: false };
  await saveChromeExtensionConfig(nextConfig);
  await unloadChromeExtension();
  chromeExtensionConfig = nextConfig;
  chromeExtensionInfo = info;
  chromeExtensionError = null;
  return getChromeExtensionStatus();
});

ipcMain.handle('chrome-extensions:set-enabled', async (event, enabled) => {
  assertTrustedRenderer(event);
  if (typeof enabled !== 'boolean') throw new TypeError('Etkinlik değeri doğru/yanlış olmalıdır.');
  if (enabled === Boolean(loadedChromeExtension)) return getChromeExtensionStatus();

  if (enabled) {
    if (!chromeExtensionConfig.path) throw new Error('Önce bir Chrome uzantı klasörü ekleyin.');
    const info = await loadChromeExtension(chromeExtensionConfig.path);
    const nextConfig = { ...chromeExtensionConfig, enabled: true };
    try {
      await saveChromeExtensionConfig(nextConfig);
      chromeExtensionConfig = nextConfig;
      chromeExtensionInfo = info;
    } catch (error) {
      await unloadChromeExtension();
      throw error;
    }
  } else {
    const nextConfig = { ...chromeExtensionConfig, enabled: false };
    await saveChromeExtensionConfig(nextConfig);
    chromeExtensionConfig = nextConfig;
    await unloadChromeExtension();
  }
  chromeExtensionError = null;
  return getChromeExtensionStatus();
});

ipcMain.handle('chrome-extensions:remove', async (event) => {
  assertTrustedRenderer(event);
  const nextConfig = { path: null, enabled: false };
  await saveChromeExtensionConfig(nextConfig);
  await unloadChromeExtension();
  chromeExtensionConfig = nextConfig;
  chromeExtensionInfo = null;
  chromeExtensionError = null;
  return getChromeExtensionStatus();
});

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 3000;
      srv.close(() => resolve(port));
    });
  });
}

function waitForServer(url, timeoutMs = 15000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - started >= timeoutMs) {
          reject(new Error('Local server startup timed out'));
          return;
        }
        setTimeout(attempt, 180);
      });
      req.setTimeout(1500, () => {
        req.destroy();
      });
    };
    attempt();
  });
}

function startLocalServer(port) {
  const appRoot = __dirname;
  const serverEntry = path.join(appRoot, 'app', 'server.mjs');
  const distDir = path.join(appRoot, 'app');

  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: distDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
    },
    stdio: 'ignore',
  });

  serverProcess.on('exit', () => {
    serverProcess = null;
  });
}

function stopLocalServer() {
  if (serverProcess && !serverProcess.killed) {
    try {
      serverProcess.kill('SIGTERM');
    } catch {
      // Ignore cleanup error
    }
    serverProcess = null;
  }
}

async function createWindow() {
  await initializeChromeExtension();
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  appOrigin = new URL(baseUrl).origin;
  startLocalServer(port);
  await waitForServer(`${baseUrl}/`);

  const ses = session.defaultSession;
  ses.setPermissionCheckHandler((webContents, permission) => {
    const url = webContents ? webContents.getURL() : '';
    if (!url.startsWith(baseUrl)) return false;
    return permission === 'media' || permission === 'microphone' || permission === 'audioCapture';
  });
  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents ? webContents.getURL() : '';
    if (!url.startsWith(baseUrl)) {
      callback(false);
      return;
    }
    callback(
      permission === 'media' ||
        permission === 'microphone' ||
        permission === 'audioCapture' ||
        permission === 'fullscreen'
    );
  });

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 800,
    minHeight: 540,
    title: 'YILMAZTUBE',
    backgroundColor: '#0A0A0B',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void shell.openExternal(url);
      }
    } catch {
      // Ignore invalid URLs
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(baseUrl);
}

app.commandLine.appendSwitch('lang', 'tr-TR');

app.whenReady().then(() => {
  void createWindow().catch(() => {
    stopLocalServer();
    app.quit();
  });
});

app.on('before-quit', () => {
  stopLocalServer();
});

app.on('window-all-closed', () => {
  stopLocalServer();
  app.quit();
});
