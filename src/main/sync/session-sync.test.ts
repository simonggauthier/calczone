// SessionSync against an in-memory server, on a temporary user data folder. Timers are fake:
// pushes wait pushDelayMs, retries much longer.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncStatus } from '../../shared/api';
import { SessionStore } from '../session-store';
import { ApiError, OfflineError, type PutResult, type ServerSession } from './api-client';
import type { Encryption } from './device-key';
import { SessionSync, type SyncServer } from './session-sync';

const LANGUAGE = 5;
const PUSH_DELAY = 5_000;

// The server, as SessionSync sees it: one user's session, by revision.
class FakeServer implements SyncServer {
  session: ServerSession | null = null;
  offline = false;
  revoked = false;
  puts = 0;
  private devices = 0;

  // Another device saves.
  saveFromElsewhere(session: string, language = LANGUAGE): void {
    this.session = { revision: (this.session?.revision ?? 0) + 1, language, updatedAt: 0, updatedBy: 'the desktop', session };
  }

  async register(code: string): Promise<string> {
    this.check();
    if (code !== 'GOOD1-CODE2') throw new ApiError(403, 'the pairing code is wrong, used or expired');
    return `device-${++this.devices}`;
  }

  async adminPairingCode(_user: string, adminToken: string): Promise<{ code: string; expiresAt: number }> {
    this.check();
    if (adminToken !== 'the-admin-token') throw new ApiError(401, 'a wrong or missing admin token');
    return { code: 'GOOD1-CODE2', expiresAt: 1 };
  }

  async createPairingCode(): Promise<{ code: string; expiresAt: number }> {
    this.check();
    return { code: 'NEXT1-CODE2', expiresAt: 1 };
  }

  async revokeSelf(): Promise<void> {
    this.check();
    this.revoked = true;
  }

  async getSession(): Promise<ServerSession | null> {
    this.check();
    return this.session && { ...this.session };
  }

  async putSession(baseRevision: number | null, language: number, session: string): Promise<PutResult> {
    this.check();
    this.puts++;
    const current = this.session;
    if (current && current.language > language) return { ok: false, reason: 'newer-language', revision: current.revision, language: current.language };
    if ((current?.revision ?? null) !== baseRevision) {
      return { ok: false, reason: 'conflict', revision: current?.revision ?? null, language: current?.language ?? null };
    }
    this.session = { revision: (current?.revision ?? 0) + 1, language, updatedAt: 0, updatedBy: 'this laptop', session };
    return { ok: true, revision: this.session.revision };
  }

  private check(): void {
    if (this.offline) throw new OfflineError("Can't reach the sync server: offline");
    if (this.revoked) throw new ApiError(401, 'unknown device');
  }
}

// Stands in for safeStorage.
const encryption: Encryption = {
  isAvailable: () => true,
  encrypt: (text) => Buffer.from(`enc:${text}`),
  decrypt: (data) => data.toString().slice(4),
};

let folder: string;
let store: SessionStore;
let server: FakeServer;
let statuses: SyncStatus[];

function newSync(options: { encryption?: Encryption } = {}): SessionSync {
  const sync = new SessionSync({
    folder,
    store,
    encryption: options.encryption ?? encryption,
    language: LANGUAGE,
    connectTo: () => server,
    pushDelayMs: PUSH_DELAY,
  });
  sync.onStatus((status) => statuses.push(status));
  return sync;
}

// Runs pending timers up to `ms` from now, and the promises they start.
async function advance(ms = PUSH_DELAY): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

// A sync connected to the empty server, which then has `local` as revision 1.
async function connected(local = '{"v":1}'): Promise<SessionSync> {
  store.write(local);
  const sync = newSync();
  expect(await sync.connect('http://localhost:8080', 'GOOD1-CODE2', 'this laptop')).toEqual({ reload: false });
  await advance(0);
  expect(server.session?.session).toBe(local);
  return sync;
}

// The page saves its session, as main does on session:save.
function save(sync: SessionSync, json: string): void {
  store.write(json);
  sync.saved();
}

function files(): string[] {
  return fs.readdirSync(folder).sort();
}

