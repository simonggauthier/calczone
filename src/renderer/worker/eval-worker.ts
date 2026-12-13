// Web Worker that evaluates a sheet's console input and posts back formatted results.
// Each sheet has its own worker, hence its own results. Entries are evaluated by our own
// Interpreter, not as JavaScript. Running in a worker keeps a long evaluation from freezing the
// UI, and lets Esc stop one by terminating the worker.

import type { EvalRequest } from '../messages';
import { format, formatError } from './format';
import { Interpreter } from './interpreter';
import { post } from './post';
import { sheetGlobalInfo } from './sheet-globals';

// A bug in the interpreter itself shouldn't fail silently.
addEventListener('error', (e) => {
  post({ type: 'log', level: 'error', text: formatError(e.error ?? e.message) });
});

const interpreter = new Interpreter();
post({ type: 'globals', globals: sheetGlobalInfo() });

// Evaluation is synchronous, so a `clear` request can't arrive while an entry is running.
function evaluate(id: number, label: number, code: string): void {
  let text: string;
  try {
    text = format(interpreter.evaluate(code, label));
  } catch (error) {
    post({ type: 'result', id, ok: false, text: formatError(error) });
    return;
  }
  post({ type: 'result', id, ok: true, text });
}

addEventListener('message', (e: MessageEvent<EvalRequest>) => {
  const request = e.data;
  if (request.type === 'clear') interpreter.clearResults();
  else evaluate(request.id, request.label, request.code);
});
