// This device's key pair for the sync server: ECDSA P-256. The server knows only the public key;
// the private one signs every request and never leaves the device, stored encrypted (Electron's
// safeStorage in the app) in the user data folder.

import crypto from 'node:crypto';
import fs from 'node:fs';

// Encrypts the private key at rest. In the app: safeStorage (DPAPI on Windows).
export interface Encryption {
  isAvailable(): boolean;
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

export class DeviceKey {
  readonly publicKeyPem: string;
  private readonly privateKey: crypto.KeyObject;

  private constructor(privateKey: crypto.KeyObject) {
    this.privateKey = privateKey;
    this.publicKeyPem = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString();
  }

  static generate(): DeviceKey {
    return new DeviceKey(crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey);
  }

  // The key saved in `file`, or undefined if there is none.
  static load(file: string, encryption: Encryption): DeviceKey | undefined {
    let data: Buffer;
    try {
      data = fs.readFileSync(file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
    return new DeviceKey(crypto.createPrivateKey(encryption.decrypt(data)));
  }

  // Saves the private key, encrypted. Refuses if encryption isn't available, rather than store
  // the key in the clear.
  save(file: string, encryption: Encryption): void {
    if (!encryption.isAvailable()) throw new Error("This system can't encrypt the device key, so it can't be stored");
    const pem = this.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    fs.writeFileSync(`${file}.tmp`, encryption.encrypt(pem));
    fs.renameSync(`${file}.tmp`, file);
  }

  // Base64 of the DER signature (what PHP's openssl_verify takes) over `text`'s SHA-256.
  sign(text: string): string {
    return crypto.sign('sha256', Buffer.from(text), this.privateKey).toString('base64');
  }
}