function copy(kind: string): string {
  const name = files().find((file) => file.startsWith(`session-${kind}-`));
  expect(name).toBeDefined();
  return fs.readFileSync(path.join(folder, name!), 'utf8');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'calczone-sync-'));
  store = new SessionStore(folder);
  server = new FakeServer();
  statuses = [];
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(folder, { recursive: true, force: true });
});

describe('not connected', () => {
  it('loads and saves locally only', async () => {
    store.write('{"v":1}');
    const sync = newSync();
    expect(sync.status()).toEqual({ state: 'off' });
    expect(await sync.load()).toBe('{"v":1}');
    save(sync, '{"v":2}');
    await advance();
    expect(server.puts).toBe(0);
    expect(files()).toEqual(['session.json']);
  });
});

describe('connecting', () => {
  it('pushes this session to a server that has none', async () => {
    const sync = await connected('{"v":1}');
    expect(sync.status()).toMatchObject({ state: 'synced', server: 'http://localhost:8080', deviceName: 'this laptop' });
    expect(files()).toEqual(['device-key.bin', 'session.json', 'sync.json']);
    expect(fs.readFileSync(path.join(folder, 'device-key.bin'), 'utf8')).toMatch(/^enc:-----BEGIN PRIVATE KEY-----/);
    expect(JSON.parse(fs.readFileSync(path.join(folder, 'sync.json'), 'utf8'))).toMatchObject({
      server: 'http://localhost:8080',
      deviceId: 'device-1',
      baseRevision: 1,
    });
  });

  it("takes the server's session, keeping this one aside, and drops the page's saves until it reloads", async () => {
    server.saveFromElsewhere('{"from":"desktop"}');
    store.write('{"v":1}');
    const sync = newSync();
    expect(await sync.connect('http://localhost:8080', 'GOOD1-CODE2', 'this laptop')).toEqual({ reload: true });
    expect(store.read()).toBe('{"from":"desktop"}');
    expect(copy('before-sync')).toBe('{"v":1}');
    expect(sync.status().notice).toMatch(/^This device's session from before connecting is in session-before-sync-.*\.json\.$/);
    expect(sync.acceptsSaves).toBe(false);

    server.offline = true; // the reloaded page's load doesn't ask the server again
    expect(await sync.load()).toBe('{"from":"desktop"}');
    expect(sync.acceptsSaves).toBe(true);
    server.offline = false;
    save(sync, '{"from":"desktop","v":2}');
    await advance();
    expect(server.session).toMatchObject({ revision: 2, session: '{"from":"desktop","v":2}' });
  });

  it('pairs with a pairing code, or with the admin token by asking the admin API for one', async () => {
    store.write('{"v":1}');
    const byCode = newSync();
    expect(await byCode.pair('http://localhost:8080', 'simon', ' GOOD1-CODE2 ', 'laptop')).toEqual({ reload: false });
    expect(byCode.status()).toMatchObject({ server: 'http://localhost:8080', deviceName: 'laptop' });
    await expect(byCode.pair('http://localhost:8080', 'simon', 'the-admin-token', 'laptop')).rejects.toThrow('Already connected: disconnect first');

    fs.rmSync(path.join(folder, 'sync.json'));
    const byToken = newSync();
    await expect(byToken.pair('http://localhost:8080', 'simon', 'not-the-admin-token', 'desktop')).rejects.toThrow('a wrong or missing admin token');
    expect(await byToken.pair('http://localhost:8080', 'simon', 'the-admin-token', 'desktop')).toEqual({ reload: true });
    expect(byToken.status()).toMatchObject({ state: 'synced', deviceName: 'desktop' });
  });

  it('keeps no copy when this session is the same as the server one', async () => {
    server.saveFromElsewhere('{"v":1}');
    store.write('{"v":1}');
    const sync = newSync();
    await sync.connect('http://localhost:8080', 'GOOD1-CODE2', 'this laptop');
    expect(files()).toEqual(['device-key.bin', 'session.json', 'sync.json']);
    expect(sync.status().notice).toBeUndefined();
  });

  it('refuses a wrong code, a plain http server elsewhere, a missing name, and no encryption', async () => {
    const sync = newSync();
    await expect(sync.connect('http://localhost:8080', 'WRONG', 'x')).rejects.toThrow('the pairing code is wrong, used or expired');
    await expect(sync.connect('http://example.com', 'GOOD1-CODE2', 'x')).rejects.toThrow('The server must use https (http only for localhost)');
    await expect(sync.connect('https://example.com', 'GOOD1-CODE2', ' ')).rejects.toThrow('Give this device a name');
    const unencrypted = newSync({ encryption: { ...encryption, isAvailable: () => false } });
    await expect(unencrypted.connect('https://example.com', 'GOOD1-CODE2', 'x')).rejects.toThrow(/can't encrypt/);
    expect(files()).toEqual([]);
    expect(sync.status()).toEqual({ state: 'off' });
  });

  it("doesn't take a session from a newer language version", async () => {
    server.saveFromElsewhere('{"new":1}', LANGUAGE + 1);
    store.write('{"v":1}');
    const sync = newSync();
    expect(await sync.connect('https://example.com', 'GOOD1-CODE2', 'x')).toEqual({ reload: false });
    expect(store.read()).toBe('{"v":1}');
    expect(sync.status()).toMatchObject({ state: 'attention', message: expect.stringMatching(/newer calczone \(language version 6, this one is 5\)/) });
  });
});

describe('saving', () => {
  it('pushes a few seconds after a save, once for several', async () => {
    const sync = await connected();
    save(sync, '{"v":2}');
    expect(sync.status().state).toBe('pending');
    save(sync, '{"v":3}');
    await advance(PUSH_DELAY - 1);
    expect(server.session?.revision).toBe(1);
    await advance(1);
    expect(server.session).toMatchObject({ revision: 2, session: '{"v":3}' });
    expect(sync.status().state).toBe('synced');
  });

  it("doesn't push a save that changed nothing", async () => {
    const sync = await connected('{"v":1}');
    save(sync, '{"v":1}');
    await advance();
    expect(server.puts).toBe(1);
  });

  it('keeps the other device session aside when both changed, then pushes this one', async () => {
    const sync = await connected();
    server.saveFromElsewhere('{"from":"desktop"}');
    save(sync, '{"v":2}');
    await advance();
    expect(server.session).toMatchObject({ revision: 3, session: '{"v":2}' });
    expect(copy('server')).toBe('{"from":"desktop"}');
    expect(sync.status()).toMatchObject({
      state: 'synced',
      notice: expect.stringMatching(/^Both devices changed the session: kept this one\. The server's, from the desktop, is in session-server-/),
    });
  });

  it('retries while offline, then pushes', async () => {
    const sync = await connected();
    server.offline = true;
    save(sync, '{"v":2}');
    await advance();
    expect(sync.status()).toMatchObject({ state: 'offline', message: "Can't reach the sync server: offline" });
    await advance(15_000);
    expect(sync.status().state).toBe('offline'); // still: tries again later
    server.offline = false;
    await advance(30_000);
    expect(server.session).toMatchObject({ revision: 2, session: '{"v":2}' });
    expect(sync.status()).toMatchObject({ state: 'synced' });
    expect(sync.status().message).toBeUndefined();
  });

  it('stops when the server refuses this device', async () => {
    const sync = await connected();
    server.revoked = true;
    save(sync, '{"v":2}');
    await advance();
    expect(sync.status()).toMatchObject({ state: 'attention', message: expect.stringMatching(/^The server refused this device \(unknown device\)/) });
    server.revoked = false;
    save(sync, '{"v":3}');
    await advance(600_000);
    expect(server.session?.revision).toBe(1);
  });

  it("stops before overwriting a newer language's session", async () => {
    const sync = await connected();
    server.saveFromElsewhere('{"new":1}', LANGUAGE + 1);
    save(sync, '{"v":2}');
    await advance();
    expect(server.session).toMatchObject({ session: '{"new":1}' });
    expect(sync.status().state).toBe('attention');
  });

  it('flush() pushes at once, for quitting', async () => {
    const sync = await connected();
    save(sync, '{"v":2}');
    await sync.flush(2_000);
    expect(server.session).toMatchObject({ revision: 2, session: '{"v":2}' });
  });
});

describe('launching', () => {
  // Connected, then the app quits: a new SessionSync reads sync.json, as the next launch does.
  async function relaunched(): Promise<SessionSync> {
    await connected('{"v":1}');
    return newSync();
  }

  it("takes the server's newer session when this one has no changes", async () => {
    const sync = await relaunched();
    server.saveFromElsewhere('{"from":"desktop"}');
    expect(await sync.load()).toBe('{"from":"desktop"}');
    expect(store.read()).toBe('{"from":"desktop"}');
    expect(sync.status().state).toBe('synced');
    save(sync, '{"from":"desktop"}'); // the page saves what it loaded: nothing to push
    await advance();
    expect(server.puts).toBe(1);
  });

  it('keeps this session when both changed, and pushes it', async () => {
    await connected('{"v":1}');
    store.write('{"v":2}'); // saved, but quit before the push
    const sync = newSync();
    server.saveFromElsewhere('{"from":"desktop"}');
    expect(await sync.load()).toBe('{"v":2}');
    await advance(0);
    expect(server.session).toMatchObject({ revision: 3, session: '{"v":2}' });
    expect(copy('server')).toBe('{"from":"desktop"}');
  });

  it('pushes changes that were saved while offline', async () => {
    await connected('{"v":1}');
    store.write('{"v":2}');
    const sync = newSync();
    expect(await sync.load()).toBe('{"v":2}');
    await advance(0);
    expect(server.session).toMatchObject({ revision: 2, session: '{"v":2}' });
  });

  it('starts offline from the local session', async () => {
    const sync = await relaunched();
    server.offline = true;
    expect(await sync.load()).toBe('{"v":1}');
    expect(sync.status().state).toBe('offline');
  });

  it("doesn't take a session from a newer language version", async () => {
    const sync = await relaunched();
    server.saveFromElsewhere('{"new":1}', LANGUAGE + 1);
    expect(await sync.load()).toBe('{"v":1}');
    expect(sync.status().state).toBe('attention');
  });

  it('pushes this session to a server that lost its own', async () => {
    const sync = await relaunched();
    server.session = null;
    expect(await sync.load()).toBe('{"v":1}');
    await advance(0);
    expect(server.session).toMatchObject({ revision: 1, session: '{"v":1}' });
  });

  it("needs connecting again when the device key can't be read", async () => {
    await connected();
    const sync = newSync({ encryption: { ...encryption, decrypt: () => 'garbage' } });
    expect(sync.status()).toMatchObject({ state: 'attention', message: expect.stringMatching(/key can't be read/) });
    expect(await sync.load()).toBe('{"v":1}');
  });

  it('after an unreadable session is set aside, keeps the server one aside too', async () => {
    const sync = await relaunched();
    sync.setAside();
    expect(copy('unreadable')).toBe('{"v":1}');
    save(sync, '{"fresh":1}');
    await advance();
    expect(server.session).toMatchObject({ revision: 2, session: '{"fresh":1}' });
    expect(copy('server')).toBe('{"v":1}');
  });
});

describe('pairing and disconnecting', () => {
  it('makes a code for another device', async () => {
    const sync = await connected();
    expect(await sync.createPairingCode()).toEqual({ code: 'NEXT1-CODE2', expiresAt: 1 });
    await expect(newSync().createPairingCode()).resolves.toBeDefined(); // after a relaunch too
  });

  it('revokes this device and forgets the server', async () => {
    const sync = await connected();
    await sync.disconnect();
    expect(server.revoked).toBe(true);
    expect(files()).toEqual(['session.json']);
    expect(sync.status()).toEqual({ state: 'off' });
    save(sync, '{"v":2}');
    await advance();
    expect(server.puts).toBe(1);
    await expect(sync.createPairingCode()).rejects.toThrow('Not connected');
  });

  it("forgets the server even when it can't be reached, and says to revoke there", async () => {
    const sync = await connected();
    server.offline = true;
    await sync.disconnect();
    expect(files()).toEqual(['session.json']);
    expect(sync.status()).toEqual({ state: 'off', notice: expect.stringMatching(/revoke this device there \(admin\.php device:revoke device-1\)/) });
  });
});
