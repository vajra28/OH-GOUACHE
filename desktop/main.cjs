const { app, BrowserWindow, Menu, net, protocol, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const distDir = path.resolve(__dirname, '..', 'dist');
const iconPath = path.resolve(__dirname, '..', 'public', 'pwa-512x512.png');
const BLOCKED_PROTOCOLS = new Set(['http:', 'https:', 'ws:', 'wss:', 'ftp:']);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 600,
    title: 'Gouache Studio',
    backgroundColor: '#141417',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!targetUrl.startsWith('app://bundle/')) {
      event.preventDefault();
    }
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.loadURL('app://bundle/index.html');
  mainWindow = win;
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: 'Gouache Studio',
          submenu: [
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        },
        {
          label: 'Window',
          submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }],
        },
      ])
    );
  } else {
    // Keep Windows/Linux free of a menu bar so Alt-eyedropper never steals focus.
    Menu.setApplicationMenu(null);
  }

  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    try {
      const parsed = new URL(details.url);
      if (BLOCKED_PROTOCOLS.has(parsed.protocol)) {
        return callback({ cancel: true });
      }
    } catch {
      return callback({ cancel: true });
    }
    return callback({ cancel: false });
  });

  session.defaultSession.on('will-download', (_event, item) => {
    item.setSaveDialogOptions({
      title: 'Export Painting',
      defaultPath: item.getFilename(),
    });
  });

  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    if (url.hostname !== 'bundle') {
      return new Response('Forbidden', { status: 403 });
    }
    let reqPath = decodeURIComponent(url.pathname || '/');
    if (reqPath === '/' || reqPath === '') reqPath = '/index.html';
    const safeRel = reqPath.replace(/^\/+/, '');
    let target = path.resolve(distDir, safeRel);
    if (!target.startsWith(distDir + path.sep) && target !== distDir) {
      return new Response('Forbidden', { status: 403 });
    }
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      target = path.join(distDir, 'index.html');
    }
    return net.fetch(pathToFileURL(target).toString());
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
