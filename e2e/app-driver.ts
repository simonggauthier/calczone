// Drives the built app (dist/) for end-to-end tests: launches Electron with a user data folder of
// its own, then talks to the page over the Chrome DevTools Protocol with Node's WebSocket, typing
// and reading as the user does. No Playwright: the protocol calls needed are few.

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
// In Node, the electron package's main export is the path to its binary.
const electronBinary = createRequire(import.meta.url)('electron') as string;

// Polls `check` until it returns something other than undefined, or throws after `timeout` ms
// with the last error (or `what`).
export async function waitFor<T>(what: string, check: () => Promise<T | undefined>, timeout = 10_000): Promise<T> {
  const deadline = Date.now() + timeout;
  let lastError: unknown;
  for (;;) {
    try {
      const value = await check();
      if (value !== undefined) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}${lastError ? `: ${String(lastError)}` : ''}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

interface CdpMessage {
  id?: number;
  method?: string;
  params?: any;
  result?: any;
  error?: { message: string };
}

// A launched calczone: its process and a CDP connection to its page.
export class App {
  // What the page reported as errors: exceptions, console.error, and browser log errors (CSP
  // violations among them).
  readonly errors: string[] = [];
  private readonly process: ChildProcess;
  private readonly exited: Promise<number | null>;
  private socket!: WebSocket;
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (result: any) => void; reject: (error: Error) => void }>();

  private constructor(process: ChildProcess) {
    this.process = process;
    this.exited = new Promise((resolve) => process.once('exit', (code) => resolve(code)));
  }

  // Launches the built app with `userData` as its data folder, and waits until its page has a
  // sheet's console.
  static async launch(userData: string): Promise<App> {
    const env: NodeJS.ProcessEnv = { ...process.env, CALCZONE_USER_DATA: userData };
    delete env.ELECTRON_RUN_AS_NODE; // set in Claude Code's VS Code terminal: it would run as Node
    const child = spawn(electronBinary, [root, '--remote-debugging-port=0', '--remote-allow-origins=*'], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const app = new App(child);
    try {
      const port = await app.debuggingPort();
      const target = await waitFor('the page target', async () => {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`);
        const targets = (await response.json()) as { type: string; url: string; webSocketDebuggerUrl: string }[];
        return targets.find((t) => t.type === 'page' && t.url.endsWith('index.html'));
      });
      await app.connect(target.webSocketDebuggerUrl);
      await app.send('Runtime.enable');
      await app.send('Log.enable');
      // The window may not have the OS focus: the page still behaves as if it had.
      await app.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await waitFor('a sheet', () => app.evaluate(`document.querySelector('${INPUT}') ? true : undefined`));
      return app;
    } catch (error) {
      app.kill();
      throw error;
    }
  }

  // Electron prints `DevTools listening on ws://127.0.0.1:<port>/...` to stderr once the port is
  // chosen (port 0: any free one).
  private debuggingPort(): Promise<number> {
    return new Promise((resolve, reject) => {
      let stderr = '';
      const timer = setTimeout(() => reject(new Error(`No DevTools port printed. stderr:\n${stderr}`)), 15_000);
      this.process.stderr!.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
        const match = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(stderr);
        if (match) {
          clearTimeout(timer);
          resolve(Number(match[1]));
        }
      });
      this.process.stdout!.resume(); // drained, so a full pipe never blocks the app
      this.process.once('exit', (code) => reject(new Error(`The app exited (${code}). stderr:\n${stderr}`)));
    });
  }

  private connect(url: string): Promise<void> {
    this.socket = new WebSocket(url);
    this.socket.addEventListener('message', (event) => this.receive(JSON.parse(String(event.data)) as CdpMessage));
    this.socket.addEventListener('close', () => {
      for (const { reject } of this.pending.values()) reject(new Error('The page closed'));
      this.pending.clear();
    });
    return new Promise((resolve, reject) => {
      this.socket.addEventListener('open', () => resolve(), { once: true });
      this.socket.addEventListener('error', () => reject(new Error(`Can't connect to ${url}`)), { once: true });
    });
  }

  private receive(message: CdpMessage): void {
    if (message.id !== undefined) {
      const call = this.pending.get(message.id);
      this.pending.delete(message.id);
      if (message.error) call?.reject(new Error(message.error.message));
      else call?.resolve(message.result);
      return;
    }
    const { params } = message;
    if (message.method === 'Runtime.exceptionThrown') {
      this.errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    } else if (message.method === 'Runtime.consoleAPICalled' && params.type === 'error') {
      this.errors.push(params.args.map((arg: any) => arg.value ?? arg.description).join(' '));
    } else if (message.method === 'Log.entryAdded' && params.entry.level === 'error') {
      this.errors.push(params.entry.text);
    }
  }

  send(method: string, params: object = {}): Promise<any> {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  // Evaluates `expression` in the page and returns its value (JSON-serializable).
  async evaluate(expression: string): Promise<any> {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', { expression, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  // The tab titles, the journal's first, and the active one's.
  async tabTitles(): Promise<string[]> {
    return this.evaluate(`[...document.querySelectorAll('.tab-title')].map((t) => t.textContent)`);
  }

  async activeTitle(): Promise<string> {
    return this.evaluate(`document.querySelector('.tab.active .tab-title').textContent`);
  }

  // The active sheet's output lines, as shown.
  async lines(): Promise<string[]> {
    return this.evaluate(`[...document.querySelectorAll('${PANEL} .console-line')].map((l) => l.textContent)`);
  }

  // Types `code` into the active sheet's input as real key input, then presses Enter.
  async enter(code: string): Promise<void> {
    await this.evaluate(`document.querySelector('${INPUT}').focus()`);
    await this.send('Input.insertText', { text: code });
    await this.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  }

  // Enters `code` and waits until the output has `count` more lines than before; returns the
  // new ones.
  async enterAndWait(code: string, count: number): Promise<string[]> {
    const before = (await this.lines()).length;
    await this.enter(code);
    return waitFor(`${count} lines after ${code}`, async () => {
      const lines = await this.lines();
      return lines.length >= before + count ? lines.slice(before) : undefined;
    });
  }

  // Opens the sync dialog as a click on the indicator does (File > Sync… is a native menu, out of
  // the page's reach), fills its connect form and clicks Connect.
  async syncConnect(server: string, code: string, deviceName: string): Promise<void> {
    await this.evaluate(`(() => {
      document.querySelector('.sync-indicator').click();
      const inputs = document.querySelectorAll('.sync-dialog input');
      ${JSON.stringify([server, code, deviceName])}.forEach((value, i) => { inputs[i].value = value; });
      document.querySelector('.sync-connect').click();
    })()`);
  }

  // Closes the sync dialog, which as a modal keeps the sheet from being typed into.
  async closeSyncDialog(): Promise<void> {
    await this.evaluate(`document.querySelector('.sync-dialog').close()`);
  }

  // What the sync indicator says ('' while hidden), and the dialog's error and notice, if shown.
  async syncState(): Promise<{ indicator: string; error: string | null; notice: string | null }> {
    return this.evaluate(`({
      indicator: document.querySelector('.sync-indicator')?.hidden ? '' : document.querySelector('.sync-indicator')?.textContent ?? '',
      error: document.querySelector('.sync-error')?.textContent ?? null,
      notice: document.querySelector('.sync-notice')?.textContent ?? null,
    })`);
  }

  // Waits until the sync indicator says `text`; throws with the dialog's error otherwise.
  async waitForSync(text: string, timeout = 10_000): Promise<void> {
    await waitFor(
      `the sync indicator to say ${text}`,
      async () => {
        const state = await this.syncState();
        if (state.error) throw new Error(state.error);
        return state.indicator === text ? true : undefined;
      },
      timeout,
    );
  }

  // Saves a PNG of the page.
  async screenshot(file: string): Promise<void> {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
  }

  // Resolves with the exit code once the app has exited, or throws after `timeout` ms.
  async waitForExit(timeout = 10_000): Promise<number | null> {
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('The app did not exit')), timeout);
    });
    try {
      return await Promise.race([this.exited, timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }

  // Ends this app's process tree if it still runs (never another calczone or Electron).
  kill(): void {
    if (this.process.exitCode !== null || this.process.signalCode !== null || this.process.pid === undefined) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(this.process.pid), '/T', '/F']);
    else this.process.kill('SIGKILL');
  }
}

const PANEL = '.tab-panel:not([hidden])';
const INPUT = `${PANEL} .console-input`;
