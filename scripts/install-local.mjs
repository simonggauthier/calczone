// Installs the unpacked build (release/win-unpacked, from `npm run pack`) for the current user,
// without an installer: copies it to %LOCALAPPDATA%\Programs\calczone and adds a Start Menu
// shortcut. `node scripts/install-local.mjs uninstall` removes both. Neither touches the app's
// data (%APPDATA%\calczone, the session), so a reinstall keeps the sheets. Windows only.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const NAME = 'calczone';
// Only the shortcut, which the Start Menu shows, is capitalized, like the window title.
const SHORTCUT_NAME = 'Calczone';
const source = path.resolve(import.meta.dirname, '..', 'release', 'win-unpacked');

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (process.platform !== 'win32') fail('install-local only supports Windows.');

const installDir = path.join(process.env.LOCALAPPDATA, 'Programs', NAME);
const shortcut = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${SHORTCUT_NAME}.lnk`);

// A running calczone.exe locks its folder: renaming it fails with EPERM or EBUSY.
function moveAside(dir) {
  const old = `${dir}.old`;
  fs.rmSync(old, { recursive: true, force: true });
  try {
    fs.renameSync(dir, old);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    if (error.code === 'EPERM' || error.code === 'EBUSY') fail(`${NAME} is running: close it and try again.`);
    throw error;
  }
  return old;
}

// Paths go through the environment, so PowerShell never parses them.
function createShortcut(link, target) {
  const script =
    '$s = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LINK); ' +
    '$s.TargetPath = $env:TARGET; $s.WorkingDirectory = Split-Path $env:TARGET; $s.Save()';
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, LINK: link, TARGET: target },
    stdio: 'inherit',
  });
  if (result.status !== 0) fail('Creating the Start Menu shortcut failed.');
}

function install() {
  if (!fs.existsSync(path.join(source, `${NAME}.exe`))) fail(`No build in ${source}: run \`npm run pack\` first.`);
  const old = moveAside(installDir);
  fs.cpSync(source, installDir, { recursive: true });
  if (old) fs.rmSync(old, { recursive: true, force: true });
  // Recreated rather than overwritten, so its file name's case follows SHORTCUT_NAME.
  fs.rmSync(shortcut, { force: true });
  createShortcut(shortcut, path.join(installDir, `${NAME}.exe`));
  console.log(`Installed ${NAME} in ${installDir}, with a Start Menu shortcut.`);
}

function uninstall() {
  const old = moveAside(installDir);
  if (old) fs.rmSync(old, { recursive: true, force: true });
  fs.rmSync(shortcut, { force: true });
  console.log(old ? `Uninstalled ${NAME}. Its data (sessions) is kept in ${path.join(process.env.APPDATA, NAME)}.` : `${NAME} isn't installed.`);
}

const command = process.argv[2] ?? 'install';
if (command === 'install') install();
else if (command === 'uninstall') uninstall();
else fail(`Unknown command: ${command} (install or uninstall)`);
