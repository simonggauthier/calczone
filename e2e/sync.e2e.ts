// Two devices syncing their session through the PHP backend (php -S on a temporary database):
// each app has its own temporary user data folder. Needs php on the PATH, like npm run
// test:backend. CALCZONE_E2E_SCREENSHOTS=<folder> saves screenshots of the sync UI along the way.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { startPhpServer, type PhpServer } from '../backend/tests/php-server';
import { App, waitFor } from './app-driver';

let server: PhpServer;
let folders: string[];
let apps: App[];

beforeEach(async () => {
  server = await startPhpServer();
  folders = [];
  apps = [];
});

afterEach(async () => {
  for (const app of apps) app.kill();
  for (const folder of folders) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  await server.stop();
});

function userData(): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'calczone-e2e-sync-'));
  folders.push(folder);
  return folder;
}

async function launch(folder: string): Promise<App> {
  const app = await App.launch(folder);
  apps.push(app);
  return app;
}

async function screenshot(app: App, name: string): Promise<void> {
  const folder = process.env.CALCZONE_E2E_SCREENSHOTS;
  if (folder) await app.screenshot(path.join(folder, `${name}.png`));
}

// Quits with exit(); the last push happens on the way out.
async function quit(app: App): Promise<void> {
  await app.enter('exit()');
  expect(await app.waitForExit()).toBe(0);
  expect(app.errors).toEqual([]);
}

it('a session follows its user to another device, and back', async () => {
  // Device A: a session of its own, then connected to the empty server, which takes it.
  const folderA = userData();
  let a = await launch(folderA);
  await a.enterAndWait('title("shared")', 2);
  await a.enterAndWait('a = 7', 2);
  await a.syncConnect(server.url, server.pairingCode('e2e'), 'device A');
  await a.waitForSync('Synced');
  await screenshot(a, 'a-connected');
  await a.closeSyncDialog();
  expect(await a.enterAndWait('b = a * 6', 2)).toEqual(['b = a * 6', 'l3 ← 42']);
  await quit(a); // pushed on quit, before the 5 s debounce

  // Device B, connected with a second code: the window reloads with A's session, its own kept
  // aside.
  const folderB = userData();
  const b = await launch(folderB);
  await b.enterAndWait('c = 1', 2);
  const sessionB = path.join(folderB, 'session.json');
  await waitFor('B\'s own session saved', async () => (fs.existsSync(sessionB) && fs.readFileSync(sessionB, 'utf8').includes('c = 1') ? true : undefined));
  if (process.env.CALCZONE_E2E_SCREENSHOTS) {
    await b.evaluate(`document.querySelector('.sync-indicator').click()`);
    await screenshot(b, 'b-connect-form');
  }
  await b.syncConnect(server.url, server.pairingCode('e2e'), 'device B');
  await waitFor('A\'s session on B', async () => ((await b.tabTitles()).includes('shared') ? true : undefined));
  await b.waitForSync('Synced');
  await b.closeSyncDialog();
  // Then A's exit(), and its result if it arrived before the quit.
  expect((await b.lines()).slice(0, 7)).toEqual(['title("shared")', 'l1 ← "shared"', 'a = 7', 'l2 ← 7', 'b = a * 6', 'l3 ← 42', 'exit()']);
  const aside = fs.readdirSync(folderB).find((file) => file.startsWith('session-before-sync-'));
  expect(fs.readFileSync(path.join(folderB, aside!), 'utf8')).toContain('c = 1');
  // The interpreter state came along: B goes on with A's variables and numbering.
  const [entry, result] = await b.enterAndWait('b + 1', 2);
  expect([entry, result]).toEqual(['b + 1', expect.stringMatching(/^l[45] ← 43$/)]);
  await screenshot(b, 'b-synced');
  await quit(b);

  // A again: no changes of its own, so it takes B's newer session at launch.
  a = await launch(folderA);
  await a.waitForSync('Synced');
  expect(await a.lines()).toContain(result);
  await a.evaluate(`document.querySelector('.sync-indicator').click()`);
  await screenshot(a, 'a-dialog');
  expect(a.errors).toEqual([]);
});
