// Web Worker that evaluates a sheet's console input and posts back formatted results.
// Each sheet has its own worker, hence its own globals. Workers don't inherit the page's
// CSP, so eval works here while staying blocked in the page itself; the worker also has
// no access to the DOM or the preload API, and a runaway loop can't freeze the UI.

import type { EvalRequest } from '../messages';
import { format, formatError } from './format';
import { post } from './post';
import { installSheetGlobals } from './sheet-globals';

// Forward console output to the sheet, as text.
for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
  const original = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    original(...args);
    post({ type: 'log', level, text: args.map((a) => (typeof a === 'string' ? a : format(a))).join(' ') });
  };
}

// Errors from code that runs later (timers, unawaited promises).
addEventListener('error', (e) => {
  post({ type: 'log', level: 'error', text: formatError(e.error ?? e.message) });
});
addEventListener('unhandledrejection', (e) => {
  post({ type: 'log', level: 'error', text: formatError(e.reason) });
});

// After the handlers above, so console output from the built-ins reaches the sheet.
installSheetGlobals();

// Incremented by each clear, so an entry that was running during a clear doesn't store its
// result afterwards (its `l<n>` may by then belong to a newer entry).
let generation = 0;

async function evaluate(id: number, label: number, code: string): Promise<void> {
  const startGeneration = generation;
  // Expose the result, or what the entry threw, as `l<label>` (e.g. `l3`) so later entries
  // can refer to it.
  const store = (value: unknown) => {
    if (generation === startGeneration) (globalThis as Record<string, unknown>)[`l${label}`] = value;
  };
  let result: unknown;
  try {
    // Indirect eval runs in global scope, so `x = 1` and `var x = 1` persist between entries.
    result = (0, eval)(code);
    if (result instanceof Promise) result = await result;
  } catch (error) {
    store(error);
    post({ type: 'result', id, ok: false, text: formatError(error) });
    return;
  }
  store(result);
  try {
    post({ type: 'result', id, ok: true, text: format(result) });
  } catch (error) {
    // Formatting can run sheet code (e.g. a getter that throws); the result is still stored.
    post({ type: 'result', id, ok: true, text: `[unformattable: ${formatError(error)}]` });
  }
}

function clearResults(): void {
  generation++;
  for (const key of Object.keys(globalThis)) {
    // Reflect.deleteProperty, unlike `delete` in strict mode, doesn't throw if the sheet
    // declared one of these with `var` (non-configurable).
    if (/^l\d+$/.test(key)) Reflect.deleteProperty(globalThis, key);
  }
}

addEventListener('message', (e: MessageEvent<EvalRequest>) => {
  const request = e.data;
  if (request.type === 'clear') clearResults();
  else void evaluate(request.id, request.label, request.code);
});
