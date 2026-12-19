// Built-in functions available in every sheet, called by the Interpreter.
//
// To add one, add an entry to `sheetGlobals`. `params` is shown by autocomplete and checked
// against the call's argument count: a param ending in `?` is optional, and one starting with
// `...` takes any number of arguments. Arguments arrive evaluated, as numbers by default, as
// strings with `takes: 'string'`, or with one type per param (`takes: ['list', 'number']`, the
// last one repeating for `...`); the Interpreter rejects any other type. `returns` is the type it
// returns (`void` for none), which function bodies are checked against. Together they make its
// signature: `function(...number) -> number` for sum. A variadic number
// built-in also takes one list of numbers instead (`sum(range(5))`). `context` lets a built-in
// call a function value as the sheet would (`map`). Avoid names matching `l<n>`, which are
// reserved for entry results. A built-in that acts on the app goes through `context.host`, which
// the worker implements by posting a message that sheet-evaluator.ts handles in the renderer.
// Named without parentheses, a built-in is a function value (its entry here), which can be
// stored in `l<n>` and called through it: `l3(1, 2)`.

import { format } from './format';
import { NUMBER } from './lexer';
import type { SheetGlobalInfo } from './state';
import type { FunctionType, Type, ValueType } from './types';
import { list, type Defined, type List, type SheetFunction, type Value } from './value';

// What the sheet's built-ins can ask of the app around the language. The language itself runs
// anywhere: the worker implements this by posting to the renderer (worker/eval-worker.ts).
export interface SheetHost {
  // Rename the sheet's tab (title()); "" restores the default name.
  title(title: string): void;
  // Clear the sheet, as Ctrl+L does (clear()).
  clear(): void;
  // Quit the app (exit()).
  exit(): void;
  // Connect this device to the sync server with a pairing code or the admin token (pair()).
  pair(secret: string): void;
}

// A host that ignores every request: for an interpreter on its own.
export const NO_HOST: SheetHost = { title() {}, clear() {}, exit() {}, pair() {} };

// What a built-in gets from the Interpreter besides its arguments.
export interface CallContext {
  // How each argument is named in error messages: `l3`, `f()`, `"a"`.
  readonly descriptions: string[];
  // Calls a function value with the same checks as a call in the sheet. `name` and
  // `descriptions` name the function and its arguments in error messages.
  call(fn: SheetFunction, name: string, args: Defined[], descriptions: string[]): Value;
  readonly host: SheetHost;
}

interface SheetGlobalBase {
  name: string;
  params: string[];
  returns: Type;
}

export type SheetGlobal =
  | (SheetGlobalBase & { takes?: 'number'; call(args: number[], context: CallContext): Value })
  | (SheetGlobalBase & { takes: 'string'; call(args: string[], context: CallContext): Value })
  // The Interpreter checked each argument's type: `call` can cast them.
  | (SheetGlobalBase & { takes: ValueType[]; call(args: Defined[], context: CallContext): Value });

// The most items `range` makes, so that `range(1e12)` fails instead of eating the memory.
const MAX_RANGE = 100_000;

// What `n` reads: a number literal with an optional sign, or what `s` gives for NaN and ±Infinity.
const NUMBER_TEXT = new RegExp(`^(?:[+-]?(?:${NUMBER.source}|Infinity)|NaN)$`);

