// Messages exchanged between a sheet's console (renderer.ts) and its evaluator worker
// (eval-worker.ts). Ambient so both classic scripts can use them.

interface EvalRequest {
  // Entry number within the sheet; a successful result is stored in the global `l<id>`.
  id: number;
  code: string;
}

type LogLevel = 'log' | 'info' | 'warn' | 'error' | 'debug';

type EvalWorkerMessage =
  | { type: 'log'; level: LogLevel; text: string }
  | { type: 'result'; id: number; ok: boolean; text: string }
  // Sheet called exit(): quit the app.
  | { type: 'exit' };
