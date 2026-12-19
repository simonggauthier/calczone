// Client of the sync server's API (backend/README.md): signed requests over fetch, typed answers.

import crypto from 'node:crypto';
import type { DeviceKey } from './device-key';

// A session as the server keeps it.
export interface ServerSession {
  revision: number;
  language: number;
  updatedAt: number;
  updatedBy: string; // the device's name
  session: string;
}

export type PutResult =
  | { ok: true; revision: number }
  // conflict: the server's revision isn't the base; newer-language: the server's session is from
  // a newer language version, which this calczone mustn't overwrite.
  | { ok: false; reason: 'conflict' | 'newer-language'; revision: number | null; language: number | null };

export interface PairingCode {
  code: string;
  expiresAt: number;
}

// The server answered with an error (401: this device isn't, or is no longer, known).
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// The server couldn't be reached, or didn't answer in time.
export class OfflineError extends Error {}

export interface Credentials {
  deviceId: string;
  key: DeviceKey;
}

// The headers that sign a request. Exported for the backend's tests.
export function signatureHeaders(
  credentials: Credentials,
  method: string,
  path: string,
  body: string,
  time = String(Date.now()),
  nonce = crypto.randomBytes(18).toString('base64url'),
): Record<string, string> {
  const hash = crypto.createHash('sha256').update(body).digest('hex');
  const text = [method.toUpperCase(), path, time, nonce, hash].join('\n');
  return {
    'X-Calczone-Device': credentials.deviceId,
    'X-Calczone-Time': time,
    'X-Calczone-Nonce': nonce,
    'X-Calczone-Signature': credentials.key.sign(text),
  };
}

// A server URL as typed, checked and without a trailing slash. Only https, except on this machine,
// since sessions are private.
export function checkServerUrl(text: string): string {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    throw new Error(`Not a URL: ${text}`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('The server must use https (http only for localhost)');
  }
  if (url.search || url.hash) throw new Error('The server URL takes no query or fragment');
  return url.href.replace(/\/+$/, '');
}

export class SyncClient {
  private readonly server: string;
  private readonly credentials: Credentials | undefined;

  // `server` as checkServerUrl returns it. Without credentials, only register() works.
  constructor(server: string, credentials?: Credentials) {
    this.server = server;
    this.credentials = credentials;
  }

  // Registers a device's public key with a pairing code; returns the device's id.
  async register(code: string, publicKeyPem: string, name: string): Promise<string> {
    const { body } = await this.request('POST', 'devices', { code, publicKey: publicKeyPem, name }, false);
    return (body as { deviceId: string }).deviceId;
  }

  async createPairingCode(): Promise<PairingCode> {
    return (await this.request('POST', 'pairing-codes', undefined)).body as PairingCode;
  }

  // A pairing code for `user` (created if needed), from the admin API: needs no credentials, but
  // the server's admin token.
  async adminPairingCode(user: string, adminToken: string): Promise<PairingCode> {
    const route = `admin/users/${encodeURIComponent(user)}/pairing-codes`;
    return (await this.request('POST', route, undefined, false, [], undefined, { 'X-Calczone-Admin-Token': adminToken })).body as PairingCode;
  }

  async revokeSelf(): Promise<void> {
    await this.request('DELETE', 'devices/self', undefined);
  }

  // The saved session, or null if there is none yet.
  async getSession(timeoutMs?: number): Promise<ServerSession | null> {
    const { status, body } = await this.request('GET', 'sessions/default', undefined, true, [404], timeoutMs);
    return status === 404 ? null : (body as ServerSession);
  }

  // Saves `session` over `baseRevision` (null: none yet).
  async putSession(baseRevision: number | null, language: number, session: string, timeoutMs?: number): Promise<PutResult> {
    const { status, body } = await this.request('PUT', 'sessions/default', { baseRevision, language, session }, true, [409], timeoutMs);
    if (status === 409) {
      const { reason, revision, language: serverLanguage } = body as { reason: 'conflict' | 'newer-language'; revision: number | null; language: number | null };
      return { ok: false, reason, revision, language: serverLanguage };
    }
    return { ok: true, revision: (body as { revision: number }).revision };
  }

  // Sends a request; `expected` are error statuses returned rather than thrown.
  private async request(
    method: string,
    route: string,
    input: unknown,
    signed = true,
    expected: number[] = [],
    timeoutMs = 10_000,
    extraHeaders: Record<string, string> = {},
  ): Promise<{ status: number; body: unknown }> {
    const url = `${this.server}/v1/${route}`;
    const text = input === undefined ? '' : JSON.stringify(input);
    const headers: Record<string, string> = { ...extraHeaders, ...(input === undefined ? {} : { 'Content-Type': 'application/json' }) };
    if (signed) {
      if (!this.credentials) throw new Error('Not connected to a sync server');
      Object.assign(headers, signatureHeaders(this.credentials, method, new URL(url).pathname, text));
    }
    let response: Response;
    try {
      response = await fetch(url, { method, headers, body: input === undefined ? undefined : text, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      throw new OfflineError(`Can't reach the sync server: ${(error as Error).message}`);
    }
    const raw = await response.text();
    let body: unknown = null;
    try {
      body = raw === '' ? null : JSON.parse(raw);
    } catch {
      // Not the API (a proxy's error page, say): reported below by its status.
    }
    if (response.ok || expected.includes(response.status)) return { status: response.status, body };
    const message = (body as { error?: unknown } | null)?.error;
    throw new ApiError(response.status, typeof message === 'string' ? message : `the server answered ${response.status}`);
  }
}