const sheetGlobals: SheetGlobal[] = [
  {
    name: 'sum',
    params: ['...values'],
    returns: 'number',
    call: (values) => values.reduce((total, v) => total + v, 0),
  },
  {
    name: 'avg',
    params: ['...values'],
    returns: 'number',
    call: (values) => values.reduce((total, v) => total + v, 0) / values.length,
  },
  // Math. Values follow the floats, as `0/0` does: `sqrt(-1)` and `ln(0)` are NaN and -Infinity,
  // not errors. Angles are in radians; deg and rad convert.
  {
    name: 'min',
    params: ['...values'],
    returns: 'number',
    call: (values) => {
      if (values.length === 0) throw new RangeError('min() needs at least one value');
      return Math.min(...values);
    },
  },
  {
    name: 'max',
    params: ['...values'],
    returns: 'number',
    call: (values) => {
      if (values.length === 0) throw new RangeError('max() needs at least one value');
      return Math.max(...values);
    },
  },
  unary('abs', Math.abs),
  unary('sqrt', Math.sqrt),
  // `round(2.5)` is 3, `round(-2.5)` -3, `round(3.14159, 2)` 3.14, `round(1234, -2)` 1200.
  {
    name: 'round',
    params: ['x', 'digits?'],
    returns: 'number',
    call: ([x, digits = 0]) => round(x, digits),
  },
  unary('floor', Math.floor),
  unary('ceil', Math.ceil),
  // Toward 0: `trunc(-2.7)` is -2.
  unary('trunc', Math.trunc),
  // -1, 0 or 1 (and -0 for -0, NaN for NaN).
  unary('sign', Math.sign),
  // `x` to the power `y`: `pow(2, 10)` is 1024. The language has no `^` operator.
  {
    name: 'pow',
    params: ['x', 'y'],
    returns: 'number',
    call: ([x, y]) => x ** y,
  },
  unary('exp', Math.exp),
  // The natural logarithm.
  unary('ln', Math.log),
  // Base 10 by default: `log(1000)` is 3, `log(8, 2)` 3.
  {
    name: 'log',
    params: ['x', 'base?'],
    returns: 'number',
    call: ([x, base = 10]) => (base === 10 ? Math.log10(x) : base === 2 ? Math.log2(x) : Math.log(x) / Math.log(base)),
  },
  unary('sin', Math.sin),
  unary('cos', Math.cos),
  unary('tan', Math.tan),
  unary('asin', Math.asin),
  unary('acos', Math.acos),
  unary('atan', Math.atan),
  // The angle of the point (x, y), from -pi() to pi(): `atan2(1, -1)` is 3 * pi() / 4.
  {
    name: 'atan2',
    params: ['y', 'x'],
    returns: 'number',
    call: ([y, x]) => Math.atan2(y, x),
  },
  // Radians to degrees, and back: `sin(rad(30))` is 0.5 (nearly).
  unary('deg', (radians) => (radians * 180) / Math.PI, 'radians'),
  unary('rad', (degrees) => (degrees * Math.PI) / 180, 'degrees'),
  // Calls, not constants: a built-in's name alone is the function (`pi` is <built-in function pi>).
  constant('pi', Math.PI),
  constant('e', Math.E),
  // A number as a string, written as the console shows it: `s(1/4)` is "0.25". Types are
  // strict, so this is how a number goes into text: `"total: " + s(l3)`.
  {
    name: 's',
    params: ['number'],
    returns: 'string',
    call: ([number]) => format(number),
  },
  // A string as a number: `n("2.5")` is 2.5. The whole string must be a number, as `s` writes
  // them (`n("12abc")` and `n(" 1")` throw), so `n(s(x))` is always `x`.
  {
    name: 'n',
    params: ['string'],
    returns: 'number',
    takes: 'string',
    call: ([text]) => {
      if (!NUMBER_TEXT.test(text)) throw new SyntaxError(`${format(text)} is not a number`);
      return Number(text);
    },
  },
  // A list of the arguments, of any types: `list(1, "a", list(2))`. That's also how a list is
  // shown, so a shown list can be typed back in. `list()` is empty.
  {
    name: 'list',
    params: ['...items'],
    returns: 'list',
    takes: ['any'],
    call: (items: Defined[]) => list([...items]),
  },
  // Numbers from `start` up to `end`, excluded, by `step`: `range(2, 5)` is list(2, 3, 4),
  // `range(0, 1, 0.25)` list(0, 0.25, 0.5, 0.75), `range(5, 0, -2)` list(5, 3, 1). With one
  // argument, from 0: `range(3)` is list(0, 1, 2).
  {
    name: 'range',
    params: ['start', 'end?', 'step?'],
    returns: 'list',
    call: (args) => {
      const [start, end, step = 1] = args.length === 1 ? [0, args[0]] : args;
      if (![start, end, step].every(Number.isFinite)) throw new RangeError('range() needs finite numbers');
      if (step === 0) throw new RangeError('range() step must not be 0');
      const items: number[] = [];
      for (let i = 0; step > 0 ? start + i * step < end : start + i * step > end; i++) {
        if (i === MAX_RANGE) throw new RangeError(`range() would make more than ${MAX_RANGE} items`);
        items.push(start + i * step);
      }
      return list(items);
    },
  },
  // How many items a list has.
  {
    name: 'len',
    params: ['list'],
    returns: 'number',
    takes: ['list'],
    call: ([items]: Defined[]) => (items as List).length,
  },
  // A list's item, counting from 0, like `range`: `at(list(7, 8, 9), 0)` is 7.
  {
    name: 'at',
    params: ['list', 'index'],
    returns: 'any',
    takes: ['list', 'number'],
    call: (args: Defined[]) => {
      const [items, index] = args as [List, number];
      if (!Number.isInteger(index) || index < 0 || index >= items.length) {
        const count = `${items.length} item${items.length === 1 ? '' : 's'}`;
        throw new RangeError(`at() index ${format(index)} is out of range for a list of ${count}`);
      }
      return items[index];
    },
  },
  // A list of what the function gives for each item: `map(sq, range(1, 4))` is list(1, 4, 9).
  {
    name: 'map',
    params: ['function', 'list'],
    returns: 'list',
    takes: [{ params: [{ type: 'any' }], returns: 'any' }, 'list'],
    call: (args: Defined[], { descriptions: [name, items], call }: CallContext) => {
      const [fn, values] = args as [SheetFunction, List];
      return list(
        values.map((value, i) => {
          const result = call(fn, name, [value], [`item ${i + 1} of ${items}`]);
          if (result === undefined) throw new TypeError(`${name}() has no value`);
          return result;
        }),
      );
    },
  },
  // Renames the sheet's tab and returns the title, on one line and trimmed. `title("")` restores
  // the default name ("Sheet 2").
  {
    name: 'title',
    params: ['text'],
    returns: 'string',
    takes: 'string',
    call: ([text], { host }) => {
      const title = text.replace(/\s+/g, ' ').trim();
      host.title(title);
      return title;
    },
  },
  // Clears the sheet's output, its l<n> results, functions and variables, like Ctrl+L; numbering
  // restarts at l1. The renderer does the clearing, so the calling entry's own result is
  // dropped too.
  {
    name: 'clear',
    params: [],
    returns: 'void',
    call: (_, { host }) => {
      host.clear();
      return undefined;
    },
  },
  // Quits the app. The worker can't reach Electron, so it asks the renderer to.
  {
    name: 'exit',
    params: [],
    returns: 'void',
    call: (_, { host }) => {
      host.exit();
      return undefined;
    },
  },
  // Connects this device to the sync server (the app's default one) with a pairing code from
  // another device (XXXXX-XXXXX) or the server's admin token. The app does it after the entry:
  // a notice says how it went, and the secret is masked in the entry and the input history.
  {
    name: 'pair',
    params: ['secret'],
    returns: 'void',
    takes: 'string',
    call: ([secret], { host }) => {
      const trimmed = secret.trim();
      if (trimmed.length < 10) throw new Error('pair() takes a pairing code (XXXXX-XXXXX) or the admin token');
      host.pair(trimmed);
      return undefined;
    },
  },
];

