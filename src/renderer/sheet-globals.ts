// Built-in functions available as globals in every sheet. Loaded into each sheet's evaluator
// worker (eval-worker.ts calls importScripts) before any user code runs, so they're
// reinstalled when Esc restarts a worker. Runs in the worker: same API limits as eval-worker.ts.
//
// To add a global, add an entry to `sheetGlobals`. Use method syntax (`name(...) {}`) so the
// function's name shows in results (`[Function: name]`). Avoid names matching `l<n>`, which
// are reserved for entry results.

// Block scope keeps these names out of the global scope shared with renderer.ts.
{
  const sheetGlobals: Record<string, unknown> = {
    sum(...values: (number | number[])[]): number {
      return values.flat().reduce((total, v) => total + v, 0);
    },

    avg(...values: (number | number[])[]): number {
      const flat = values.flat();
      return flat.reduce((total, v) => total + v, 0) / flat.length;
    },

    // range(5) → [0, 1, 2, 3, 4]; range(2, 5) → [2, 3, 4]; range(0, 1, 0.25) → [0, 0.25, 0.5, 0.75]
    range(start: number, end?: number, step = 1): number[] {
      if (end === undefined) [start, end] = [0, start];
      if (step === 0) throw new RangeError('range step must not be 0');
      const result: number[] = [];
      for (let i = 0; step > 0 ? start + i * step < end : start + i * step > end; i++) {
        result.push(start + i * step);
      }
      return result;
    },

    // Renames the sheet's tab; title() or title('') restores the default name. Returns the title.
    title(text: unknown = ''): string {
      const title = String(text).trim();
      const message: EvalWorkerMessage = { type: 'title', title };
      postMessage(message);
      return title;
    },

    // Clears the sheet's output and its l<n> results, like Ctrl+L; numbering restarts at l1.
    // The sheet's renderer does the clearing, so the calling entry's own result is dropped too.
    clear(): void {
      const message: EvalWorkerMessage = { type: 'clear' };
      postMessage(message);
    },

    // Quits the app. The worker can't reach Electron, so it asks the sheet's renderer to.
    exit(): void {
      const message: EvalWorkerMessage = { type: 'exit' };
      postMessage(message);
    },
  };

  // Non-enumerable, like built-ins, but writable and configurable so a sheet can still
  // redefine a name (`sum = ...`, `function sum() {}`) for itself.
  for (const [name, value] of Object.entries(sheetGlobals)) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true, enumerable: false });
  }

  // Tell the sheet's console which functions to suggest. Parameter lists come from the compiled
  // source (`range(start, end, step = 1) {`), so they need no separate documentation.
  const globals: SheetGlobalInfo[] = Object.entries(sheetGlobals)
    .filter(([, value]) => typeof value === 'function')
    .map(([name, value]) => ({ name, params: /^[^(]*\(([^)]*)\)/.exec(String(value))?.[1] ?? '' }));
  const message: EvalWorkerMessage = { type: 'globals', globals };
  postMessage(message);
}
