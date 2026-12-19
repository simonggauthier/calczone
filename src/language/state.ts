// What the Interpreter gives the app as plain data: its state, for saving the session, and the
// sheet's names, for autocomplete. Types only.

// What the interpreter keeps between entries, as plain data for saving the session.
export interface InterpreterState {
  // The language version it was written in (LANGUAGE_VERSION). Absent in sessions saved before
  // versioning, which are version 1.
  language?: number;
  results: SavedResult[];
  // The sheet's functions, as their definitions (`sq(x: number) -> number = x^2`). Absent in
  // sessions saved before functions existed.
  functions?: string[];
  // The sheet's variables. Absent in sessions saved before variables existed.
  variables?: SavedVariable[];
}

// A value saved as the console shows it (strings quoted), since JSON can't hold NaN, ±Infinity or
// -0. A list is saved item by item instead: its text can't be read back safely, as the source of
// a user function inside it has no clear end.
export type SavedValue = string | { list: SavedValue[] };

// A variable and its value, saved like a result's.
export interface SavedVariable {
  name: string;
  value: SavedValue;
}

// A stored `l<label>` result.
export type SavedResult =
  | { label: number; ok: true; value: SavedValue | null } // null: no value (undefined)
  | { label: number; ok: false; error: string }; // formatted, e.g. "TypeError: ..."

// A sheet name (a built-in, or a function or variable defined in the sheet), offered as an
// autocomplete suggestion in the console input.
export interface SheetGlobalInfo {
  name: string;
  // Parameter list, e.g. "...values"; empty if none. Absent for a variable that doesn't hold a
  // function.
  params?: string;
}
