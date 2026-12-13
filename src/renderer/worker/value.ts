// Sheet values and their types. Types are strict: operands are checked, never converted.

import type { SheetGlobal } from './sheet-globals';
import type { UserFunction } from './user-function';

// A function value: a built-in named without parentheses (`title`), or one defined in the sheet.
export type SheetFunction = SheetGlobal | UserFunction;

// A list, from `list(...)` or `range(...)`. Never changed: `+` and `map` make new ones.
export type List = readonly Defined[];

// A value that exists: what a variable or a list item holds.
export type Defined = number | string | SheetFunction | List;

// A sheet value. `undefined` is what a built-in with nothing to return gives (e.g. `clear()`).
export type Value = Defined | undefined;

// A value's type as error messages and built-ins' `takes` name it.
export type TypeName = 'number' | 'string' | 'list' | 'function';

export function isList(value: Value): value is List {
  return Array.isArray(value);
}

export function isFunction(value: Value): value is SheetFunction {
  return typeof value === 'object' && !isList(value);
}

export function typeName(value: Defined): TypeName {
  if (isList(value)) return 'list';
  return typeof value === 'object' ? 'function' : typeof value === 'number' ? 'number' : 'string';
}

// A list of these items, frozen.
export function list(items: Defined[]): List {
  return Object.freeze(items);
}
