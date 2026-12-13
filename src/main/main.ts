import { app, BrowserWindow, ipcMain, Menu } from 'electron';
import path from 'node:path';

function createWindow(): void {
  const win = new BrowserWindow({
    width: 900,
    height: 650,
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

  createWindow();

  // macOS: re-create a window when the dock icon is clicked and none are open.
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
