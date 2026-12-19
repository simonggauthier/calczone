// The sync API (backend/), driven by the app's own client (src/main/sync/api-client.ts) against
// PHP's built-in server on a temporary database. Run with `npm run test:backend`.

import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError, signatureHeaders, SyncClient, type Credentials } from '../../src/main/sync/api-client';
import { DeviceKey } from '../../src/main/sync/device-key';
import { startPhpServer, type PhpServer } from './php-server';

let server: PhpServer;
let user = 0;

beforeAll(async () => {
  server = await startPhpServer();
});

afterAll(async () => {
  await server?.stop();
});

// A device of `name` (a new user by default), registered and ready to sign.
async function device(owner = `user${++user}`, code = server.pairingCode(owner)): Promise<{ client: SyncClient; credentials: Credentials; owner: string }> {
  const key = DeviceKey.generate();
  const deviceId = await new SyncClient(server.url).register(code, key.publicKeyPem, `${owner}'s laptop`);
  const credentials = { deviceId, key };
  return { client: new SyncClient(server.url, credentials), credentials, owner };
}

// Sends a request signed with these headers, for the cases the client never makes.
async function raw(method: string, route: string, body: string, headers: Record<string, string>): Promise<{ status: number; error: string }> {
  const response = await fetch(`${server.url}/v1/${route}`, { method, headers, body: body === '' ? undefined : body });
  const json = (await response.json()) as { error: string };
  return { status: response.status, error: json.error };
}

async function rejection(promise: Promise<unknown>): Promise<{ status: number; message: string }> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  return { status: (error as ApiError).status, message: (error as ApiError).message };
}

describe('pairing', () => {
  it('registers a device with a pairing code, once', async () => {
    const code = server.pairingCode('pairs');
    const { client } = await device('pairs', code);
    expect(await client.getSession()).toBeNull();
    const key = DeviceKey.generate();
    expect(await rejection(new SyncClient(server.url).register(code, key.publicKeyPem, 'again'))).toEqual({
      status: 403,
      message: 'the pairing code is wrong, used or expired',
    });
  });

  it('accepts a code typed in lowercase, without its dash', async () => {
    const code = server.pairingCode('typist').toLowerCase().replace('-', '');
    await expect(device('typist', code)).resolves.toBeDefined();
  });

  it('refuses a wrong code, a bad key and a bad name', async () => {
    const key = DeviceKey.generate();
    const anonymous = new SyncClient(server.url);
    expect((await rejection(anonymous.register('AAAAA-AAAAA', key.publicKeyPem, 'x'))).status).toBe(403);
    expect((await rejection(anonymous.register(server.pairingCode('k'), 'not a key', 'x'))).status).toBe(400);
    expect((await rejection(anonymous.register(server.pairingCode('k'), key.publicKeyPem, ' '))).status).toBe(400);
  });

  it('refuses an expired code', async () => {
    const expiring = await startPhpServer({ CALCZONE_CODE_LIFETIME: '-1' });
    try {
      const key = DeviceKey.generate();
      const code = expiring.pairingCode('late');
      expect((await rejection(new SyncClient(expiring.url).register(code, key.publicKeyPem, 'x'))).status).toBe(403);
    } finally {
      await expiring.stop();
    }
  });

  it("a device's pairing code adds another device of the same user", async () => {
    const first = await device();
    const { code, expiresAt } = await first.client.createPairingCode();
    expect(code).toMatch(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/);
    expect(expiresAt).toBeGreaterThan(Date.now());
    const second = await device(first.owner, code);
    await first.client.putSession(null, 5, '{"from":"first"}');
    expect(await second.client.getSession()).toMatchObject({ revision: 1, session: '{"from":"first"}', updatedBy: `${first.owner}'s laptop` });
  });

  it('a revoked device is refused', async () => {
    const { client } = await device();
    await client.revokeSelf();
    expect(await rejection(client.getSession())).toEqual({ status: 401, message: 'unknown device' });
  });

  it('the admin CLI lists and revokes devices', async () => {
    const { client, credentials, owner } = await device();
    expect(server.admin('devices', owner)).toContain(credentials.deviceId);
    server.admin('device:revoke', credentials.deviceId);
    expect(server.admin('devices', owner)).toContain('revoked');
    expect((await rejection(client.getSession())).status).toBe(401);
  });
});

