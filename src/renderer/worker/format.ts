// Turns sheet values and errors into the text shown in the console. The worker only ever sends
// strings back.

import type { SavedValue } from '../messages';
import { UserFunction } from './user-function';
import { isList, type Defined, type Value } from './value';

// Strings are shown quoted and escaped as JSON, which is also valid sheet syntax. A function
// value is shown as `<function title>` for a built-in, with its definition for a user function:
// `<function f(x) = x^2>`. A list is shown as the call that makes it: `list(1, "a", list(2))`.
export function format(value: Value): string {
  if (value === undefined) return 'undefined';
  if (isList(value)) return `list(${value.map(format).join(', ')})`;
  if (value instanceof UserFunction) return `<function ${value.source}>`;
  if (typeof value === 'object') return `<function ${value.name}>`;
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
