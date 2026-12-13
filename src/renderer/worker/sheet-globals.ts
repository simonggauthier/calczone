// Built-in functions available in every sheet, called by the Interpreter.
//
// To add one, add an entry to `sheetGlobals`. `params` is shown by autocomplete and checked
// against the call's argument count unless one starts with `...` (any number of arguments).
// Arguments arrive evaluated, as numbers. Avoid names matching `l<n>`, which are reserved for
// entry results. A built-in that needs the UI posts a message that sheet-evaluator.ts handles
// in the renderer.

import type { SheetGlobalInfo } from '../messages';
import type { Value } from './interpreter';
import { post } from './post';

export interface SheetGlobal {
  name: string;
  params: string[];
  call(args: number[]): Value;
}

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
  // Clears the sheet's output and its l<n> results, like Ctrl+L; numbering restarts at l1.
  // The renderer does the clearing, so the calling entry's own result is dropped too.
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
