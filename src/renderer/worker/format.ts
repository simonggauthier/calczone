// Turns sheet values and errors into the text shown in the console. The worker only ever sends
// strings back.

import type { Value } from './interpreter';

// Strings are shown quoted and escaped as JSON, which is also valid sheet syntax. A function
// value (a built-in) is shown as `<function title>`.
export function format(value: Value): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'object') return `<function ${value.name}>`;
  if (typeof value === 'string') return JSON.stringify(value);
  return Object.is(value, -0) ? '-0' : String(value);
}

// The value `format` showed as `text`, exactly (incl. -0 and NaN). For restoring a session.
export function parseFormatted(text: string): number | string {
  return text.startsWith('"') ? (JSON.parse(text) as string) : Number(text);
}

export function formatError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : `Uncaught ${String(error)}`;
}
