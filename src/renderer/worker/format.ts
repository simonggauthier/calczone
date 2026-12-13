// Turns sheet values and errors into the text shown in the console. The worker only ever sends
// strings back.

import type { Value } from './interpreter';

export function format(value: Value): string {
  if (value === undefined) return 'undefined';
  return Object.is(value, -0) ? '-0' : String(value);
}

export function formatError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : `Uncaught ${String(error)}`;
}
