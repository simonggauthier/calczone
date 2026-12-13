import { LANGUAGE_VERSION } from '../language';
import type { InterpreterState, SheetGlobalInfo } from '../messages';
import type { Assignment, BinaryOperator, Entry, Expression, FunctionDefinition } from './ast';
import { format, formatError, parseFormatted } from './format';
import { Lexer } from './lexer';
import { migrate } from './migrations';
import { Parser } from './parser';
import { findSheetGlobal, sheetGlobalInfo, type SheetGlobal } from './sheet-globals';
import { UserFunction } from './user-function';

// A function value: a built-in named without parentheses (`title`), or one defined in the sheet.
export type SheetFunction = SheetGlobal | UserFunction;

// A sheet value. `undefined` is what a built-in with nothing to return gives (e.g. `clear()`).
export type Value = number | string | SheetFunction | undefined;

// What a variable holds: any value but none.
type Defined = Exclude<Value, undefined>;

// How a function value is shown and saved: `<function title>` for a built-in,
// `<function f(x) = x^2>` for a user function.
const FUNCTION_TEXT = /^<function (.*)>$/;

// An entry's outcome, kept as `l<label>`. The error is kept formatted, as it's shown.
type Result = { ok: true; value: Value } | { ok: false; error: string };

// Entry results: `l1`, `l2`, ... (no leading zero).
const RESULT_NAME = /^l([1-9]\d*)$/;

// A function call's parameters, by name. Entries outside a function have none.
type Scope = ReadonlyMap<string, Value>;
const NO_PARAMS: Scope = new Map();

// Evaluates a sheet's entries and keeps their results, so later entries can refer to them, and
// the functions and variables they define. Functions and variables share one set of names: a
// definition replaces a variable of the same name, and an assignment a function. Types are
// strict: operands are checked (`number`, `string`, `add`), never converted.
export class Interpreter {
  private readonly results = new Map<number, Result>();
  private readonly functions = new Map<string, UserFunction>();
  private readonly variables = new Map<string, Defined>();

  // Evaluates an entry and stores its value, or what it threw, as `l<label>`. A definition's
  // value is the function it defines, an assignment's the value it assigns.
  evaluate(code: string, label: number): Value {
    try {
      const value = this.evaluateEntry(parse(code), code.trim());
      this.results.set(label, { ok: true, value });
      return value;
    } catch (error) {
      this.results.set(label, { ok: false, error: formatError(error) });
      throw error;
    }
  }

  // Deletes the results, the functions and the variables.
  clear(): void {
    this.results.clear();
    this.functions.clear();
    this.variables.clear();
  }

  // Built-ins, then the sheet's functions, then its variables, for autocomplete. A variable
  // holding a function is suggested as one.
  completions(): SheetGlobalInfo[] {
    const defined = [...this.functions.values()].map(({ name, params }) => ({ name, params: params.join(', ') }));
    const variables = [...this.variables].map(([name, value]) =>
      typeof value === 'object' ? { name, params: value.params.join(', ') } : { name },
    );
    return [...sheetGlobalInfo(), ...defined, ...variables];
  }

  // The results, functions and variables as plain data, for saving the session.
  snapshot(): InterpreterState {
    return {
      language: LANGUAGE_VERSION,
      results: [...this.results].map(([label, result]) =>
        result.ok
          ? { label, ok: true, value: result.value === undefined ? null : format(result.value) }
          : { label, ok: false, error: result.error },
      ),
      functions: [...this.functions.values()].map((fn) => fn.source),
      variables: [...this.variables].map(([name, value]) => ({ name, value: format(value) })),
    };
  }

