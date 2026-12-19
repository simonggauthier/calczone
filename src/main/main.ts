import { app, BrowserWindow, ipcMain, Menu, nativeTheme, safeStorage } from 'electron';
import os from 'node:os';
import path from 'node:path';
import { LANGUAGE_VERSION } from '../language/version';
import type { SyncStatus } from '../shared/api';
import { SessionStore } from './session-store';
import { SessionSync } from './sync/session-sync';

// Dev runs keep their own data (session included), so they can't overwrite an installed copy's:
// both are named calczone (packaged after productName, dev after package.json's name).
// CALCZONE_USER_DATA overrides both, so the end-to-end test (e2e/) touches neither.
const userDataOverride = process.env.CALCZONE_USER_DATA;
if (userDataOverride) app.setPath('userData', userDataOverride);
else if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'calczone-dev'));

// The window's own background: the tab bar's color (#tab-bar in styles.css, resolved per theme).
// On screens with different scaling, Windows can leave a 1px gap between the menu and the page,
// which would otherwise show white.
function windowBackground(): string {
  return nativeTheme.shouldUseDarkColors ? '#2e2e2e' : '#e0e0e0';
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 900,
    height: 650,
    title: 'Calczone', // the page title, shown until it loads
    backgroundColor: windowBackground(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  return win;
}

// Sends a message to every window's page.
function broadcast(channel: string, ...args: unknown[]): void {
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send(channel, ...args);
}

// What an ipcMain.handle error reaches the page as: the message, without the error's stack.
function forPage<T>(run: () => Promise<T>): Promise<T> {
  return run().catch((error: unknown) => {
    throw new Error((error as Error).message);
  });
}

app.whenReady().then(() => {
  const store = new SessionStore(app.getPath('userData'));
  const sync = new SessionSync({
    folder: app.getPath('userData'),
    store,
    encryption: {
      isAvailable: () => safeStorage.isEncryptionAvailable(),
      encrypt: (text) => safeStorage.encryptString(text),
      decrypt: (data) => safeStorage.decryptString(data),
    },
    language: LANGUAGE_VERSION,
  });
  sync.onStatus((status: SyncStatus) => broadcast('sync:status', status));

  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [{ label: 'Sync…', click: () => broadcast('sync:open') }, { type: 'separator' }, { label: 'Exit', role: 'quit' }],
    },
  ];
  // Dev-only: reload and DevTools, hidden in packaged builds.
  if (!app.isPackaged) {
    template.push({
      label: 'View',
      submenu: [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }],
    });
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));

  // Saves the page's session, unless sync is replacing it (see SessionSync.acceptsSaves).
  const save = (json: unknown): void => {
    if (!sync.acceptsSaves) return;
    store.write(json);
    sync.saved();
  };

  ipcMain.handle('app:quit', () => app.quit());
  ipcMain.handle('session:load', () => sync.load());
  ipcMain.handle('session:save', (_event, json: unknown) => save(json));
  ipcMain.handle('session:set-aside', () => sync.setAside());
  ipcMain.on('session:save-sync', (event, json: unknown) => {
    try {
      save(json);
    } catch (error) {
      console.error('Saving the session failed:', error);
    }
    event.returnValue = null;
  });

  ipcMain.handle('sync:status', () => sync.status());
  ipcMain.handle('sync:connect', (event, server: unknown, code: unknown, deviceName: unknown) =>
    forPage(async () => {
      if (typeof server !== 'string' || typeof code !== 'string' || typeof deviceName !== 'string') {
        throw new TypeError('connect takes three strings');
      }
      const { reload } = await sync.connect(server, code, deviceName.trim() || os.hostname());
      // The server had a session: the page loads it (and its own was kept aside).
      if (reload) BrowserWindow.fromWebContents(event.sender)?.reload();
    }),
  );
  ipcMain.handle('sync:pair', (event, server: unknown, user: unknown, secret: unknown) =>
    forPage(async () => {
      if (typeof server !== 'string' || typeof user !== 'string' || typeof secret !== 'string') {
        throw new TypeError('pair takes three strings');
      }
      const { reload } = await sync.pair(server, user, secret, os.hostname());
      if (reload) BrowserWindow.fromWebContents(event.sender)?.reload();
    }),
  );
  ipcMain.handle('sync:pairing-code', () => forPage(() => sync.createPairingCode()));
  ipcMain.handle('sync:disconnect', () => forPage(() => sync.disconnect()));

  // A last push before quitting, after the page's own last save (windows close first). app.quit()
  // again would be ignored once quitting was prevented: exit() ends it, with nothing left open.
  app.on('will-quit', (event) => {
    event.preventDefault();
    sync
      .flush(2_000)
      .catch((error: unknown) => console.error('The last sync failed:', error))
      .finally(() => app.exit());
  });

  createWindow();

  nativeTheme.on('updated', () => {
    for (const win of BrowserWindow.getAllWindows()) win.setBackgroundColor(windowBackground());
  });

  // macOS: re-create a window when the dock icon is clicked and none are open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