describe('sessions', () => {
  it('saves revisions, each over the one before', async () => {
    const { client } = await device();
    expect(await client.putSession(null, 5, '{"a":1}')).toEqual({ ok: true, revision: 1 });
    expect(await client.putSession(1, 5, '{"a":2}')).toEqual({ ok: true, revision: 2 });
    const saved = await client.getSession();
    expect(saved).toMatchObject({ revision: 2, language: 5, session: '{"a":2}' });
    expect(saved!.updatedAt).toBeGreaterThan(Date.now() - 60_000);
  });

  it('refuses a save over another revision than the current one', async () => {
    const { client } = await device();
    await client.putSession(null, 5, '{}');
    expect(await client.putSession(null, 5, '{}')).toEqual({ ok: false, reason: 'conflict', revision: 1, language: 5 });
    expect(await client.putSession(7, 5, '{}')).toEqual({ ok: false, reason: 'conflict', revision: 1, language: 5 });
  });

  it('refuses to overwrite a session from a newer language version', async () => {
    const { client } = await device();
    await client.putSession(null, 6, '{}');
    expect(await client.putSession(1, 5, '{}')).toEqual({ ok: false, reason: 'newer-language', revision: 1, language: 6 });
    expect(await client.putSession(1, 6, '{"b":1}')).toEqual({ ok: true, revision: 2 });
  });

  it("keeps each user's session apart", async () => {
    const one = await device();
    const two = await device();
    await one.client.putSession(null, 5, '{"one":1}');
    expect(await two.client.getSession()).toBeNull();
  });

  it('refuses a session over the size limit', async () => {
    const small = await startPhpServer({ CALCZONE_MAX_BODY: '1000' });
    try {
      const key = DeviceKey.generate();
      const deviceId = await new SyncClient(small.url).register(small.pairingCode('big'), key.publicKeyPem, 'x');
      const client = new SyncClient(small.url, { deviceId, key });
      expect((await rejection(client.putSession(null, 5, 'x'.repeat(2000)))).status).toBe(413);
      expect(await client.putSession(null, 5, 'x'.repeat(100))).toEqual({ ok: true, revision: 1 });
    } finally {
      await small.stop();
    }
  });

  it('checks the body it gets', async () => {
    const { credentials } = await device();
    const body = '{"baseRevision":"1","language":5,"session":"{}"}';
    const headers = { ...signatureHeaders(credentials, 'PUT', '/v1/sessions/default', body), 'Content-Type': 'application/json' };
    expect(await raw('PUT', 'sessions/default', body, headers)).toMatchObject({ status: 400 });
  });
});

describe('signatures', () => {
  it('refuses an unsigned request', async () => {
    expect(await raw('GET', 'sessions/default', '', {})).toEqual({ status: 401, error: 'unsigned request' });
  });

  it('refuses a body other than the one signed', async () => {
    const { credentials } = await device();
    const headers = signatureHeaders(credentials, 'PUT', '/v1/sessions/default', '{"baseRevision":null,"language":5,"session":"a"}');
    expect(await raw('PUT', 'sessions/default', '{"baseRevision":null,"language":5,"session":"b"}', headers)).toEqual({
      status: 401,
      error: 'bad signature',
    });
  });

  it('refuses a request signed for another path or method', async () => {
    const { credentials } = await device();
    expect((await raw('GET', 'sessions/default', '', signatureHeaders(credentials, 'GET', '/v1/sessions/other', ''))).status).toBe(401);
    expect((await raw('GET', 'sessions/default', '', signatureHeaders(credentials, 'DELETE', '/v1/sessions/default', ''))).status).toBe(401);
  });

  it('refuses a request too far from the server time', async () => {
    const { credentials } = await device();
    const headers = signatureHeaders(credentials, 'GET', '/v1/sessions/default', '', String(Date.now() - 10 * 60_000));
    expect(await raw('GET', 'sessions/default', '', headers)).toEqual({
      status: 401,
      error: "request time is too far from the server's: check the clock",
    });
  });

  it('refuses a replayed request', async () => {
    const { client, credentials } = await device();
    await client.putSession(null, 5, '{}');
    const headers = signatureHeaders(credentials, 'GET', '/v1/sessions/default', '');
    expect((await raw('GET', 'sessions/default', '', headers)).status).toBe(200);
    expect(await raw('GET', 'sessions/default', '', headers)).toEqual({ status: 401, error: 'replayed request' });
  });

  it("refuses another device's key", async () => {
    const { credentials } = await device();
    const impostor = { deviceId: credentials.deviceId, key: DeviceKey.generate() };
    expect((await raw('GET', 'sessions/default', '', signatureHeaders(impostor, 'GET', '/v1/sessions/default', ''))).status).toBe(401);
  });
});

