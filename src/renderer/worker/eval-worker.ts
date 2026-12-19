// Web Worker that evaluates a sheet's console input and posts back formatted results.
// Each sheet has its own worker, hence its own results. Entries are evaluated by our own
// Interpreter, not as JavaScript. Running in a worker keeps a long evaluation from freezing the
// UI, and lets Esc stop one by terminating the worker.

import { format, formatError } from '../../language/format';
import { Interpreter } from '../../language/interpreter';
import { stateVersion } from '../../language/migrations';
import { LANGUAGE_VERSION } from '../../language/version';
import type { EvalRequest } from '../messages';
import { post } from './post';

// A bug in the interpreter itself shouldn't fail silently.
addEventListener('error', (e) => {
  post({ type: 'log', level: 'error', text: formatError(e.error ?? e.message) });
});

// The built-ins that act on the app ask the renderer to (sheet-evaluator.ts).
const interpreter = new Interpreter({
  title: (title) => post({ type: 'title', title }),
  clear: () => post({ type: 'clear' }),
  exit: () => post({ type: 'exit' }),
  pair: (secret) => post({ type: 'pair', secret }),
});
post({ type: 'globals', globals: interpreter.completions() });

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
  switch (request.type) {
    case 'eval':
      evaluate(request.id, request.label, request.code);
      break;
    case 'clear':
      interpreter.clear();
      break;
    case 'restore':
      interpreter.restore(request.state);
      // A migrated state is new to the renderer, which saves it.
      if (stateVersion(request.state) !== LANGUAGE_VERSION) break;
      post({ type: 'globals', globals: interpreter.completions() });
      return; // the renderer already has this state
  }
  // Pushed rather than requested: the renderer saves the session while unloading, when it
  // can't wait for an answer, and a busy worker couldn't give one anyway.
  post({ type: 'state', state: interpreter.snapshot() });
  // An entry may have defined a function or variable, and clearing deletes them: autocomplete
  // follows.
  post({ type: 'globals', globals: interpreter.completions() });
});
