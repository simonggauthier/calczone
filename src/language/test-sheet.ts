// Test helpers: a sheet's interpreter driven as the worker drives it, and what its built-ins ask
// of the app.

import { format, formatError } from './format';
import { Interpreter } from './interpreter';
import type { SheetHost } from './sheet-globals';

// A request a built-in made of the host: `['title', 'My budget']`, `['clear']`, `['exit']`,
// `['pair', 'ABCDE-FGHJK']`.
export type HostRequest = ['title', string] | ['clear'] | ['exit'] | ['pair', string];

export class TestSheet {
  readonly interpreter: Interpreter;
  // What title(), clear(), exit() and pair() asked of the app, in order. Only for an interpreter the
  // sheet made.
  readonly requests: HostRequest[] = [];
  private label: number;

  // `label`: the last entry's, for an interpreter that already has results.
  constructor(interpreter?: Interpreter, label = 0) {
    const host: SheetHost = {
      title: (title) => this.requests.push(['title', title]),
      clear: () => this.requests.push(['clear']),
      exit: () => this.requests.push(['exit']),
      pair: (secret) => this.requests.push(['pair', secret]),
    };
    this.interpreter = interpreter ?? new Interpreter(host);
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