  // Replaces the results, functions and variables with saved ones, from any language version up
  // to this one.
  restore(saved: InterpreterState): void {
    const state = migrate(saved);
    this.functions.clear();
    for (const source of state.functions ?? []) {
      try {
        const fn = parseFunction(source);
        this.functions.set(fn.name, fn);
      } catch {
        // No longer valid (e.g. a built-in now has its name): dropped.
      }
    }
    this.variables.clear();
    for (const { name, value } of state.variables ?? []) {
      try {
        checkName(name);
      } catch {
        continue; // a built-in now has its name: dropped
      }
      // A function value that can't be restored drops the variable too.
      const restored = restoreValue(value);
      if (restored.ok && restored.value !== undefined) this.variables.set(name, restored.value);
    }
    this.results.clear();
    for (const saved of state.results) {
      this.results.set(saved.label, saved.ok ? restoreValue(saved.value) : { ok: false, error: saved.error });
    }
  }

  private evaluateEntry(entry: Entry, source: string): Value {
    switch (entry.kind) {
      case 'definition':
        return this.define(entry, source);
      case 'assignment':
        return this.assign(entry);
      default:
        return this.evaluateExpression(entry, NO_PARAMS);
    }
  }

  // Defines (or redefines) a function. Results already holding the old one keep it.
  private define(definition: FunctionDefinition, source: string): UserFunction {
    const fn = userFunction(definition, source);
    this.variables.delete(fn.name);
    this.functions.set(fn.name, fn);
    return fn;
  }

  // Sets a variable, which must get a value. If evaluating it fails, the variable keeps its old
  // value.
  private assign({ name, value }: Assignment): Defined {
    checkName(name);
    const assigned = this.defined(value, NO_PARAMS);
    this.functions.delete(name);
    this.variables.set(name, assigned);
    return assigned;
  }

  private evaluateExpression(expression: Expression, scope: Scope): Value {
    switch (expression.kind) {
      case 'number':
      case 'string':
        return expression.value;
      case 'reference':
        return this.lookUp(expression.name, scope);
      case 'unary': {
        const operand = this.number(expression.operand, scope);
        return expression.operator === '-' ? -operand : operand;
      }
      case 'binary':
        if (expression.operator === '+') return this.add(expression.left, expression.right, scope);
        return applyBinary(expression.operator, this.number(expression.left, scope), this.number(expression.right, scope));
      case 'call':
        return this.call(expression, scope);
    }
  }

  // `+` adds two numbers or joins two strings. Mixing them, or a function, is an error.
  private add(left: Expression, right: Expression, scope: Scope): number | string {
    const a = this.defined(left, scope);
    const b = this.defined(right, scope);
    if (typeof a === 'number' && typeof b === 'number') return a + b;
    if (typeof a === 'string' && typeof b === 'string') return a + b;
    throw new TypeError(`+ needs two numbers or two strings, got a ${typeName(a)} and a ${typeName(b)}`);
  }

  // Evaluates an operand, which must have a value.
  private defined(expression: Expression, scope: Scope): Defined {
    const value = this.evaluateExpression(expression, scope);
    if (value === undefined) throw new TypeError(`${describe(expression)} has no value`);
    return value;
  }

  // Evaluates an operand, which must be a number.
  private number(expression: Expression, scope: Scope): number {
    const value = this.defined(expression, scope);
    if (typeof value !== 'number') {
      throw new TypeError(`${describe(expression)} is a ${typeName(value)}, not a number`);
    }
    return value;
  }

  // Evaluates an operand, which must be a string.
  private string(expression: Expression, scope: Scope): string {
    const value = this.defined(expression, scope);
    if (typeof value !== 'string') {
      throw new TypeError(`${describe(expression)} is a ${typeName(value)}, not a string`);
    }
    return value;
  }

  // A parameter, an entry result, a variable or a sheet function, or a built-in, in that order.
  // Functions see only their own parameters (no closures), and look the rest up when called.
  private lookUp(name: string, scope: Scope): Value {
    if (scope.has(name)) return scope.get(name);
    const match = RESULT_NAME.exec(name);
    const result = match ? this.results.get(Number(match[1])) : undefined;
    if (result) {
      if (!result.ok) throw new Error(`${name} failed: ${result.error}`);
      return result.value;
    }
    const value = this.variables.get(name) ?? this.functions.get(name) ?? findSheetGlobal(name);
    if (value !== undefined) return value;
    throw new ReferenceError(`${name} is not defined`);
  }

