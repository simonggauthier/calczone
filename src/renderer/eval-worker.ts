// Web Worker that evaluates a sheet's console input and posts back formatted results.
// Each sheet has its own worker, hence its own globals. Workers don't inherit the page's
// CSP, so eval works here while staying blocked in the page itself; the worker also has
// no access to the DOM or the preload API, and a runaway loop can't freeze the UI.
// Type-checked with DOM types (shared renderer config), so only use APIs workers also have.

// Block scope keeps these names out of the global scope shared with renderer.ts.
{
  const MAX_DEPTH = 3;
  const MAX_ITEMS = 100;

  function post(message: EvalWorkerMessage): void {
    postMessage(message);
  }

  function formatKey(key: string): string {
    return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
  }

  function formatItems(items: string[], total: number): string {
    if (total > items.length) items.push(`... ${total - items.length} more`);
    return items.join(', ');
  }

  // Readable, single-line representation of a value, similar to a devtools console.
  function format(value: unknown, depth = 0, seen = new Set<object>()): string {
    switch (typeof value) {
      case 'string':
        return JSON.stringify(value);
      case 'number':
        return Object.is(value, -0) ? '-0' : String(value);
      case 'bigint':
        return `${value}n`;
      case 'function':
        return value.name ? `[Function: ${value.name}]` : '[Function (anonymous)]';
      case 'object':
        break;
      default:
        return String(value);
    }
    if (value === null) return 'null';
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (value instanceof Date) return isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
    if (value instanceof RegExp) return String(value);
    if (seen.has(value)) return '[Circular]';

    const nested = depth >= MAX_DEPTH;
    seen.add(value);
    try {
      const inner = (v: unknown) => format(v, depth + 1, seen);
      if (Array.isArray(value)) {
        if (nested) return `[Array(${value.length})]`;
        return `[${formatItems(value.slice(0, MAX_ITEMS).map(inner), value.length)}]`;
      }
      if (value instanceof Map) {
        if (nested) return `[Map(${value.size})]`;
        const entries = [...value].slice(0, MAX_ITEMS).map(([k, v]) => `${inner(k)} => ${inner(v)}`);
        return `Map(${value.size}) {${formatItems(entries, value.size)}}`;
      }
      if (value instanceof Set) {
        if (nested) return `[Set(${value.size})]`;
        return `Set(${value.size}) {${formatItems([...value].slice(0, MAX_ITEMS).map(inner), value.size)}}`;
      }
      if (nested) return '[Object]';
      const keys = Object.keys(value);
      const record = value as Record<string, unknown>;
      const entries = keys.slice(0, MAX_ITEMS).map((k) => `${formatKey(k)}: ${inner(record[k])}`);
      return entries.length ? `{ ${formatItems(entries, keys.length)} }` : '{}';
    } finally {
      seen.delete(value);
    }
  }

  function formatError(error: unknown): string {
    return error instanceof Error ? `${error.name}: ${error.message}` : `Uncaught ${format(error)}`;
  }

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

  // Built-in sheet functions (sum, avg, ...). Loaded after the handlers above so console
  // output and load errors reach the sheet. Synchronous, so it finishes before any entry runs.
  importScripts('sheet-globals.js');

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
}
