import { LANGUAGE_VERSION } from '../language/version';
import type { InterpreterState, SavedResult, SavedValue, SavedVariable } from '../language/state';
import type { LogLevel } from './messages';

// The autosaved session: every open sheet, restored on launch as it was left. Stored by the
// main process as JSON (window.session); the shape is ours.
export interface SessionData {
  version: 1;
  opened: number; // TabStrip's sheet counter
  active: number; // index in `tabs`
  tabs: TabData[];
}

export interface TabData {
  number: number; // "Sheet 2", element ids
  title: string; // '' for the default title
  console: ConsoleState;
}

export interface ConsoleState {
  draft: string; // the input's unsent text
  history: string[];
  output: OutputLine[];
  nextLabel: number;
  interpreter: InterpreterState;
}

// A line of a sheet's output log, as ConsoleOutput rendered it.
export type OutputLine =
  | { kind: 'entry'; text: string }
  | { kind: 'result'; label: string; ok: boolean; text: string }
  | { kind: 'log'; level: LogLevel; text: string }
  | { kind: 'notice'; text: string };

// Saves the session shortly after changes (in case the app is killed), and at once on flush().
export class SessionAutosave {
  private readonly snapshot: () => SessionData;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(snapshot: () => SessionData) {
    this.snapshot = snapshot;
  }

  schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      window.session.save(this.json()).catch((error: unknown) => console.error('Saving the session failed:', error));
    }, 500);
  }

  // Saves synchronously; for when the page is unloading.
  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    window.session.saveNow(this.json());
  }

  private json(): string {
    return JSON.stringify(this.snapshot());
  }
}

// The saved session, or undefined if it's missing or not a valid version 1 session. A session
// whose sheets were saved in a newer language version isn't valid.
export function parseSession(json: string | null): SessionData | undefined {
  if (json === null) return undefined;
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return undefined;
  }
  return isSession(data) ? data : undefined;
}

type Fields = Record<string, unknown>;

const LOG_LEVELS: readonly string[] = ['log', 'info', 'warn', 'error', 'debug'] satisfies LogLevel[];

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null;
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function isArrayOf<T>(value: unknown, isItem: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every(isItem);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isSession(data: unknown): data is SessionData {
  if (!isObject(data) || data.version !== 1 || !isCount(data.opened) || !isCount(data.active)) return false;
  if (!isArrayOf(data.tabs, isTab) || data.tabs.length === 0 || data.active >= data.tabs.length) return false;
  // Sheet numbers become element ids, so they must be unique, and new sheets number after them.
  const numbers = data.tabs.map((tab) => tab.number);
  return new Set(numbers).size === numbers.length && Math.max(...numbers) <= data.opened;
}

function isTab(data: unknown): data is TabData {
  return isObject(data) && isCount(data.number) && data.number > 0 && isString(data.title) && isConsole(data.console);
}

function isConsole(data: unknown): data is ConsoleState {
  return (
    isObject(data) &&
    isString(data.draft) &&
    isArrayOf(data.history, isString) &&
    isArrayOf(data.output, isOutputLine) &&
    isCount(data.nextLabel) &&
    data.nextLabel > 0 &&
    isObject(data.interpreter) &&
    isLanguageVersion(data.interpreter.language) &&
    isArrayOf(data.interpreter.results, isSavedResult) &&
    (data.interpreter.functions === undefined || isArrayOf(data.interpreter.functions, isString)) &&
    (data.interpreter.variables === undefined || isArrayOf(data.interpreter.variables, isSavedVariable))
  );
}

// A language version the worker can migrate from: this one or older. Absent means 1.
function isLanguageVersion(value: unknown): boolean {
  return value === undefined || (isCount(value) && value >= 1 && value <= LANGUAGE_VERSION);
}

function isOutputLine(data: unknown): data is OutputLine {
  if (!isObject(data) || !isString(data.text)) return false;
  switch (data.kind) {
    case 'entry':
    case 'notice':
      return true;
    case 'result':
      return isString(data.label) && typeof data.ok === 'boolean';
    case 'log':
      return isString(data.level) && LOG_LEVELS.includes(data.level);
    default:
      return false;
  }
}

function isSavedResult(data: unknown): data is SavedResult {
  if (!isObject(data) || !isCount(data.label) || data.label === 0) return false;
  if (data.ok === true) return data.value === null || isSavedValue(data.value);
  return data.ok === false && isString(data.error);
}

function isSavedVariable(data: unknown): data is SavedVariable {
  return isObject(data) && isString(data.name) && isSavedValue(data.value);
}

// A value as the console shows it, or a list of them.
function isSavedValue(data: unknown): data is SavedValue {
  return isString(data) || (isObject(data) && isArrayOf(data.list, isSavedValue));
}
