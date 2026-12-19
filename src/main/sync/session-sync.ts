// Syncs the session with a calczone server (backend/), local first: the app always works from
// session.json, offline too. Each save is pushed a few seconds later; at launch the server's copy
// is taken when it's newer and this device has no changes of its own. Conflicts keep this
// device's session and save the server's next to it. A session from a newer language version on
// the server is never taken nor overwritten: syncing waits for calczone to be updated.
//
// State in the user data folder: sync.json (the server, this device, and the revision the local
// session is based on, with its content's hash) and device-key.bin (the encrypted private key).
// No Electron imports: main.ts passes safeStorage in, and tests a fake server.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PairingCodeInfo, SyncStatus } from '../../shared/api';
import { readIfExists, writeAtomic, type SessionStore } from '../session-store';
import { ApiError, checkServerUrl, OfflineError, SyncClient, type Credentials, type ServerSession } from './api-client';
import { DeviceKey, type Encryption } from './device-key';

// What SessionSync needs of the server: SyncClient's requests.
export type SyncServer = Pick<SyncClient, 'register' | 'adminPairingCode' | 'createPairingCode' | 'revokeSelf' | 'getSession' | 'putSession'>;

// A pairing code as shown (XXXXX-XXXXX), or typed without its dash.
const PAIRING_CODE = /^[A-Za-z0-9]{5}-?[A-Za-z0-9]{5}$/;

interface SyncSettings {
  server: string;
  deviceId: string;
  deviceName: string;
  // The server's revision the local session was last equal to, and the hash of that content: the
  // local session has changes of its own when its hash differs. Null: not on the server yet.
  baseRevision: number | null;
  baseHash: string | null;
}

export interface SessionSyncOptions {
  folder: string; // the user data folder
  store: SessionStore;
  encryption: Encryption;
  language: number; // LANGUAGE_VERSION
  connectTo?: (server: string, credentials?: Credentials) => SyncServer;
  pushDelayMs?: number; // after a save
  launchTimeoutMs?: number; // the launch can't wait long on an unreachable server
}

// Waits between attempts while the server can't be reached, then the last one repeated.
const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 120_000, 300_000];

