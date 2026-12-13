// Turns sheet values into the text shown in the console. The worker only ever sends strings
// back, so arbitrary values never need to be structured-cloneable.

const MAX_DEPTH = 3;
const MAX_ITEMS = 100;

function formatKey(key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
}

function formatItems(items: string[], total: number): string {
  if (total > items.length) items.push(`... ${total - items.length} more`);
  return items.join(', ');
}

// Readable, single-line representation of a value, similar to a devtools console.
export function format(value: unknown, depth = 0, seen = new Set<object>()): string {
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'number':
      return Object.is(value, -0) ? '-0' : String(value);
    case 'bigint':
      return `${value}n`;
    case 'function':
      return value.name ? `[Function: ${value.name}]` : '[Function (anonymous)]';
    case 'object':
      break;
    default:
      return String(value);
  }
  if (value === null) return 'null';
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (value instanceof Date) return isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  if (value instanceof RegExp) return String(value);
  if (seen.has(value)) return '[Circular]';

  const nested = depth >= MAX_DEPTH;
  seen.add(value);
  try {
    const inner = (v: unknown) => format(v, depth + 1, seen);
    if (Array.isArray(value)) {
      if (nested) return `[Array(${value.length})]`;
      return `[${formatItems(value.slice(0, MAX_ITEMS).map(inner), value.length)}]`;
    }
    if (value instanceof Map) {
      if (nested) return `[Map(${value.size})]`;
      const entries = [...value].slice(0, MAX_ITEMS).map(([k, v]) => `${inner(k)} => ${inner(v)}`);
      return `Map(${value.size}) {${formatItems(entries, value.size)}}`;
    }
    if (value instanceof Set) {
      if (nested) return `[Set(${value.size})]`;
      return `Set(${value.size}) {${formatItems([...value].slice(0, MAX_ITEMS).map(inner), value.size)}}`;
    }
    if (nested) return '[Object]';
    const keys = Object.keys(value);
    const record = value as Record<string, unknown>;
    const entries = keys.slice(0, MAX_ITEMS).map((k) => `${formatKey(k)}: ${inner(record[k])}`);
    return entries.length ? `{ ${formatItems(entries, keys.length)} }` : '{}';
  } finally {
    seen.delete(value);
  }
}

export function formatError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : `Uncaught ${format(error)}`;
}
