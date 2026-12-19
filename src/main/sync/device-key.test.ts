import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DeviceKey, type Encryption } from './device-key';

const encryption: Encryption = {
  isAvailable: () => true,
  encrypt: (text) => Buffer.from(text).reverse(),
  decrypt: (data) => Buffer.from(data).reverse().toString(),
};

let folder: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'calczone-key-'));
});

afterEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
});

describe('DeviceKey', () => {
  it('signs what its public key verifies, as the server does (DER, SHA-256)', () => {
    const key = DeviceKey.generate();
    expect(key.publicKeyPem).toMatch(/^-----BEGIN PUBLIC KEY-----/);
    const signature = Buffer.from(key.sign('GET\n/v1/x'), 'base64');
    expect(crypto.verify('sha256', Buffer.from('GET\n/v1/x'), key.publicKeyPem, signature)).toBe(true);
    expect(crypto.verify('sha256', Buffer.from('GET\n/v1/y'), key.publicKeyPem, signature)).toBe(false);
  });

  it('is saved encrypted and loaded back', () => {
    const file = path.join(folder, 'device-key.bin');
    expect(DeviceKey.load(file, encryption)).toBeUndefined();
    const key = DeviceKey.generate();
    key.save(file, encryption);
    expect(fs.readFileSync(file, 'utf8')).not.toContain('PRIVATE KEY');
    expect(DeviceKey.load(file, encryption)!.publicKeyPem).toBe(key.publicKeyPem);
  });

  it("isn't saved without encryption", () => {
    const file = path.join(folder, 'device-key.bin');
    expect(() => DeviceKey.generate().save(file, { ...encryption, isAvailable: () => false })).toThrow(/can't encrypt/);
    expect(fs.existsSync(file)).toBe(false);
  });
});
