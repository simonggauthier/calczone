// Upgrades interpreter states saved by an older language version, so restore() only ever reads
// the current one. Migrations work on the plain data (function sources, formatted values) and
// can't rely on the current lexer or parser to read old syntax.

import { LANGUAGE_VERSION } from '../language';
import type { InterpreterState, SavedValue } from '../messages';

type Migration = (state: InterpreterState) => InterpreterState;

// MIGRATIONS[v - 1] turns a version v state into a version v + 1 one.
const MIGRATIONS: Migration[] = [
  // 1 → 2: lists. The new built-ins' names are reserved, so the sheet's functions and variables
  // that had them are dropped. Results holding such a function fail when restored.
  (state) => {
    const reserved = ['list', 'range', 'len', 'at', 'map'];
    return {
      ...state,
      functions: state.functions?.filter((source) => !reserved.includes(source.slice(0, source.indexOf('(')).trim())),
      variables: state.variables?.filter(({ name }) => !reserved.includes(name)),
    };
  },
  // 2 → 3: function values show their kind. `<function sum>` becomes `<built-in function sum>`,
  // and `<function f(x) = x^2>` (a source always has a `(`) `<user function f(x) = x^2>`.
  (state) => ({
    ...state,
    results: state.results.map((result) => (result.ok && result.value !== null ? { ...result, value: withFunctionKinds(result.value) } : result)),
    variables: state.variables?.map((variable) => ({ ...variable, value: withFunctionKinds(variable.value) })),
  }),
  // 3 → 4: user functions declare their types (`sq(x: number) -> number = x^2`), which saved
  // ones don't, so they're deleted, with the results and variables holding one.
  (state) => ({
    ...state,
    results: state.results.filter((result) => !result.ok || result.value === null || !holdsUserFunction(result.value)),
    functions: [],
    variables: state.variables?.filter(({ value }) => !holdsUserFunction(value)),
  }),
];

// Whether a version 3 saved value is a user function, or a list holding one.
function holdsUserFunction(value: SavedValue): boolean {
  if (typeof value === 'object') return value.list.some(holdsUserFunction);
  return value.startsWith('<user function ');
}

// A version 2 saved value, with its functions' kinds shown, in lists too.
function withFunctionKinds(value: SavedValue): SavedValue {
  if (typeof value === 'object') return { list: value.list.map(withFunctionKinds) };
  const match = /^<function (.*)>$/s.exec(value);
  if (!match) return value;
  return `<${match[1].includes('(') ? 'user' : 'built-in'} function ${match[1]}>`;
}

if (MIGRATIONS.length !== LANGUAGE_VERSION - 1) {
  const expected = LANGUAGE_VERSION - 1;
  throw new Error(`Language version ${LANGUAGE_VERSION} needs ${expected} migrations, has ${MIGRATIONS.length}`);
}

// The language version a saved state was written in.
export function stateVersion(state: InterpreterState): number {
  return state.language ?? 1;
}

// `state` in the current language version, or an older one `to` (for testing a migration).
export function migrate(state: InterpreterState, to = LANGUAGE_VERSION): InterpreterState {
  const version = stateVersion(state);
  if (version > LANGUAGE_VERSION) {
    throw new RangeError(`Language version ${version} is newer than this calczone's (${LANGUAGE_VERSION})`);
  }
  let migrated = state;
  for (let v = version; v < to; v++) migrated = MIGRATIONS[v - 1](migrated);
  return { ...migrated, language: Math.max(version, to) };
}
