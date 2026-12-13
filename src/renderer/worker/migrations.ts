// Upgrades interpreter states saved by an older language version, so restore() only ever reads
// the current one. Migrations work on the plain data (function sources, formatted values) and
// can't rely on the current lexer or parser to read old syntax.

import { LANGUAGE_VERSION } from '../language';
import type { InterpreterState } from '../messages';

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
];

if (MIGRATIONS.length !== LANGUAGE_VERSION - 1) {
  const expected = LANGUAGE_VERSION - 1;
  throw new Error(`Language version ${LANGUAGE_VERSION} needs ${expected} migrations, has ${MIGRATIONS.length}`);
}

// The language version a saved state was written in.
export function stateVersion(state: InterpreterState): number {
  return state.language ?? 1;
}

// `state` in the current language version.
export function migrate(state: InterpreterState): InterpreterState {
  const version = stateVersion(state);
  if (version > LANGUAGE_VERSION) {
    throw new RangeError(`Language version ${version} is newer than this CalcZone's (${LANGUAGE_VERSION})`);
  }
  let migrated = state;
  for (let v = version; v < LANGUAGE_VERSION; v++) migrated = MIGRATIONS[v - 1](migrated);
  return { ...migrated, language: LANGUAGE_VERSION };
}
