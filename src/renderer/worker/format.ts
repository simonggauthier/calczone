// Turns sheet values and errors into the text shown in the console. The worker only ever sends
// strings back.

import type { SavedValue } from '../messages';
import type { Expression } from './ast';
import { UserFunction } from './user-function';
import { isList, type Defined, type Value } from './value';

// Strings are shown quoted and escaped as JSON, which is also valid sheet syntax. A function
// value is shown with its kind: `<built-in function title>`, or a user function with its
// definition, `<user function sq(x: number) -> number = x^2>`. A list is shown as the call that
// makes it: `list(1, "a", list(2))`.
export function format(value: Value): string {
  if (value === undefined) return 'undefined';
  if (isList(value)) return `list(${value.map(format).join(', ')})`;
  if (value instanceof UserFunction) return `<user function ${value.source}>`;
  if (typeof value === 'object') return `<built-in function ${value.name}>`;
  if (typeof value === 'string') return JSON.stringify(value);
  return Object.is(value, -0) ? '-0' : String(value);
}

// A value for saving the session: as `format` shows it, but a list item by item.
export function saveValue(value: Defined): SavedValue {
  return isList(value) ? { list: value.map(saveValue) } : format(value);
}

// The value `format` showed as `text`, exactly (incl. -0 and NaN). For restoring a session.
export function parseFormatted(text: string): number | string {
  return text.startsWith('"') ? (JSON.parse(text) as string) : Number(text);
}

export function formatError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : `Uncaught ${String(error)}`;
}

// How an operand is named in error messages.
export function describe(expression: Expression): string {
  if (expression.kind === 'call') return `${expression.name}()`;
  if (expression.kind === 'reference') return expression.name;
  if (expression.kind === 'string' || expression.kind === 'number') return format(expression.value);
  return 'operand';
}