function hash(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function isSettings(data: unknown): data is SyncSettings {
  const s = data as SyncSettings;
  return (
    typeof s === 'object' &&
    s !== null &&
    typeof s.server === 'string' &&
    typeof s.deviceId === 'string' &&
    typeof s.deviceName === 'string' &&
    (s.baseRevision === null || Number.isSafeInteger(s.baseRevision)) &&
    (s.baseHash === null || typeof s.baseHash === 'string')
  );
}

export class SessionSync {
  private readonly store: SessionStore;
  private readonly encryption: Encryption;
  private readonly language: number;
  private readonly connectTo: (server: string, credentials?: Credentials) => SyncServer;
  private readonly pushDelayMs: number;
  private readonly launchTimeoutMs: number;
  private readonly settingsFile: string;
  private readonly keyFile: string;
  private readonly listeners = new Set<(status: SyncStatus) => void>();

  private settings: SyncSettings | undefined;
  private server: SyncServer | undefined;
  private current: SyncStatus = { state: 'off' };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | undefined;
  private retries = 0;
  // Syncing stopped until something is done (status attention): no pushes.
  private blocked = false;
  // connect() wrote the server's session and the page is reloading: its saves are dropped until
  // it loads again, so the old page can't write over the session it's about to show.
  private adopting = false;

  constructor(options: SessionSyncOptions) {
    this.store = options.store;
    this.encryption = options.encryption;
    this.language = options.language;
    this.connectTo = options.connectTo ?? ((server, credentials) => new SyncClient(server, credentials));
    this.pushDelayMs = options.pushDelayMs ?? 5_000;
    this.launchTimeoutMs = options.launchTimeoutMs ?? 2_000;
    this.settingsFile = path.join(options.folder, 'sync.json');
    this.keyFile = path.join(options.folder, 'device-key.bin');

    const text = readIfExists(this.settingsFile);
    if (text === null) return;
    let settings: unknown;
    try {
      settings = JSON.parse(text);
    } catch {
      // Unreadable: as if not connected.
    }
    if (!isSettings(settings)) return;
    this.settings = settings;
    this.current = { state: 'synced', server: settings.server, deviceName: settings.deviceName };
    try {
      const key = DeviceKey.load(this.keyFile, this.encryption);
      if (!key) throw new Error('missing');
      this.server = this.connectTo(settings.server, { deviceId: settings.deviceId, key });
    } catch {
      this.block("This device's key can't be read: disconnect, then connect again with a new code.");
    }
  }

  // Whether the page's saves are written: not while it reloads after connect().
  get acceptsSaves(): boolean {
    return !this.adopting;
  }

  status(): SyncStatus {
    return this.current;
  }

  onStatus(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // The session for the page to start with: the local one, or the server's when it's newer and
  // the local one has no changes of its own.
  async load(): Promise<string | null> {
    const local = this.store.read();
    if (this.adopting) {
      this.adopting = false;
      return local;
    }
    if (!this.server || this.blocked) return local;
    let remote: ServerSession | null;
    try {
      remote = await this.server.getSession(this.launchTimeoutMs);
    } catch (error) {
      this.failed(error);
      return local;
    }
    if (remote === null) {
      // Nothing on the server (yet, or any more): push this one.
      this.update({ baseRevision: null, baseHash: null });
      this.schedule(0);
      return local;
    }
    if (remote.language > this.language) {
      this.block(this.newerMessage(remote));
      return local;
    }
    if (remote.revision !== this.settings!.baseRevision) {
      if (local === null || !this.changed(local)) {
        this.store.write(remote.session);
        this.update({ baseRevision: remote.revision, baseHash: hash(remote.session) });
        this.setStatus({ state: 'synced', lastSyncedAt: Date.now() });
        return remote.session;
      }
      this.keepServerCopy(remote, local);
    }
    if (local !== null && this.changed(local)) this.schedule(0);
    else this.setStatus({ state: 'synced', lastSyncedAt: Date.now() });
    return local;
  }

  // After each save of the session: push it soon, if it changed.
  saved(): void {
    if (!this.server || this.blocked || this.adopting) return;
    const local = this.store.read();
    if (local === null || !this.changed(local)) return;
    if (this.current.state !== 'syncing') this.setStatus({ state: 'pending' });
    this.schedule(this.pushDelayMs);
  }

  // The local session was unreadable and set aside: the next one is new to the server, whose
  // copy is then kept next to it before being replaced.
  setAside(): void {
    this.store.setAside();
    if (this.settings) this.update({ baseRevision: null, baseHash: null });
  }

  // Pushes the session now if it changed; for quitting, with a short timeout.
  async flush(timeoutMs: number): Promise<void> {
    clearTimeout(this.timer);
    if (!this.server || this.blocked || this.adopting) return;
    await this.sync(timeoutMs);
  }

  // Registers this device with a pairing code. `reload`: the server had a session, now written
  // locally (this device's is kept next to it), for the page to load.
  async connect(serverText: string, code: string, deviceName: string): Promise<{ reload: boolean }> {
    if (this.settings) throw new Error('Already connected: disconnect first');
    const serverUrl = checkServerUrl(serverText);
    const name = deviceName.trim();
    if (name === '') throw new Error('Give this device a name');
    if (!this.encryption.isAvailable()) throw new Error("This system can't encrypt the device key, so it can't connect");
    const key = DeviceKey.generate();
    const deviceId = await this.connectTo(serverUrl).register(code.trim(), key.publicKeyPem, name);
    key.save(this.keyFile, this.encryption);
    this.server = this.connectTo(serverUrl, { deviceId, key });
    this.settings = { server: serverUrl, deviceId, deviceName: name, baseRevision: null, baseHash: null };
    this.saveSettings();
    this.blocked = false;
    this.retries = 0;
    this.current = { state: 'pending', server: serverUrl, deviceName: name };
    this.setStatus({});

    let remote: ServerSession | null;
    try {
      remote = await this.server.getSession();
    } catch (error) {
      this.failed(error);
      return { reload: false };
    }
    if (remote === null) {
      void this.sync();
      return { reload: false };
    }
    if (remote.language > this.language) {
      this.block(this.newerMessage(remote));
      return { reload: false };
    }
    const local = this.store.read();
    let notice: string | undefined;
    if (local !== null && hash(local) !== hash(remote.session)) {
      notice = `This device's session from before connecting is in ${this.store.saveCopy('before-sync', local)}.`;
    }
    this.store.write(remote.session);
    this.update({ baseRevision: remote.revision, baseHash: hash(remote.session) });
    this.adopting = true;
    this.setStatus({ state: 'synced', lastSyncedAt: Date.now(), notice });
    return { reload: true };
  }

  // connect() with a pairing code, or with the server's admin token (anything else): a code for
  // `user` (created if needed) is asked of the admin API first.
  async pair(serverText: string, user: string, secret: string, deviceName: string): Promise<{ reload: boolean }> {
    if (this.settings) throw new Error('Already connected: disconnect first');
    const trimmed = secret.trim();
    const code = PAIRING_CODE.test(trimmed) ? trimmed : (await this.connectTo(checkServerUrl(serverText)).adminPairingCode(user, trimmed)).code;
    return this.connect(serverText, code, deviceName);
  }

  // A code for another device of this user to connect with.
  async createPairingCode(): Promise<PairingCodeInfo> {
    if (!this.server) throw new Error('Not connected');
    return this.server.createPairingCode();
  }

  // Revokes this device on the server and forgets the connection. When the server can't be
  // reached, it's forgotten anyway, and the notice says to revoke it on the server.
  async disconnect(): Promise<void> {
    clearTimeout(this.timer);
    const { server, settings } = this;
    let notice: string | undefined;
    try {
      await server?.revokeSelf();
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) {
        notice = `The server couldn't be told (${(error as Error).message}): revoke this device there (admin.php device:revoke ${settings?.deviceId}).`;
      }
    }
    this.server = undefined;
    this.settings = undefined;
    this.blocked = false;
    this.adopting = false;
    fs.rmSync(this.settingsFile, { force: true });
    fs.rmSync(this.keyFile, { force: true });
    this.current = { state: 'off', notice };
    this.emit();
  }

  // Pushes until the server has the local session. One run at a time.
  private sync(timeoutMs?: number): Promise<void> {
    this.running ??= this.push(timeoutMs).finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async push(timeoutMs?: number): Promise<void> {
    clearTimeout(this.timer);
    // A few rounds: a conflict takes two, and a save may come in while one runs.
    for (let round = 0; round < 5; round++) {
      if (!this.server || this.blocked || this.adopting) return;
      const local = this.store.read();
      if (local === null || !this.changed(local)) {
        this.setStatus({ state: 'synced', lastSyncedAt: this.current.lastSyncedAt ?? Date.now(), message: undefined });
        return;
      }
      this.setStatus({ state: 'syncing' });
      try {
        const result = await this.server.putSession(this.settings!.baseRevision, this.language, local, timeoutMs);
        if (result.ok) {
          this.retries = 0;
          this.update({ baseRevision: result.revision, baseHash: hash(local) });
          this.setStatus({ state: 'synced', lastSyncedAt: Date.now(), message: undefined });
          continue;
        }
        if (result.reason === 'newer-language') {
          this.block(this.newerMessage(result));
          return;
        }
        // Another device saved since: keep its session here, then push this one over it.
        const remote = await this.server.getSession(timeoutMs);
        if (remote === null) this.update({ baseRevision: null, baseHash: null });
        else if (remote.language > this.language) {
          this.block(this.newerMessage(remote));
          return;
        } else this.keepServerCopy(remote, local);
      } catch (error) {
        this.failed(error);
        return;
      }
    }
  }

  // The server's session, which another device saved, kept next to this one (unless they're the
  // same), which then replaces it.
  private keepServerCopy(remote: ServerSession, local: string): void {
    if (hash(remote.session) !== hash(local)) {
      const file = this.store.saveCopy('server', remote.session);
      this.setStatus({ notice: `Both devices changed the session: kept this one. The server's, from ${remote.updatedBy}, is in ${file}.` });
    }
    this.update({ baseRevision: remote.revision, baseHash: hash(remote.session) });
  }

  private failed(error: unknown): void {
    if (error instanceof ApiError && error.status === 401) {
      this.block(`The server refused this device (${error.message}). Disconnect, then connect again with a new code.`);
      return;
    }
    const delay = RETRY_DELAYS_MS[Math.min(this.retries++, RETRY_DELAYS_MS.length - 1)];
    const message = error instanceof OfflineError ? error.message : `Syncing failed: ${(error as Error).message}`;
    this.setStatus({ state: error instanceof OfflineError ? 'offline' : 'attention', message });
    this.schedule(delay);
  }

  private block(message: string): void {
    this.blocked = true;
    clearTimeout(this.timer);
    this.setStatus({ state: 'attention', message });
  }

  private newerMessage(remote: { language: number | null }): string {
    return `The server has a session from a newer calczone (language version ${remote.language}, this one is ${this.language}). Update calczone to sync.`;
  }

  private changed(local: string): boolean {
    return hash(local) !== this.settings?.baseHash;
  }

  private schedule(delayMs: number): void {
    clearTimeout(this.timer);
    if (!this.server || this.blocked || this.adopting) return;
    this.timer = setTimeout(() => void this.sync(), delayMs);
  }

  private update(changes: Partial<SyncSettings>): void {
    this.settings = { ...this.settings!, ...changes };
    this.saveSettings();
  }

  private saveSettings(): void {
    writeAtomic(this.settingsFile, JSON.stringify(this.settings, null, 2));
  }

  private setStatus(changes: Partial<SyncStatus>): void {
    const next: SyncStatus = { ...this.current, ...changes };
    // Undefined fields are dropped, so the status compares and serializes cleanly.
    for (const key of Object.keys(next) as (keyof SyncStatus)[]) if (next[key] === undefined) delete next[key];
    this.current = next;
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener(this.current);
  }
}