describe('admin API', () => {
  const token = 'a-long-random-admin-token';
  let admin: PhpServer;

  beforeAll(async () => {
    admin = await startPhpServer({ CALCZONE_ADMIN_TOKEN_HASH: crypto.createHash('sha256').update(token).digest('hex') });
  });

  afterAll(async () => {
    await admin?.stop();
  });

  async function call(method: string, route: string, adminToken = token): Promise<{ status: number; body: Record<string, unknown> | null }> {
    const response = await fetch(`${admin.url}/v1/admin/${route}`, { method, headers: { 'X-Calczone-Admin-Token': adminToken } });
    return { status: response.status, body: response.status === 204 ? null : ((await response.json()) as Record<string, unknown>) };
  }

  it('gives pairing codes, creating the user the first time', async () => {
    const first = await call('POST', 'users/Simon.G/pairing-codes');
    expect(first).toMatchObject({ status: 201, body: { code: expect.stringMatching(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/), newUser: true } });
    const deviceId = await new SyncClient(admin.url).register(first.body!.code as string, DeviceKey.generate().publicKeyPem, 'laptop');
    expect(admin.admin('devices', 'Simon.G')).toContain(deviceId);
    expect(await call('POST', 'users/Simon.G/pairing-codes')).toMatchObject({ status: 201, body: { newUser: false } });
  });

  it("gives the app's client a code (pair())", async () => {
    const { code } = await new SyncClient(admin.url).adminPairingCode('from-the-app', token);
    await expect(new SyncClient(admin.url).register(code, DeviceKey.generate().publicKeyPem, 'laptop')).resolves.toBeTruthy();
    expect((await rejection(new SyncClient(admin.url).adminPairingCode('from-the-app', 'wrong'))).status).toBe(401);
  });

  it('lists and revokes devices', async () => {
    const key = DeviceKey.generate();
    const { body } = await call('POST', 'users/lister/pairing-codes');
    const deviceId = await new SyncClient(admin.url).register(body!.code as string, key.publicKeyPem, 'desktop');
    expect(await call('GET', 'users/lister/devices')).toEqual({
      status: 200,
      body: { devices: [{ id: deviceId, name: 'desktop', createdAt: expect.any(Number), lastSeenAt: null, revokedAt: null }] },
    });
    expect((await call('DELETE', `devices/${deviceId}`)).status).toBe(204);
    expect((await call('GET', 'users/lister/devices')).body).toMatchObject({ devices: [{ revokedAt: expect.any(Number) }] });
    expect((await rejection(new SyncClient(admin.url, { deviceId, key }).getSession())).status).toBe(401);
    expect(await call('DELETE', `devices/${deviceId}`)).toMatchObject({ status: 404 });
    expect(await call('GET', 'users/nobody/devices')).toMatchObject({ status: 404 });
  });

  it('refuses a wrong or missing token, a bad user name and other methods', async () => {
    expect(await call('POST', 'users/x/pairing-codes', 'wrong')).toEqual({ status: 401, body: { error: 'a wrong or missing admin token' } });
    expect(await call('POST', 'users/x/pairing-codes', '')).toMatchObject({ status: 401 });
    expect(await call('POST', 'users/a~b/pairing-codes')).toMatchObject({ status: 404 });
    expect(await call('POST', `users/${'x'.repeat(65)}/pairing-codes`)).toMatchObject({ status: 400 });
    expect(await call('GET', 'users/x/pairing-codes')).toMatchObject({ status: 405 });
  });

  it("isn't there without a token hash in the settings", async () => {
    const response = await fetch(`${server.url}/v1/admin/users/x/pairing-codes`, { method: 'POST', headers: { 'X-Calczone-Admin-Token': token } });
    expect(response.status).toBe(404);
  });
});

describe('routes', () => {
  it('answers unknown routes and methods', async () => {
    expect(await raw('GET', 'nope', '', {})).toMatchObject({ status: 404 });
    expect(await raw('GET', 'devices', '', {})).toMatchObject({ status: 405 });
  });
});
