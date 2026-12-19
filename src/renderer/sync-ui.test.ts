// @vitest-environment happy-dom
// The sync indicator and dialog, with window.sync faked.

import { beforeEach, describe, expect, it } from 'vitest';
import { errorText, SyncUi } from './sync-ui';
import { FakeSync, resetPage } from './test-ui';

let api: FakeSync;
let ui: SyncUi;

beforeEach(async () => {
  resetPage();
  api = new FakeSync();
  ui = new SyncUi(api, document.getElementById('top-bar')!);
  await Promise.resolve(); // the first status()
});

function texts(selector: string): string[] {
  return [...ui.dialog.querySelectorAll(selector)].map((el) => el.textContent!);
}

function click(text: string): void {
  const button = [...ui.dialog.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!button) throw new Error(`No button ${text}: ${texts('button').join(', ')}`);
  button.click();
}

function fill(label: string, value: string): void {
  const field = [...ui.dialog.querySelectorAll('label')].find((l) => l.firstChild!.textContent === label);
  field!.querySelector('input')!.value = value;
}

function value(label: string): string {
  return [...ui.dialog.querySelectorAll('label')].find((l) => l.firstChild!.textContent === label)!.querySelector('input')!.value;
}

// Lets a request's promise settle and the dialog render again.
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe('indicator', () => {
  it('is hidden while sync is off', () => {
    expect(ui.indicator.hidden).toBe(true);
    expect(ui.indicator.parentElement!.id).toBe('top-bar');
  });

  it.each([
    ['synced', 'Synced'],
    ['pending', 'Not synced yet'],
    ['syncing', 'Syncing…'],
    ['offline', 'Offline'],
    ['attention', 'Sync stopped'],
  ] as const)('says %s as %s', (state, label) => {
    api.emit({ state, server: 'http://localhost:8080' });
    expect(ui.indicator.hidden).toBe(false);
    expect(ui.indicator.textContent).toBe(label);
    expect(ui.indicator.classList.contains(`sync-${state}`)).toBe(true);
    expect(ui.indicator.title).toBe(`${label}: http://localhost:8080`);
  });

  it("shows why it's offline or stopped, and opens the dialog", () => {
    api.emit({ state: 'offline', server: 'http://localhost:8080', message: "Can't reach the sync server" });
    expect(ui.indicator.title).toBe("Can't reach the sync server");
    ui.indicator.click();
    expect(ui.dialog.open).toBe(true);
  });
});

describe('dialog, not connected', () => {
  beforeEach(() => {
    api.open();
  });

  it('asks for the server, a pairing code and a name', () => {
    expect(ui.dialog.open).toBe(true);
    expect(texts('label')).toEqual(['Server', 'Pairing code', 'Device name']);
    expect(texts('button')).toEqual(['Connect', 'Close']);
  });

  it('offers the default server (src/shared/defaults.json), and focuses the pairing code', () => {
    expect(value('Server')).toBe('https://gauthier.app/calczone');
    expect(document.activeElement).toBe(ui.dialog.querySelectorAll('input')[1]);
  });

  it('connects with what was typed, then forgets the used code', async () => {
    fill('Server', 'http://localhost:8080');
    fill('Pairing code', 'ABCDE-FGHJK');
    fill('Device name', 'laptop');
    click('Connect');
    expect(api.connect).toHaveBeenCalledWith('http://localhost:8080', 'ABCDE-FGHJK', 'laptop');
    expect(ui.dialog.querySelector<HTMLButtonElement>('.sync-connect')!.disabled).toBe(true);
    await settle();
    api.emit({ state: 'synced', server: 'http://localhost:8080', deviceName: 'laptop' });
    api.emit({ state: 'off' }); // as after disconnecting
    expect(value('Pairing code')).toBe('');
    expect(value('Server')).toBe('http://localhost:8080');
  });

  it('Enter in a field connects', () => {
    fill('Server', 'http://localhost:8080');
    const input = ui.dialog.querySelectorAll('input')[1];
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(api.connect).toHaveBeenCalledWith('http://localhost:8080', '', '');
  });

  it('shows why connecting failed, keeping what was typed', async () => {
    api.connect.mockRejectedValueOnce(new Error("Error invoking remote method 'sync:connect': Error: the pairing code is wrong, used or expired"));
    fill('Server', 'http://localhost:8080');
    fill('Pairing code', 'WRONG');
    click('Connect');
    await settle();
    expect(texts('.sync-error')).toEqual(['the pairing code is wrong, used or expired']);
    expect(value('Pairing code')).toBe('WRONG');
    expect(ui.dialog.querySelector<HTMLButtonElement>('.sync-connect')!.disabled).toBe(false);
  });

  it('Close closes it', () => {
    click('Close');
    expect(ui.dialog.open).toBe(false);
  });
});

describe('dialog, connected', () => {
  beforeEach(() => {
    api.emit({ state: 'synced', server: 'http://localhost:8080', deviceName: 'laptop', lastSyncedAt: Date.UTC(2026, 0, 1, 9, 5) });
    api.open();
  });

  it('shows the server, this device and the status', () => {
    expect(texts('dt')).toEqual(['Server', 'This device', 'Status']);
    expect(texts('dd').slice(0, 2)).toEqual(['http://localhost:8080', 'laptop']);
    expect(texts('dd')[2]).toMatch(/^Synced at \d/);
    expect(texts('button')).toEqual(['Add a device', 'Disconnect', 'Close']);
  });

  it('follows the status while open, with its message and notice', () => {
    api.emit({ ...api.current, state: 'attention', message: 'The server has a session from a newer calczone', notice: 'Kept this one.' });
    expect(texts('dd')[2]).toBe('Sync stopped');
    expect(texts('.sync-message')).toEqual(['The server has a session from a newer calczone']);
    expect(texts('.sync-notice')).toEqual(['Kept this one.']);
  });

  it('makes a pairing code for another device', async () => {
    click('Add a device');
    await settle();
    expect(api.createPairingCode).toHaveBeenCalled();
    expect(texts('.sync-code')).toEqual(['ABCDE-FGHJK']);
    expect(texts('.sync-pairing')[0]).toMatch(/^On the other device, connect with the code ABCDE-FGHJK \(until .+\)\.$/);
  });

  it('disconnects', async () => {
    click('Disconnect');
    await settle();
    expect(api.disconnect).toHaveBeenCalled();
    api.emit({ state: 'off' });
    expect(texts('label')).toEqual(['Server', 'Pairing code', 'Device name']);
    expect(ui.indicator.hidden).toBe(true);
  });
});

describe('errorText', () => {
  it.each([
    ["Error invoking remote method 'sync:disconnect': Error: offline", 'offline'],
    ["Error invoking remote method 'sync:connect': TypeError: connect takes three strings", 'connect takes three strings'],
    ['plain', 'plain'],
  ])('%s', (message, text) => {
    expect(errorText(new Error(message))).toBe(text);
  });
});
