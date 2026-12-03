'use strict';

const { app, BrowserWindow, dialog, ipcMain, Menu, shell } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const { scan, resetCache } = require('./lib/scanner');
const { createJsonFile, DEFAULT_SETTINGS } = require('./lib/store');

const APP_NAME = 'MD Board';
const MAX_READ_BYTES = 2 * 1024 * 1024;

app.setName(APP_NAME);

// override per test/dev: evita di sporcare la userData reale
if (process.env.MDBOARD_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.MDBOARD_USER_DATA));
}

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let settings;
let stateStore;
let watcher = null;
let watchTimer = null;
let watchDisabledReason = null;

function userPaths() {
  const dir = app.getPath('userData');
  return {
    dir,
    settings: path.join(dir, 'settings.json'),
    state: path.join(dir, 'state.json'),
  };
}

function broadcast(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function sanitizeRoot(candidate) {
  if (!candidate || typeof candidate !== 'string') return null;
  const resolved = path.resolve(candidate);
  try {
    if (!fs.statSync(resolved).isDirectory()) return null;
  } catch {
    return null;
  }
  return resolved;
}

function resolveInsideRoot(root, relative) {
  if (!root) {
    const error = new Error('Nessuna cartella selezionata');
    error.code = 'ENOROOT';
    throw error;
  }
  if (typeof relative !== 'string' || relative.length === 0) {
    const error = new Error('Percorso non valido');
    error.code = 'EINVAL';
    throw error;
  }
  const normalizedRoot = path.resolve(root);
  const target = path.resolve(normalizedRoot, relative);
  const prefix = normalizedRoot.endsWith(path.sep) ? normalizedRoot : normalizedRoot + path.sep;
  if (target !== normalizedRoot && !target.startsWith(prefix)) {
    const error = new Error('Percorso fuori dalla cartella di lavoro');
    error.code = 'EACCES';
    throw error;
  }
  return target;
}

/* ------------------------------------------------------------------ */
/* Watcher                                                             */
/* ------------------------------------------------------------------ */

function stopWatcher() {
  if (watchTimer) {
    clearTimeout(watchTimer);
    watchTimer = null;
  }
  if (watcher) {
    try {
      watcher.close();
    } catch {
      /* ignore */
    }
    watcher = null;
  }
}

const NO_NOTIFY_FILESYSTEMS = new Map([
  [0x01021997, 'filesystem 9p (percorso WSL)'],
  [0x65735546, 'filesystem FUSE/virtiofs'],
  [0xff534d42, 'filesystem SMB/CIFS (rete)'],
  [0x6969, 'filesystem NFS (rete)'],
]);

/** I filesystem senza inotify accettano fs.watch ma non emettono eventi. */
function detectNoNotifyFilesystem(target) {
  if (process.platform !== 'linux') return null;
  try {
    const { type } = fs.statfsSync(target);
    return NO_NOTIFY_FILESYSTEMS.get(type >>> 0) ?? null;
  } catch {
    return null;
  }
}

function startWatcher(root) {
  stopWatcher();
  watchDisabledReason = null;

  if (!root || !settings.get().watchEnabled) {
    broadcast('watch:status', { active: false, reason: settings.get().watchEnabled ? null : 'disabled' });
    return;
  }

  const fsReason = detectNoNotifyFilesystem(root);
  if (fsReason) {
    watchDisabledReason = fsReason;
    broadcast('watch:status', { active: false, reason: fsReason });
    return;
  }

  try {
    watcher = fs.watch(root, { recursive: true, persistent: false }, (_eventType, filename) => {
      if (filename && !/\.(md|markdown|mdx)$/i.test(String(filename))) return;
      if (watchTimer) return;
      watchTimer = setTimeout(() => {
        watchTimer = null;
        broadcast('docs:changed', { at: Date.now(), source: 'watch' });
      }, 1500);
      if (watchTimer.unref) watchTimer.unref();
    });

    watcher.on('error', (error) => {
      watchDisabledReason = error.code || error.message;
      stopWatcher();
      broadcast('watch:status', { active: false, reason: watchDisabledReason });
    });

    broadcast('watch:status', { active: true, reason: null });
  } catch (error) {
    watchDisabledReason = error.code || error.message;
    stopWatcher();
    broadcast('watch:status', { active: false, reason: watchDisabledReason });
  }
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

async function runScan(root) {
  if (!root) {
    const error = new Error('Nessuna cartella selezionata');
    error.code = 'ENOROOT';
    throw error;
  }
  try {
    return { ok: true, data: await scan(root) };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error.code || 'ESCAN',
        message: error.message || 'Scansione fallita',
        root,
      },
    };
  }
}

