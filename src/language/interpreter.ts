import { LANGUAGE_VERSION } from './version';
import type { InterpreterState, SavedValue, SheetGlobalInfo } from './state';
import type { Assignment, BinaryOperator, Entry, Expression, FunctionDefinition } from './ast';
import { TypeChecker } from './checker';
import { describe, formatError, parseFormatted, saveValue } from './format';
import { Lexer } from './lexer';
import { migrate } from './migrations';
import { Parser } from './parser';
import {
  findSheetGlobal,
  NO_HOST,
  sheetGlobalInfo,
  type CallContext,
  type SheetGlobal,
  type SheetHost,
} from './sheet-globals';
import {
  checkArity,
  expect,
  matches,
  paramAt,
  signatureOf,
  takesList,
  typeOf,
  typeText,
  withArticle,
  type Type,
} from './types';
import { UserFunction } from './user-function';
import { isFunction, isList, list, typeName, type Defined, type SheetFunction, type Value } from './value';

// How a function value is shown and saved: `<built-in function title>`, or
// `<user function sq(x: number) -> number = x^2>`.
const FUNCTION_TEXT = /^<(built-in|user) function (.*)>$/s;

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
// strict: operands are checked (`number`, `string`, `add`), never converted. A user function's
// body is checked against its declared types when it's defined, and again when it's called,
// since the names it uses may have changed type since.
export class Interpreter {
  private readonly results = new Map<number, Result>();
  private readonly functions = new Map<string, UserFunction>();
  private readonly variables = new Map<string, Defined>();
  // Counts entries. Names change type only between entries, so a function's body checked during
  // this one (the generation it's mapped to) needs no checking again until the next.
  private generation = 0;
  private readonly checked = new WeakMap<UserFunction, number>();

  // What title(), clear() and exit() ask of the app.
  private readonly host: SheetHost;

  // By default, title(), clear() and exit() do nothing but return.
  constructor(host: SheetHost = NO_HOST) {
    this.host = host;
  }

  // Evaluates an entry and stores its value, or what it threw, as `l<label>`. A definition's
  // value is the function it defines, an assignment's the value it assigns.
  evaluate(code: string, label: number): Value {
    this.generation++;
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
    const defined = [...this.functions.values()].map((fn) => ({ name: fn.name, params: paramsText(fn) }));
    const variables = [...this.variables].map(([name, value]) =>
      isFunction(value) ? { name, params: paramsText(value) } : { name },
    );
    return [...sheetGlobalInfo(), ...defined, ...variables];
  }

