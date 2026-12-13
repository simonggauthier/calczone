// Built-in functions available in every sheet, called by the Interpreter.
//
// To add one, add an entry to `sheetGlobals`. `params` is shown by autocomplete and checked
// against the call's argument count unless one starts with `...` (any number of arguments).
// Arguments arrive evaluated, as numbers, or as strings with `takes: 'string'`; the Interpreter
// rejects any other type. Avoid names matching `l<n>`, which are reserved for entry results. A
// built-in that needs the UI posts a message that sheet-evaluator.ts handles in the renderer.
// Named without parentheses, a built-in is a function value (its entry here), which can be
// stored in `l<n>` and called through it: `l3(1, 2)`.

import type { SheetGlobalInfo } from '../messages';
import { format } from './format';
import type { Value } from './interpreter';
import { NUMBER } from './lexer';
import { post } from './post';

interface SheetGlobalBase {
  name: string;
  params: string[];
}

export type SheetGlobal =
  | (SheetGlobalBase & { takes?: 'number'; call(args: number[]): Value })
  | (SheetGlobalBase & { takes: 'string'; call(args: string[]): Value });

// What `n` reads: a number literal with an optional sign, or what `s` gives for NaN and ±Infinity.
const NUMBER_TEXT = new RegExp(`^(?:[+-]?(?:${NUMBER.source}|Infinity)|NaN)$`);

const sheetGlobals: SheetGlobal[] = [
  {
    name: 'sum',
    params: ['...values'],
    call: (values) => values.reduce((total, v) => total + v, 0),
  },
  {
    name: 'avg',
    params: ['...values'],
    call: (values) => values.reduce((total, v) => total + v, 0) / values.length,
  },
  // A number as a string, written as the console shows it: `s(1/4)` is "0.25". Types are
  // strict, so this is how a number goes into text: `"total: " + s(l3)`.
  {
    name: 's',
    params: ['number'],
    call: ([number]) => format(number),
  },
  // A string as a number: `n("2.5")` is 2.5. The whole string must be a number, as `s` writes
  // them (`n("12abc")` and `n(" 1")` throw), so `n(s(x))` is always `x`.
  {
    name: 'n',
    params: ['string'],
    takes: 'string',
    call: ([text]) => {
      if (!NUMBER_TEXT.test(text)) throw new SyntaxError(`${format(text)} is not a number`);
      return Number(text);
    },
  },
  // Renames the sheet's tab and returns the title, on one line and trimmed. `title("")` restores
  // the default name ("Sheet 2").
  {
    name: 'title',
    params: ['text'],
    takes: 'string',
    call: ([text]) => {
      const title = text.replace(/\s+/g, ' ').trim();
      post({ type: 'title', title });
      return title;
    },
  },
  // Clears the sheet's output, its l<n> results, functions and variables, like Ctrl+L; numbering
  // restarts at l1. The renderer does the clearing, so the calling entry's own result is
  // dropped too.
  {
    name: 'clear',
    params: [],
    call: () => {
      post({ type: 'clear' });
      return undefined;
    },
  },
  // Quits the app. The worker can't reach Electron, so it asks the renderer to.
  {
    name: 'exit',
    params: [],
    call: () => {
      post({ type: 'exit' });
      return undefined;
    },
  },
];

export function findSheetGlobal(name: string): SheetGlobal | undefined {
  return sheetGlobals.find((global) => global.name === name);
}

// For the sheet's console to suggest.
export function sheetGlobalInfo(): SheetGlobalInfo[] {
  return sheetGlobals.map(({ name, params }) => ({ name, params: params.join(', ') }));
}
