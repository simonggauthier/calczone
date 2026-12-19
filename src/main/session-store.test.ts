import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SessionStore } from './session-store';

let folder: string;
let store: SessionStore;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'calczone-store-'));
  store = new SessionStore(folder);
});

afterEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
});

describe('SessionStore', () => {
  it('reads what it wrote, or null', () => {
    expect(store.read()).toBeNull();
    store.write('{"a":1}');
    expect(store.read()).toBe('{"a":1}');
    expect(fs.readdirSync(folder)).toEqual(['session.json']);
    expect(() => store.write(1)).toThrow('session must be a string');
  });

  it('sets the session aside, and keeps copies next to it', () => {
    store.write('{"a":1}');
    store.setAside();
    store.setAside(); // nothing left: no error
    expect(store.read()).toBeNull();
    const name = store.saveCopy('server', '{"b":2}');
    expect(name).toMatch(/^session-server-\d{4}-\d\d-\d\dT[\d-]+Z\.json$/);
    const files = fs.readdirSync(folder);
    expect(files).toHaveLength(2);
    expect(fs.readFileSync(path.join(folder, files.find((file) => file.startsWith('session-unreadable-'))!), 'utf8')).toBe('{"a":1}');
    expect(fs.readFileSync(path.join(folder, name), 'utf8')).toBe('{"b":2}');
  });
});
