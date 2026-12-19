import { app, BrowserWindow, ipcMain, Menu, nativeTheme } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

// Dev runs keep their own data (session included), so they can't overwrite an installed copy's:
// both are named calczone (packaged after productName, dev after package.json's name).
// CALCZONE_USER_DATA overrides both, so the end-to-end test (e2e/) touches neither.
const userDataOverride = process.env.CALCZONE_USER_DATA;
if (userDataOverride) app.setPath('userData', userDataOverride);
else if (!app.isPackaged) app.setPath('userData', path.join(app.getPath('appData'), 'calczone-dev'));

// The autosaved session: the renderer's JSON, stored as-is.
function sessionPath(): string {
  return path.join(app.getPath('userData'), 'session.json');
}

function readSession(): string | null {
  try {
    return fs.readFileSync(sessionPath(), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

// Writes a temporary file and renames it over the session, so a crash mid-write can't leave a
// truncated one. Synchronous, so the async and the unload saves can't interleave.
function writeSession(json: unknown): void {
  if (typeof json !== 'string') throw new TypeError('session must be a string');
  const file = sessionPath();
  fs.writeFileSync(`${file}.tmp`, json);
  fs.renameSync(`${file}.tmp`, file);
}

// Renames the session to session-unreadable-<time>.json, next to it, so a fresh session doesn't
// overwrite one the renderer couldn't read.
function setAsideSession(): void {
  const time = new Date().toISOString().replace(/[:.]/g, '-');
  try {
    fs.renameSync(sessionPath(), path.join(app.getPath('userData'), `session-unreadable-${time}.json`));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

// The window's own background: the tab bar's color (#tab-bar in styles.css, resolved per theme).
// On screens with different scaling, Windows can leave a 1px gap between the menu and the page,
// which would otherwise show white.
function windowBackground(): string {
  return nativeTheme.shouldUseDarkColors ? '#2e2e2e' : '#e0e0e0';
}

function createWindow(): void {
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
}

app.whenReady().then(() => {
  const template: Electron.MenuItemConstructorOptions[] = [
    { label: 'File', submenu: [{ label: 'Exit', role: 'quit' }] },
  ];
  // Dev-only: reload and DevTools, hidden in packaged builds.
  if (!app.isPackaged) {
    template.push({
      label: 'View',
      submenu: [{ role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }],
    });
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));

  ipcMain.handle('app:quit', () => app.quit());
  ipcMain.handle('session:load', () => readSession());
  ipcMain.handle('session:save', (_event, json: unknown) => writeSession(json));
  ipcMain.handle('session:set-aside', () => setAsideSession());
  ipcMain.on('session:save-sync', (event, json: unknown) => {
    try {
      writeSession(json);
    } catch (error) {
      console.error('Saving the session failed:', error);
    }
    event.returnValue = null;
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
