// The autosaved session in the user data folder: the renderer's JSON, stored as-is.

import fs from 'node:fs';
import path from 'node:path';

// Writes a temporary file and renames it over `file`, so a crash mid-write can't leave a truncated
// one. Synchronous, so the async and the unload saves can't interleave.
export function writeAtomic(file: string, data: string | Buffer): void {
  fs.writeFileSync(`${file}.tmp`, data);
  fs.renameSync(`${file}.tmp`, file);
}

// The text of `file`, or null if it doesn't exist.
export function readIfExists(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

export class SessionStore {
  private readonly folder: string;

  constructor(folder: string) {
    this.folder = folder;
  }

  get file(): string {
    return path.join(this.folder, 'session.json');
  }

  // The saved session, or null if there is none.
  read(): string | null {
    return readIfExists(this.file);
  }

  write(json: unknown): void {
    if (typeof json !== 'string') throw new TypeError('session must be a string');
    writeAtomic(this.file, json);
  }

  // Renames the session to session-unreadable-<time>.json, next to it, so a fresh session doesn't
  // overwrite one the renderer couldn't read.
  setAside(): void {
    try {
      fs.renameSync(this.file, this.copyFile('unreadable'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  // Keeps `json` next to the session as session-<kind>-<time>.json; returns that file's name.
  saveCopy(kind: string, json: string): string {
    const file = this.copyFile(kind);
    writeAtomic(file, json);
    return path.basename(file);
  }

  private copyFile(kind: string): string {
    const time = new Date().toISOString().replace(/[:.]/g, '-');
    return path.join(this.folder, `session-${kind}-${time}.json`);
  }
}
