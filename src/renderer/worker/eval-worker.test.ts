// The worker's messages to and from its sheet (messages.ts), with the worker globals stubbed.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGE_VERSION } from '../../language/version';
import type { EvalRequest, EvalWorkerMessage } from '../messages';

let posted: EvalWorkerMessage[];
let send: (request: EvalRequest) => void;

// A fresh worker, as SheetEvaluator starts one. What it posts goes to `posted`.
beforeEach(async () => {
  posted = [];
  vi.stubGlobal('postMessage', (message: EvalWorkerMessage) => posted.push(message));
  const listeners = new Map<string, (event: unknown) => void>();
  vi.stubGlobal('addEventListener', (type: string, listener: (event: unknown) => void) => listeners.set(type, listener));
  vi.resetModules();
  await import('./eval-worker');
  send = (request) => listeners.get('message')!({ data: request });
});

// The posted messages of these types, emptied.
function take(...types: EvalWorkerMessage['type'][]): EvalWorkerMessage[] {
  const taken = posted.filter((message) => types.includes(message.type));
  posted.length = 0;
  return taken;
}

describe('eval worker', () => {
  it('posts the names for autocomplete when it starts', () => {
    expect(posted).toEqual([{ type: 'globals', globals: expect.arrayContaining([{ name: 'sum', params: '...values' }]) }]);
  });

  it('answers an entry with its result, then the state and names', () => {
    posted.length = 0;
    send({ type: 'eval', id: 7, label: 1, code: 'f(x: number) -> number = x * 2' });
    expect(posted.map(({ type }) => type)).toEqual(['result', 'state', 'globals']);
    expect(posted[0]).toEqual({ type: 'result', id: 7, ok: true, text: '<user function f(x: number) -> number = x * 2>' });
    expect(posted[1]).toMatchObject({ state: { language: LANGUAGE_VERSION, functions: ['f(x: number) -> number = x * 2'] } });
    expect(posted[2]).toMatchObject({ globals: expect.arrayContaining([{ name: 'f', params: 'x: number' }]) });

    posted.length = 0;
    send({ type: 'eval', id: 8, label: 2, code: 'l1(' });
    expect(take('result')).toEqual([{ type: 'result', id: 8, ok: false, text: 'SyntaxError: Unexpected end of input' }]);
  });

  it("an entry's own messages come before its result", () => {
    posted.length = 0;
    send({ type: 'eval', id: 1, label: 1, code: 'title("Budget")' });
    expect(take('title', 'result')).toEqual([
      { type: 'title', title: 'Budget' },
      { type: 'result', id: 1, ok: true, text: '"Budget"' },
    ]);
  });

  it('title(), clear() and exit() ask the renderer', () => {
    posted.length = 0;
    send({ type: 'eval', id: 1, label: 1, code: 'title("  My\n  budget ")' });
    send({ type: 'eval', id: 2, label: 2, code: 'clear()' });
    send({ type: 'eval', id: 3, label: 3, code: 'exit()' });
    expect(take('title', 'clear', 'exit')).toEqual([{ type: 'title', title: 'My budget' }, { type: 'clear' }, { type: 'exit' }]);
  });

  it('clears the results, functions and variables', () => {
    send({ type: 'eval', id: 1, label: 1, code: 'a = 1' });
    posted.length = 0;
    send({ type: 'clear' });
    expect(posted).toEqual([
      { type: 'state', state: { language: LANGUAGE_VERSION, results: [], functions: [], variables: [] } },
      { type: 'globals', globals: expect.not.arrayContaining([{ name: 'a' }]) },
    ]);
  });

  it("doesn't post back a restored state it didn't change", () => {
    posted.length = 0;
    send({ type: 'restore', state: { language: LANGUAGE_VERSION, results: [], variables: [{ name: 'a', value: '1' }] } });
    expect(posted).toEqual([{ type: 'globals', globals: expect.arrayContaining([{ name: 'a' }]) }]);
  });

  it('posts a migrated state, for the renderer to save', () => {
    posted.length = 0;
    send({ type: 'restore', state: { results: [], functions: ['len(x) = x'] } });
    expect(take('state')).toEqual([
      { type: 'state', state: { language: LANGUAGE_VERSION, results: [], functions: [], variables: [] } },
    ]);
  });
});
