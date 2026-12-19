// Messages exchanged between a sheet's evaluator (sheet-evaluator.ts) and its worker
// (worker/eval-worker.ts). Types only.

import type { InterpreterState, SheetGlobalInfo } from '../language/state';

export type EvalRequest =
  // Evaluate an entry. `id` is unique within the sheet and matches the entry to its result;
  // `label` is the entry number shown to the user; the result (or what was thrown) is stored
  // in `l<label>`.
  | { type: 'eval'; id: number; label: number; code: string }
  // Delete the `l<n>` results and the sheet's functions and variables. Entries still running
  // won't store their results.
  | { type: 'clear' }
  // Replace the interpreter's state with a saved one. Sent first, to a fresh worker.
  | { type: 'restore'; state: InterpreterState };

export type LogLevel = 'log' | 'info' | 'warn' | 'error' | 'debug';

export type EvalWorkerMessage =
  | { type: 'log'; level: LogLevel; text: string }
  | { type: 'result'; id: number; ok: boolean; text: string }
  // The interpreter's state, sent after every change so the renderer can save it at any time.
  | { type: 'state'; state: InterpreterState }
  // The sheet's names (built-ins, its functions and variables): sent when the worker starts and
  // after every change.
  | { type: 'globals'; globals: SheetGlobalInfo[] }
  // Sheet called title(): rename its tab.
  | { type: 'title'; title: string }
  // Sheet called clear(): clear the sheet, as Ctrl+L does.
  | { type: 'clear' }
  // Sheet called exit(): quit the app.
  | { type: 'exit' }
  // Sheet called pair(): connect to the sync server with this pairing code or admin token.
  | { type: 'pair'; secret: string };