// A built-in taking one number and returning one.
function unary(name: string, fn: (x: number) => number, param = 'x'): SheetGlobal {
  return { name, params: [param], returns: 'number', call: ([x]) => fn(x) };
}

// A built-in with no params that returns a number.
function constant(name: string, value: number): SheetGlobal {
  return { name, params: [], returns: 'number', call: () => value };
}

// `x` rounded to `digits` decimal digits (negative: to tens, hundreds...), halves away from 0.
// The decimal point is moved in the number's text rather than by multiplying, so it rounds the
// number as shown: round(1.005, 2) is 1.01, where 1.005 * 100 would be 100.49999999999999.
function round(x: number, digits: number): number {
  if (!Number.isInteger(digits)) throw new RangeError(`round() digits must be a whole number, not ${format(digits)}`);
  const shifted = shift(Math.abs(x), digits);
  // NaN and ±Infinity, or more digits than a float has: nothing to round.
  if (!Number.isFinite(shifted)) return x;
  return Math.sign(x) * shift(Math.round(shifted), -digits);
}

// `x` (finite, or the result isn't) times 10^digits, exactly as written in decimal.
function shift(x: number, digits: number): number {
  const [mantissa, exponent = '0'] = String(x).split('e');
  return Number(`${mantissa}e${Number(exponent) + digits}`);
}

const signatures = new Map<SheetGlobal, FunctionType>(
  sheetGlobals.map((global) => {
    const { params, takes, returns } = global;
    const types: ValueType[] = takes === undefined ? ['number'] : typeof takes === 'string' ? [takes] : takes;
    const signature = params.map((param, i) => ({
      type: types[Math.min(i, types.length - 1)],
      ...(param.startsWith('...') && { rest: true }),
      ...(param.endsWith('?') && { optional: true }),
    }));
    return [global, { params: signature, returns }];
  }),
);

// A built-in's signature, from its params, `takes` and `returns`: `function(number, number?,
// number?) -> list` for range.
export function builtinSignature(global: SheetGlobal): FunctionType {
  return signatures.get(global)!;
}

export function findSheetGlobal(name: string): SheetGlobal | undefined {
  return sheetGlobals.find((global) => global.name === name);
}

// For the sheet's console to suggest.
export function sheetGlobalInfo(): SheetGlobalInfo[] {
  return sheetGlobals.map(({ name, params }) => ({ name, params: params.join(', ') }));
}