function registerIpc() {
  ipcMain.handle('app:state', async () => {
    const current = settings.get();
    return {
      settings: current,
      root: sanitizeRoot(current.rootPath),
      lastSeen: stateStore.get().lastSeen ?? {},
      watch: { active: Boolean(watcher), reason: watchDisabledReason },
      appVersion: app.getVersion(),
      platform: process.platform,
    };
  });

  ipcMain.handle('dialog:pickFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Scegli la cartella con i markdown',
      properties: ['openDirectory'],
      defaultPath: settings.get().rootPath || app.getPath('documents'),
      buttonLabel: 'Usa questa cartella',
    });
    if (result.canceled || result.filePaths.length === 0) return { ok: false, canceled: true };
    return { ok: true, path: path.resolve(result.filePaths[0]) };
  });

  ipcMain.handle('folder:set', async (_event, rootPath) => {
    const resolved = sanitizeRoot(rootPath);
    if (!resolved) {
      return { ok: false, error: { code: 'ENOTDIR', message: 'Cartella non valida o non accessibile' } };
    }
    settings.set({ rootPath: resolved });
    resetCache();
    startWatcher(resolved);
    return runScan(resolved);
  });

  ipcMain.handle('docs:scan', async () => {
    const root = sanitizeRoot(settings.get().rootPath);
    if (!root) {
      return {
        ok: false,
        error: {
          code: 'ENOROOT',
          message: 'La cartella selezionata non esiste più o non è raggiungibile',
          root: settings.get().rootPath,
        },
      };
    }
    return runScan(root);
  });

  ipcMain.handle('docs:read', async (_event, relPath) => {
    const root = sanitizeRoot(settings.get().rootPath);
    try {
      const target = resolveInsideRoot(root, relPath);
      const stat = await fsp.stat(target);
      if (!stat.isFile()) {
        return { ok: false, error: { code: 'EISDIR', message: 'Non è un file' } };
      }
      if (stat.size > MAX_READ_BYTES) {
        return {
          ok: false,
          error: {
            code: 'EFBIG',
            message: `File troppo grande (${(stat.size / 1024 / 1024).toFixed(1)} MB, limite 2 MB)`,
          },
        };
      }
      const buffer = await fsp.readFile(target);
      let content;
      try {
        content = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
      } catch {
        content = new TextDecoder('latin1').decode(buffer);
      }
      return { ok: true, data: { content, mtimeMs: stat.mtimeMs, size: stat.size } };
    } catch (error) {
      return {
        ok: false,
        error: { code: error.code || 'EREAD', message: error.message || 'Lettura fallita' },
      };
    }
  });

  ipcMain.handle('docs:reveal', async (_event, relPath) => {
    try {
      shell.showItemInFolder(resolveInsideRoot(sanitizeRoot(settings.get().rootPath), relPath));
      return { ok: true };
    } catch (error) {
      return { ok: false, error: { message: error.message } };
    }
  });

  ipcMain.handle('docs:openExternal', async (_event, relPath) => {
    try {
      const target = resolveInsideRoot(sanitizeRoot(settings.get().rootPath), relPath);
      const message = await shell.openPath(target);
      return message ? { ok: false, error: { message } } : { ok: true };
    } catch (error) {
      return { ok: false, error: { message: error.message } };
    }
  });

  ipcMain.handle('docs:openUrl', async (_event, url) => {
    try {
      const parsed = new URL(String(url));
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'mailto:') {
        return { ok: false, error: { message: 'Protocollo non consentito' } };
      }
      await shell.openExternal(parsed.toString());
      return { ok: true };
    } catch (error) {
      return { ok: false, error: { message: error.message } };
    }
  });

  ipcMain.handle('settings:update', async (_event, patch) => {
    const allowed = {};
    if (patch && typeof patch === 'object') {
      if (Number.isFinite(patch.refreshMs)) allowed.refreshMs = Math.min(Math.max(15000, patch.refreshMs), 3600000);
      if (typeof patch.watchEnabled === 'boolean') allowed.watchEnabled = patch.watchEnabled;
      if (typeof patch.sortBy === 'string' && ['mtime', 'name', 'status'].includes(patch.sortBy)) {
        allowed.sortBy = patch.sortBy;
      }
      if (typeof patch.showSource === 'boolean') allowed.showSource = patch.showSource;
      if (typeof patch.theme === 'string' && ['dark', 'light'].includes(patch.theme)) allowed.theme = patch.theme;
    }
    const next = settings.set(allowed);
    if ('watchEnabled' in allowed) {
      startWatcher(sanitizeRoot(next.rootPath));
    }
    return { ok: true, settings: next };
  });

  ipcMain.handle('seen:mark', async (_event, payload) => {
    if (!payload || typeof payload.relPath !== 'string') return { ok: false };
    const current = stateStore.get();
    const lastSeen = { ...(current.lastSeen ?? {}) };
    lastSeen[payload.relPath] = Number(payload.mtimeMs) || Date.now();
    stateStore.set({ lastSeen });
    return { ok: true };
  });

  ipcMain.handle('seen:markAll', async (_event, entries) => {
    const current = stateStore.get();
    const lastSeen = { ...(current.lastSeen ?? {}) };
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (entry && typeof entry.relPath === 'string') {
          lastSeen[entry.relPath] = Number(entry.mtimeMs) || Date.now();
        }
      }
    }
    stateStore.set({ lastSeen });
    return { ok: true };
  });

  ipcMain.handle('seen:reset', async () => {
    stateStore.set({ lastSeen: {} });
    return { ok: true };
  });

  ipcMain.handle('app:quit', async () => {
    app.quit();
    return { ok: true };
  });
}

/* ------------------------------------------------------------------ */
/* Window                                                              */
/* ------------------------------------------------------------------ */

function createWindow() {
  const current = settings.get();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 940,
    minHeight: 600,
    backgroundColor: '#0d1016',
    title: APP_NAME,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: true,
      additionalArguments: [`--mdboard-theme=${current.theme || 'dark'}`],
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    const isDevTools = input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i');
    if (isDevTools && input.type === 'keyDown') {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  const paths = userPaths();
  settings = createJsonFile(paths.settings, DEFAULT_SETTINGS);
  stateStore = createJsonFile(paths.state, { lastSeen: {} });
  settings.get();
  stateStore.get();

  Menu.setApplicationMenu(null);
  registerIpc();
  createWindow();

  const root = sanitizeRoot(settings.get().rootPath);
  if (root) startWatcher(root);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  stopWatcher();
  settings?.flush();
  stateStore?.flush();
});