  // The results, functions and variables as plain data, for saving the session.
  snapshot(): InterpreterState {
    return {
      language: LANGUAGE_VERSION,
      results: [...this.results].map(([label, result]) =>
        result.ok
          ? { label, ok: true, value: result.value === undefined ? null : saveValue(result.value) }
          : { label, ok: false, error: result.error },
      ),
      functions: [...this.functions.values()].map((fn) => fn.source),
      variables: [...this.variables].map(([name, value]) => ({ name, value: saveValue(value) })),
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

  // Defines (or redefines) a function, once its body checks against its declared types. Results
  // already holding the old one keep it.
  private define(definition: FunctionDefinition, source: string): UserFunction {
    const fn = userFunction(definition, source);
    // The body may call the function itself, which isn't defined yet.
    this.typeCheck(fn, (name) => (name === fn.name ? fn.signature : this.globalType(name)));
    this.variables.delete(fn.name);
    this.functions.set(fn.name, fn);
    return fn;
  }

  // Throws unless `fn`'s body gives its return type, with each name it uses having the type
  // `lookUp` gives.
  private typeCheck(fn: UserFunction, lookUp: (name: string) => Type): void {
    new TypeChecker(new Map(fn.params.map(({ name, type }) => [name, type])), lookUp).checkFunction(fn);
    this.checked.set(fn, this.generation);
  }

  // Checks `fn`'s body again, against the names' current types, before calling it: they may
  // have changed since it was defined. Once per entry.
  private recheck(fn: UserFunction): void {
    if (this.checked.get(fn) === this.generation) return;
    try {
      this.typeCheck(fn, (name) => this.globalType(name));
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      const ErrorType = error.constructor as ErrorConstructor;
      throw new ErrorType(`${fn.name}() is no longer valid: ${error.message}`);
    }
  }

  // The type of what a name outside any function holds.
  private globalType(name: string): Type {
    return typeOf(this.lookUpGlobal(name));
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

  // `+` adds two numbers, or joins two strings or two lists. Mixing them, or a function, is an
  // error.
  private add(left: Expression, right: Expression, scope: Scope): Defined {
    const a = this.defined(left, scope);
    const b = this.defined(right, scope);
    if (typeof a === 'number' && typeof b === 'number') return a + b;
    if (typeof a === 'string' && typeof b === 'string') return a + b;
    if (isList(a) && isList(b)) return list([...a, ...b]);
    throw new TypeError(`+ needs two numbers, two strings or two lists, got a ${typeName(a)} and a ${typeName(b)}`);
  }

  // Evaluates an operand, which must have a value.
  private defined(expression: Expression, scope: Scope): Defined {
    const value = this.evaluateExpression(expression, scope);
    if (value === undefined) throw new TypeError(`${describe(expression)} has no value`);
    return value;
  }

  // Evaluates an operand, which must be a number.
  private number(expression: Expression, scope: Scope): number {
    return expect('number', this.defined(expression, scope), describe(expression)) as number;
  }

  // A parameter, an entry result, a variable or a sheet function, or a built-in, in that order.
  // Functions see only their own parameters (no closures), and look the rest up when called.
  private lookUp(name: string, scope: Scope): Value {
    return scope.has(name) ? scope.get(name) : this.lookUpGlobal(name);
  }

  // An entry result, a variable or a sheet function, or a built-in, in that order.
  private lookUpGlobal(name: string): Value {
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

  // A call to whatever function the name holds: `sum(1, 2)`, `f(2)`, `l3("Budget")`. The
  // argument count is checked before the arguments are evaluated.
  private call(expression: Extract<Expression, { kind: 'call' }>, scope: Scope): Value {
    const { name, args } = expression;
    const fn = this.lookUp(name, scope);
    if (!isFunction(fn)) throw new TypeError(`${name} is not a function`);
    checkArity(signatureOf(fn), name, args.length);
    const values = args.map((arg) => this.defined(arg, scope));
    return this.apply(fn, values, args.map(describe));
  }

  // Runs a function on the right number of arguments, which `descriptions` name in errors.
  // The arguments are type-checked first, and what a user function returns after.
  private apply(fn: SheetFunction, args: Defined[], descriptions: string[]): Value {
    const signature = signatureOf(fn);
    if (fn instanceof UserFunction) {
      this.recheck(fn);
      args.forEach((arg, i) => expect(paramAt(signature, i)!, arg, descriptions[i]));
      const value = this.evaluateExpression(fn.body, new Map(fn.params.map(({ name }, i) => [name, args[i]])));
      const returns = signature.returns;
      if (returns === 'void' ? value !== undefined : value === undefined || !matches(value, returns)) {
        throw new TypeError(`${fn.name}() must return ${withArticle(returns)}, not ${withArticle(typeOf(value))}`);
      }
      return value;
    }
    const context: CallContext = {
      descriptions,
      call: (callee, name, calleeArgs, calleeDescriptions) => {
        checkArity(signatureOf(callee), name, calleeArgs.length);
        return this.apply(callee, calleeArgs, calleeDescriptions);
      },
      host: this.host,
    };
    // The Interpreter checked the types `takes` declares: `call` can take them as they are.
    const call = fn.call as (args: Defined[], context: CallContext) => Value;
    // sum and avg also take one list of numbers: `sum(range(5))`.
    const [first] = args;
    if (args.length === 1 && isList(first) && takesList(signature)) {
      return call(first.map((item, i) => expect('number', item, `item ${i + 1} of ${descriptions[0]}`)), context);
    }
    return call(args.map((arg, i) => expect(paramAt(signature, i)!, arg, descriptions[i])), context);
  }
}

function parse(code: string): Entry {
  return new Parser(new Lexer(code).tokens()).parse();
}

// The function a definition entry defines. `source` is the entry, trimmed: it must be one line,
// so that it shows as one.
function userFunction(definition: FunctionDefinition, source: string): UserFunction {
  const { name, params, returns, body } = definition;
  if (/[\r\n]/.test(source)) throw new SyntaxError('A function definition must be on one line');
  checkName(name);
  // Parameters can shadow built-ins, but not results.
  const reserved = params.find((param) => RESULT_NAME.test(param.name));
  if (reserved) throw new SyntaxError(`${reserved.name} is reserved for entry results`);
  return new UserFunction(name, params, returns, body, source);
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

// A saved result's value: what `format` showed, a list of them, or null for no value. A function
// that can't be restored (e.g. its built-in no longer exists) becomes a failed result, and so does
// a list holding one.
function restoreValue(saved: SavedValue | null): Result {
  if (saved === null) return { ok: true, value: undefined };
  if (typeof saved === 'object') {
    const items: Defined[] = [];
    for (const item of saved.list) {
      const restored = restoreValue(item);
      if (!restored.ok) return restored;
      if (restored.value !== undefined) items.push(restored.value);
    }
    return { ok: true, value: list(items) };
  }
  const text = saved;
  const match = FUNCTION_TEXT.exec(text);
  if (!match) return { ok: true, value: parseFormatted(text) };
  try {
    return { ok: true, value: match[1] === 'user' ? parseFunction(match[2]) : findBuiltin(match[2]) };
  } catch (error) {
    return { ok: false, error: formatError(error) };
  }
}

// The built-in named in a saved `<built-in function …>`.
function findBuiltin(name: string): SheetGlobal {
  const builtin = findSheetGlobal(name);
  if (!builtin) throw new ReferenceError(`${name} is not defined`);
  return builtin;
}

// How autocomplete shows a function's params: a user function's with their types, `x: number`.
function paramsText(fn: SheetFunction): string {
  if (fn instanceof UserFunction) return fn.params.map(({ name, type }) => name + ': ' + typeText(type)).join(', ');
  return fn.params.join(', ');
}
