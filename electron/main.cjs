const { app, BrowserWindow, session, shell } = require('electron');
const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

let mainWindow = null;
let serverProcess = null;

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
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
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
