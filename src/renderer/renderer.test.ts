// @vitest-environment happy-dom
// The renderer entry: restoring the session on launch, autosaving it, and the window shortcuts,
// with the real worker running in-process and the preload's API stubbed.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGE_VERSION } from '../language/version';
import type { SessionData } from './session';
import { activeTitle, FakeSync, resetPage, sheet, tabTitles } from './test-ui';
import { InProcessWorker } from './test-worker';

// What renderer.ts adds to document and window, removed after each test: each test starts the
// app again.
const added: (() => void)[] = [];

beforeEach(() => {
  vi.stubGlobal('Worker', InProcessWorker);
  window.app = { quit: vi.fn(async () => {}) };
  for (const target of [document, window] as EventTarget[]) {
    const add = target.addEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
      add(type, listener, options);
      added.push(() => target.removeEventListener(type, listener, options));
    });
  }
});

afterEach(async () => {
  await InProcessWorker.settle(); // no worker module loading, its globals swapped
  for (const remove of added.splice(0)) remove();
  vi.restoreAllMocks();
});

// Starts the app with `saved` as the stored session, once it has restored it.
async function start(saved: string | null | Error): Promise<typeof window.session> {
  resetPage();
  window.session = {
    load: vi.fn(async () => {
      if (saved instanceof Error) throw saved;
      return saved;
    }),
    save: vi.fn(async () => {}),
    saveNow: vi.fn(),
    setAside: vi.fn(async () => {}),
  };
  window.sync = new FakeSync();
  vi.resetModules();
  await import('./renderer');
  await vi.waitFor(() => expect(document.addEventListener).toHaveBeenCalledWith('keydown', expect.any(Function)));
  return window.session;
}

function shortcut(key: string, modifiers: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true, ...modifiers });
  document.activeElement!.dispatchEvent(event);
  return event;
}

// The session saved last, read back.
function lastSaved(save: (json: string) => unknown): SessionData {
  const calls = vi.mocked(save).mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return JSON.parse(calls.at(-1)![0]) as SessionData;
}

const savedSession: SessionData = {
  version: 1,
  opened: 5,
  active: 1,
  tabs: [
    {
      number: 2,
      title: 'Rent',
      console: { draft: '', history: [], output: [], nextLabel: 1, interpreter: { language: LANGUAGE_VERSION, results: [] } },
    },
    {
      number: 5,
      title: '',
      console: {
        draft: '',
        history: ['10'],
        output: [
          { kind: 'entry', text: '10' },
          { kind: 'result', label: 'l1', ok: true, text: '10' },
        ],
        nextLabel: 2,
        interpreter: { language: LANGUAGE_VERSION, results: [{ label: 1, ok: true, value: '10' }] },
      },
    },
  ],
};

describe('launch', () => {
  it('opens one sheet without a saved session', async () => {
    const session = await start(null);
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1']);
    expect(activeTitle()).toBe('Sheet 1');
    expect(session.setAside).not.toHaveBeenCalled();
  });

  it('restores the saved session', async () => {
    await start(JSON.stringify(savedSession));
    expect(tabTitles()).toEqual(['⭐ Journal', 'Rent', 'Sheet 5']);
    expect(activeTitle()).toBe('Sheet 5');
    sheet().enter('l1 * 2');
    expect(await sheet().waitForLines(4)).toEqual(['10', 'l1 ← 10', 'l1 * 2', 'l2 ← 20']);
  });

  it.each([
    ['corrupt', '{"version": 1, "tabs": ['],
    ['invalid', JSON.stringify({ ...savedSession, active: 2 })],
    [
      'from a newer language',
      JSON.stringify({
        ...savedSession,
        tabs: [{ ...savedSession.tabs[0], console: { ...savedSession.tabs[0].console, interpreter: { language: LANGUAGE_VERSION + 1, results: [] } } }],
        active: 0,
      }),
    ],
  ])('sets aside a session that is %s, then opens one sheet', async (_, json) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const session = await start(json);
    expect(session.setAside).toHaveBeenCalledOnce();
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1']);
  });

  it("opens one sheet if the session can't be loaded", async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const session = await start(new Error('disk on fire'));
    expect(error).toHaveBeenCalled();
    expect(session.setAside).not.toHaveBeenCalled();
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1']);
  });
});

describe('autosave', () => {
  it('saves shortly after a change', async () => {
    const session = await start(null);
    sheet().enter('6 * 7');
    await sheet().waitForLines(2);
    await vi.waitFor(() => expect(lastSaved(session.save).tabs[0].console.output).toHaveLength(2), { timeout: 2000 });
    expect(lastSaved(session.save).tabs[0].console.interpreter.results).toEqual([{ label: 1, ok: true, value: '42' }]);
  });

  it('saves at once when the window unloads', async () => {
    const session = await start(JSON.stringify(savedSession));
    sheet().type('draft');
    window.dispatchEvent(new Event('beforeunload'));
    expect(session.saveNow).toHaveBeenCalledOnce();
    const saved = lastSaved(session.saveNow);
    expect(saved.tabs[1].console.draft).toBe('draft');
    expect(saved.opened).toBe(5);
  });
});

describe('shortcuts', () => {
  it('Ctrl+T opens a sheet, Ctrl+W closes the active one', async () => {
    await start(null);
    expect(shortcut('t').defaultPrevented).toBe(true);
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1', 'Sheet 2']);
    expect(activeTitle()).toBe('Sheet 2');
    expect(shortcut('W', { shiftKey: false }).defaultPrevented).toBe(true); // Caps Lock
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1']);
  });

  it('Ctrl+Tab and Ctrl+Shift+Tab cycle through the tabs', async () => {
    await start(JSON.stringify(savedSession));
    shortcut('Tab');
    expect(activeTitle()).toBe('⭐ Journal');
    shortcut('Tab');
    expect(activeTitle()).toBe('Rent');
    shortcut('Tab', { shiftKey: true });
    shortcut('Tab', { shiftKey: true });
    expect(activeTitle()).toBe('Sheet 5');
  });

  it('ignores them with other modifiers', async () => {
    await start(null);
    expect(shortcut('t', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(shortcut('t', { altKey: true }).defaultPrevented).toBe(false);
    expect(shortcut('Tab', { altKey: true }).defaultPrevented).toBe(false);
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1']);
  });

  it('Ctrl+W leaves the journal and the last sheet open', async () => {
    await start(null);
    shortcut('w');
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1']);
    shortcut('t');
    shortcut('Tab');
    expect(activeTitle()).toBe('⭐ Journal');
    shortcut('w');
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1', 'Sheet 2']);
  });
});

describe('sync', () => {
  it('File > Sync… opens the sync dialog', async () => {
    await start(null);
    const dialog = document.querySelector('dialog.sync-dialog') as HTMLDialogElement;
    expect(dialog.open).toBe(false);
    (window.sync as FakeSync).open();
    expect(dialog.open).toBe(true);
  });

  it('shows the indicator in the top bar once connected', async () => {
    await start(null);
    const indicator = document.querySelector('#top-bar > .sync-indicator') as HTMLElement;
    expect(indicator.hidden).toBe(true);
    (window.sync as FakeSync).emit({ state: 'synced', server: 'http://localhost:8080' });
    expect(indicator.hidden).toBe(false);
  });
});