  // A call to whatever function the name holds: `sum(1, 2)`, `f(2)`, `l3("Budget")`.
  private call(expression: Extract<Expression, { kind: 'call' }>, scope: Scope): Value {
    const { name, args } = expression;
    const fn = this.lookUp(name, scope);
    if (typeof fn !== 'object') throw new TypeError(`${name} is not a function`);
    const variadic = fn.params.some((param) => param.startsWith('...'));
    if (!variadic && args.length !== fn.params.length) {
      const expected = fn.params.length;
      throw new TypeError(`${name}() takes ${expected} argument${expected === 1 ? '' : 's'}, got ${args.length}`);
    }
    if (fn instanceof UserFunction) {
      const values = args.map((arg) => this.defined(arg, scope));
      return this.evaluateExpression(fn.body, new Map(fn.params.map((param, i) => [param, values[i]])));
    }
    if (fn.takes === 'string') return fn.call(args.map((arg) => this.string(arg, scope)));
    return fn.call(args.map((arg) => this.number(arg, scope)));
  }
}

function parse(code: string): Entry {
  return new Parser(new Lexer(code).tokens()).parse();
}

// The function a definition entry defines. `source` is the entry, trimmed: it must be one line,
// so that it shows as one.
function userFunction(definition: FunctionDefinition, source: string): UserFunction {
  const { name, params, body } = definition;
  if (/[\r\n]/.test(source)) throw new SyntaxError('A function definition must be on one line');
  checkName(name);
  // Parameters can shadow built-ins, but not results.
  const reserved = params.find((n) => RESULT_NAME.test(n));
  if (reserved) throw new SyntaxError(`${reserved} is reserved for entry results`);
  return new UserFunction(name, params, body, source);
}

// Throws if `name` can't be given to a function or variable: it's a result's, or a built-in's.
function checkName(name: string): void {
  if (RESULT_NAME.test(name)) throw new SyntaxError(`${name} is reserved for entry results`);
  if (findSheetGlobal(name)) throw new SyntaxError(`${name} is a built-in and can't be redefined`);
}

// A user function from its source, for restoring a session.
function parseFunction(source: string): UserFunction {
  const entry = parse(source);
  if (entry.kind !== 'definition') throw new SyntaxError(`Not a function definition: ${source}`);
  return userFunction(entry, source);
}

function applyBinary(operator: BinaryOperator, left: number, right: number): number {
  switch (operator) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
      return left / right;
    case '%':
      return left % right;
    case '^':
      return left ** right;
  }
}

// A saved result's value: what `format` showed, or null for no value. A function that can't be
// restored (e.g. its built-in no longer exists) becomes a failed result.
function restoreValue(text: string | null): Result {
  if (text === null) return { ok: true, value: undefined };
  const match = FUNCTION_TEXT.exec(text);
  if (!match) return { ok: true, value: parseFormatted(text) };
  try {
    return { ok: true, value: functionFromText(match[1]) };
  } catch (error) {
    return { ok: false, error: formatError(error) };
  }
}

// What `<function …>` holds: a built-in's name, or a user function's source.
function functionFromText(text: string): SheetFunction {
  if (text.includes('(')) return parseFunction(text);
  const builtin = findSheetGlobal(text);
  if (!builtin) throw new ReferenceError(`${text} is not defined`);
  return builtin;
}

// A value's type as error messages name it.
function typeName(value: number | string | SheetFunction): string {
  return typeof value === 'object' ? 'function' : typeof value;
}

// How an operand is named in error messages.
function describe(expression: Expression): string {
  if (expression.kind === 'call') return `${expression.name}()`;
  if (expression.kind === 'reference') return expression.name;
  if (expression.kind === 'string' || expression.kind === 'number') return format(expression.value);
  return 'operand';
}
