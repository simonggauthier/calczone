// Messages exchanged between a sheet's console (renderer.ts) and its evaluator worker
// (eval-worker.ts). Ambient so both classic scripts can use them.

interface EvalRequest {
  // Entry number within the sheet; a successful result is stored in the global `l<id>`.
  id: number;
  code: string;
}

// A built-in sheet function, offered as an autocomplete suggestion in the console input.
interface SheetGlobalInfo {
  name: string;
  params: string; // parameter list as written, e.g. "start, end, step = 1"
}

type LogLevel = 'log' | 'info' | 'warn' | 'error' | 'debug';

type EvalWorkerMessage =
  | { type: 'log'; level: LogLevel; text: string }
  | { type: 'result'; id: number; ok: boolean; text: string }
  // Built-in sheet functions, sent once when the worker starts.
  | { type: 'globals'; globals: SheetGlobalInfo[] }
  // Sheet called exit(): quit the app.
  | { type: 'exit' };
