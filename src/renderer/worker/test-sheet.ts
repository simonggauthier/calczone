// Test helpers: a sheet's interpreter driven as the worker drives it, and the messages built-ins
// post to the renderer.

import { vi } from 'vitest';
import type { EvalWorkerMessage } from '../messages';
import { format, formatError } from './format';
import { Interpreter } from './interpreter';

export class TestSheet {
  readonly interpreter: Interpreter;
  private label: number;

  // `label`: the last entry's, for an interpreter that already has results.
  constructor(interpreter = new Interpreter(), label = 0) {
    this.interpreter = interpreter;
    this.label = label;
  }

  // Evaluates entries as the next l<n>s and returns what the console shows for the last one: its
  // value, or the error.
  run(...entries: string[]): string {
    let shown = '';
    for (const code of entries) {
      this.label++;
      try {
        shown = format(this.interpreter.evaluate(code, this.label));
      } catch (error) {
        shown = formatError(error);
      }
    }
    return shown;
  }
}

// What the console shows for the last of `entries`, in a fresh sheet.
export function run(...entries: string[]): string {
  return new TestSheet().run(...entries);
}

// The messages the worker posts from now on (it calls the global `postMessage`, which Node
// doesn't have). Undone by `vi.unstubAllGlobals()`.
export function capturePosts(): EvalWorkerMessage[] {
  const posted: EvalWorkerMessage[] = [];
  vi.stubGlobal('postMessage', (message: EvalWorkerMessage) => posted.push(message));
  return posted;
}
