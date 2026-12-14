import { app, BrowserWindow, shell } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';

const origin = 'http://127.0.0.1:4174';
let api: ChildProcess | null = null;

async function waitForStudio() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${origin}/api/config`);
      if (response.ok) return;
    } catch {
      // The local server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('tobIAs no pudo iniciar su servicio local');
}

async function createWindow() {
  const root = app.getAppPath();
  const apiEntry = path.join(root, 'dist', 'apps', 'api', 'src', 'index.js');
  const appIcon = path.join(root, 'apps', 'studio', 'dist', 'assets', 'tobias-avatar-logo.png');
  api = spawn(process.execPath, [apiEntry], {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      TOBIAS_DATA_DIR: app.getPath('userData'),
      TOBIAS_STUDIO_PORT: '4174',
      ...(app.isPackaged
        ? { PLAYWRIGHT_BROWSERS_PATH: path.join(process.resourcesPath, 'browsers') }
        : {}),
    },
  });
  api.stdout?.on('data', (data) => console.log(String(data).trim()));
  api.stderr?.on('data', (data) => console.error(String(data).trim()));
  await waitForStudio();

  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 980,
    minHeight: 700,
    backgroundColor: '#080a0e',
    title: 'tobIAs',
    icon: appIcon,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith(`${origin}/api/`))
      void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin === origin) return;
    event.preventDefault();
    if (url.startsWith('https://')) void shell.openExternal(url);
  });
  await window.loadURL(origin);
  window.once('ready-to-show', () => window.show());
}

const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
else {
  app.setAppUserModelId('tools.tobias.studio');
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
  app
    .whenReady()
    .then(createWindow)
    .catch((error) => {
      console.error(error);
      app.quit();
    });
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  api?.kill();
  api = null;
});
