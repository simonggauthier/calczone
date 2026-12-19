import { afterEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGE_VERSION } from '../language/version';
import { parseSession, SessionAutosave, type ConsoleState, type SessionData, type TabData } from './session';

function consoleState(overrides: Partial<ConsoleState> = {}): ConsoleState {
  return {
    draft: 'sum(',
    history: ['1 + 2'],
    output: [
      { kind: 'entry', text: '1 + 2' },
      { kind: 'result', label: 'l1', ok: true, text: '3' },
      { kind: 'log', level: 'warn', text: 'careful' },
      { kind: 'notice', text: 'Stopped' },
    ],
    nextLabel: 2,
    interpreter: {
      language: LANGUAGE_VERSION,
      results: [
        { label: 1, ok: true, value: '3' },
        { label: 2, ok: true, value: { list: ['1', { list: [] }] } },
        { label: 3, ok: true, value: null },
        { label: 4, ok: false, error: 'TypeError: no' },
      ],
      functions: ['f(x: any) -> any = x'],
      variables: [{ name: 'a', value: '"x"' }],
    },
    ...overrides,
  };
}

function tab(number: number, overrides: Partial<ConsoleState> = {}): TabData {
  return { number, title: '', console: consoleState(overrides) };
}

function session(overrides: Partial<SessionData> = {}): SessionData {
  return { version: 1, opened: 3, active: 1, tabs: [tab(1), tab(3)], ...overrides };
}

// `session` with one field of the first tab's console replaced.
function withConsole(overrides: Record<string, unknown>): string {
  return JSON.stringify(session({ tabs: [tab(1, overrides as Partial<ConsoleState>)], active: 0 }));
}

describe('parseSession', () => {
  it('reads a saved session', () => {
    expect(parseSession(JSON.stringify(session()))).toEqual(session());
  });

  it('reads interpreter states from older language versions', () => {
    const old = withConsole({ interpreter: { results: [] } });
    expect(parseSession(old)).toEqual(JSON.parse(old));
  });

  it.each([
    ['missing', null],
    ['not JSON', '{"version": 1,'],
    ['not an object', '[]'],
    ['another file version', JSON.stringify(session({ version: 2 as 1 }))],
    ['no tabs', JSON.stringify(session({ tabs: [], active: 0 }))],
    ['active out of range', JSON.stringify(session({ active: 2 }))],
    ['a negative active', JSON.stringify(session({ active: -1 }))],
    ['a reused sheet number', JSON.stringify(session({ tabs: [tab(1), tab(1)] }))],
    ['a sheet numbered after opened', JSON.stringify(session({ opened: 2 }))],
    ['sheet 0', JSON.stringify(session({ tabs: [tab(0), tab(1)] }))],
    ['a newer language', withConsole({ interpreter: { language: LANGUAGE_VERSION + 1, results: [] } })],
    ['language 0', withConsole({ interpreter: { language: 0, results: [] } })],
    ['label 0', withConsole({ nextLabel: 0 })],
    ['a result labelled 0', withConsole({ interpreter: { results: [{ label: 0, ok: true, value: '1' }] } })],
    ['a value that is a number', withConsole({ interpreter: { results: [{ label: 1, ok: true, value: 1 }] } })],
    ['a list holding a number', withConsole({ interpreter: { results: [{ label: 1, ok: true, value: { list: [1] } }] } })],
    ['a failure with no error', withConsole({ interpreter: { results: [{ label: 1, ok: false }] } })],
    ['a function that is not text', withConsole({ interpreter: { results: [], functions: [1] } })],
    ['a variable with no value', withConsole({ interpreter: { results: [], variables: [{ name: 'a' }] } })],
    ['an unknown output line', withConsole({ output: [{ kind: 'html', text: '<b>' }] })],
    ['an unknown log level', withConsole({ output: [{ kind: 'log', level: 'trace', text: '' }] })],
    ['history that is not text', withConsole({ history: [1] })],
  ])('rejects a session with %s', (_, json) => {
    expect(parseSession(json)).toBeUndefined();
  });
});

describe('SessionAutosave', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // An autosave of a session whose `opened` counts the snapshots taken (from 4), with
  // window.session stubbed.
  function autosave(save: (json: string) => Promise<void> = async () => {}) {
    vi.useFakeTimers();
    const api = { save: vi.fn(save), saveNow: vi.fn((_json: string) => {}) };
    vi.stubGlobal('window', { session: api });
    let snapshots = 0;
    return { api, autosave: new SessionAutosave(() => session({ opened: ++snapshots + 3 })) };
  }

  it('saves 500 ms after the last change, once', () => {
    const { api, autosave: saver } = autosave();
    saver.schedule();
    vi.advanceTimersByTime(400);
    saver.schedule();
    vi.advanceTimersByTime(499);
    expect(api.save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(api.save).toHaveBeenCalledOnce();
    expect(JSON.parse(api.save.mock.calls[0][0])).toEqual(session({ opened: 4 }));
    vi.advanceTimersByTime(1000);
    expect(api.save).toHaveBeenCalledOnce();
  });

  it('flush() saves at once, synchronously, in place of a pending save', () => {
    const { api, autosave: saver } = autosave();
    saver.schedule();
    saver.flush();
    expect(api.saveNow).toHaveBeenCalledOnce();
    expect(parseSession(api.saveNow.mock.calls[0][0])).toEqual(session({ opened: 4 }));
    vi.advanceTimersByTime(1000);
    expect(api.save).not.toHaveBeenCalled();
  });

  it('logs a failed save', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { autosave: saver } = autosave(async () => {
      throw new Error('disk full');
    });
    saver.schedule();
    await vi.advanceTimersByTimeAsync(500);
    expect(error).toHaveBeenCalledWith('Saving the session failed:', new Error('disk full'));
    error.mockRestore();
  });
});
