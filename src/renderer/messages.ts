// Messages exchanged between a sheet's evaluator (sheet-evaluator.ts) and its worker
// (worker/eval-worker.ts). Types only.

export type EvalRequest =
  // Evaluate an entry. `id` is unique within the sheet and matches the entry to its result;
  // `label` is the entry number shown to the user; the result (or what was thrown) is stored
  // in `l<label>`.
  | { type: 'eval'; id: number; label: number; code: string }
  // Delete the `l<n>` results. Entries still running won't store theirs.
  | { type: 'clear' };

// A built-in sheet function, offered as an autocomplete suggestion in the console input.
export interface SheetGlobalInfo {
  name: string;
  params: string; // parameter list as written, e.g. "start, end, step = 1"
}

export type LogLevel = 'log' | 'info' | 'warn' | 'error' | 'debug';

export type EvalWorkerMessage =
  | { type: 'log'; level: LogLevel; text: string }
  | { type: 'result'; id: number; ok: boolean; text: string }
  // Built-in sheet functions, sent once when the worker starts.
  | { type: 'globals'; globals: SheetGlobalInfo[] }
  // Sheet called title(): rename its tab.
  | { type: 'title'; title: string }
  // Sheet called clear(): clear the sheet, as Ctrl+L does.
  | { type: 'clear' }
  // Sheet called exit(): quit the app.
  | { type: 'exit' };
