// End-to-end smoke test of the built app (npm run test:e2e builds it first): what the DOM tests
// can't reach. Main and preload, the session file, the CSP, Vite's worker bundling, quitting and
// relaunching. The app keeps its data in a temporary folder, never the dev session.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { App } from './app-driver';

let userData: string;
let app: App | undefined;

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'calczone-e2e-'));
});

afterEach(() => {
  app?.kill();
  app = undefined;
  // Chromium can hold files in it for a moment after exiting.
  fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

it('evaluates entries, quits with exit(), and restores the sheet on relaunch', async () => {
  app = await App.launch(userData);
  expect(await app.tabTitles()).toEqual(['⭐ Journal', 'Sheet 1']);

  // The worker evaluates: results, a variable, a user function, a built-in that posts to the UI.
  expect(await app.enterAndWait('title("smoke")', 2)).toEqual(['title("smoke")', 'l1 ← "smoke"']);
  expect(await app.activeTitle()).toBe('smoke');
  expect(await app.enterAndWait('a = 2 + 3', 2)).toEqual(['a = 2 + 3', 'l2 ← 5']);
  expect(await app.enterAndWait('sq(x: number) -> number = pow(x, 2)', 2)).toEqual([
    'sq(x: number) -> number = pow(x, 2)',
    'l3 ← <user function sq(x: number) -> number = pow(x, 2)>',
  ]);
  expect(await app.enterAndWait('sq(a)', 2)).toEqual(['sq(a)', 'l4 ← 25']);
  const lines = await app.lines();

  // exit() quits through the preload and main; the session is saved on the way out.
  await app.enter('exit()');
  expect(await app.waitForExit()).toBe(0);
  expect(app.errors).toEqual([]);
  expect(fs.existsSync(path.join(userData, 'session.json'))).toBe(true);

  // Relaunched, the sheet is back as it was, its interpreter state included: the variable, the
  // function, the results and the label numbering.
  app = await App.launch(userData);
  expect(await app.tabTitles()).toEqual(['⭐ Journal', 'smoke']);
  expect(await app.activeTitle()).toBe('smoke');
  // exit()'s own result (l5 ← undefined) is saved only if it arrived before the quit.
  expect((await app.lines()).slice(0, lines.length + 1)).toEqual([...lines, 'exit()']);
  expect(await app.enterAndWait('sq(a) + l4', 2)).toEqual(['sq(a) + l4', 'l6 ← 50']);
  expect(app.errors).toEqual([]);
});
