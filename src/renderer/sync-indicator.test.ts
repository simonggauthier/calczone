// @vitest-environment happy-dom
// The sync indicator, with window.sync faked.

import { beforeEach, describe, expect, it } from 'vitest';
import { SyncIndicator } from './sync-indicator';
import { FakeSync, resetPage } from './test-ui';

let api: FakeSync;
let indicator: HTMLElement;

beforeEach(async () => {
  resetPage();
  api = new FakeSync();
  indicator = new SyncIndicator(api, document.getElementById('top-bar')!).element;
  await Promise.resolve(); // the first status()
});

describe('SyncIndicator', () => {
  it('is hidden while sync is off', () => {
    expect(indicator.hidden).toBe(true);
    expect(indicator.parentElement!.id).toBe('top-bar');
  });

  it.each([
    ['synced', 'Synced'],
    ['pending', 'Not synced yet'],
    ['syncing', 'Syncing…'],
    ['offline', 'Offline'],
    ['attention', 'Sync stopped'],
  ] as const)('says %s as %s', (state, label) => {
    api.emit({ state, server: 'http://localhost:8080' });
    expect(indicator.hidden).toBe(false);
    expect(indicator.textContent).toBe(label);
    expect(indicator.classList.contains(`sync-${state}`)).toBe(true);
    expect(indicator.title).toBe(`${label}: http://localhost:8080`);
  });

  it("tells why it's offline or stopped, and a notice, in its tooltip", () => {
    api.emit({ state: 'offline', server: 'http://localhost:8080', message: "Can't reach the sync server" });
    expect(indicator.title).toBe("Can't reach the sync server");
    api.emit({ state: 'synced', server: 'http://localhost:8080', notice: 'Kept this one.' });
    expect(indicator.title).toBe('Synced: http://localhost:8080\nKept this one.');
  });

  it('hides again when sync is off', () => {
    api.emit({ state: 'synced', server: 'http://localhost:8080' });
    api.emit({ state: 'off' });
    expect(indicator.hidden).toBe(true);
  });
});
