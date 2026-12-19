// Runs the backend with PHP's built-in server on a temporary database, for the backend's tests and
// the end-to-end sync test. Needs `php` (8.1+, with pdo_sqlite and openssl) on the PATH.

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const backend = path.resolve(import.meta.dirname, '..');

export interface PhpServer {
  url: string; // http://127.0.0.1:<port>, no trailing slash
  // Runs bin/admin.php on the same database; returns its output, or throws with its error.
  admin(...args: string[]): string;
  // A new pairing code for `user` (created first if needed).
  pairingCode(user: string): string;
  stop(): Promise<void>;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

// `env`: extra settings (CALCZONE_MAX_BODY, CALCZONE_CODE_LIFETIME).
export async function startPhpServer(env: Record<string, string> = {}): Promise<PhpServer> {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'calczone-backend-'));
  const serverEnv = { ...process.env, CALCZONE_DB: path.join(folder, 'calczone.sqlite'), ...env };
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const php: ChildProcess = spawn('php', ['-S', `127.0.0.1:${port}`, path.join(backend, 'public', 'index.php')], {
    env: serverEnv,
    stdio: 'ignore',
  });
  const exited = new Promise<void>((resolve) => php.once('exit', () => resolve()));

  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      await fetch(`${url}/v1/`);
      break;
    } catch {
      if (php.exitCode !== null || Date.now() > deadline) throw new Error('The PHP server did not start (is php on the PATH?)');
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  const admin = (...args: string[]): string => {
    const result = spawnSync('php', [path.join(backend, 'bin', 'admin.php'), ...args], { env: serverEnv, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`admin.php ${args.join(' ')} failed: ${result.stderr}`);
    return result.stdout;
  };

  return {
    url,
    admin,
    pairingCode(user) {
      let output: string;
      try {
        output = admin('code', user);
      } catch {
        output = admin('user:add', user);
      }
      return /Pairing code: (\S+)/.exec(output)![1];
    },
    async stop() {
      php.kill();
      await exited;
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
