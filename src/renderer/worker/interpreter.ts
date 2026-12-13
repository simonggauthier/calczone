import type { InterpreterState } from '../messages';
import type { BinaryOperator, Expression } from './ast';
import { format, formatError, parseFormatted } from './format';
import { Lexer } from './lexer';
import { Parser } from './parser';
import { findSheetGlobal, type SheetGlobal } from './sheet-globals';

// A sheet value. A built-in named without parentheses (`title`) is a function value, its
// `SheetGlobal`. `undefined` is what a built-in with nothing to return gives (e.g. `clear()`).
export type Value = number | string | SheetGlobal | undefined;

// How a function value is shown and saved: `<function title>`.
const FUNCTION_TEXT = /^<function (\w+)>$/;

// An entry's outcome, kept as `l<label>`. The error is kept formatted, as it's shown.
type Result = { ok: true; value: Value } | { ok: false; error: string };

// Entry results: `l1`, `l2`, ... (no leading zero).
const RESULT_NAME = /^l([1-9]\d*)$/;

// Evaluates a sheet's entries and keeps their results, so later entries can refer to them.
// Types are strict: operands are checked (`number`, `string`, `add`), never converted.
export class Interpreter {
  private readonly results = new Map<number, Result>();

  // Evaluates an entry and stores its value, or what it threw, as `l<label>`.
  evaluate(code: string, label: number): Value {
    try {
      const value = this.evaluateExpression(new Parser(new Lexer(code).tokens()).parse());
      this.results.set(label, { ok: true, value });
      return value;
    } catch (error) {
      this.results.set(label, { ok: false, error: formatError(error) });
      throw error;
    }
  }

  clearResults(): void {
    this.results.clear();
  }

  // The results as plain data, for saving the session.
  snapshot(): InterpreterState {
    return {
      results: [...this.results].map(([label, result]) =>
        result.ok
          ? { label, ok: true, value: result.value === undefined ? null : format(result.value) }
          : { label, ok: false, error: result.error },
      ),
    };
  }

  // Replaces the results with saved ones.
  restore(state: InterpreterState): void {
    this.results.clear();
    for (const saved of state.results) {
      this.results.set(saved.label, saved.ok ? restoreValue(saved.value) : { ok: false, error: saved.error });
    }
  }

  private evaluateExpression(expression: Expression): Value {
    switch (expression.kind) {
      case 'number':
      case 'string':
        return expression.value;
      case 'reference':
        return this.lookUp(expression.name);
      case 'unary': {
        const operand = this.number(expression.operand);
        return expression.operator === '-' ? -operand : operand;
      }
      case 'binary':
        if (expression.operator === '+') return this.add(expression.left, expression.right);
        return applyBinary(expression.operator, this.number(expression.left), this.number(expression.right));
      case 'call':
        return this.call(expression);
    }
  }

  // `+` adds two numbers or joins two strings. Mixing them, or a function, is an error.
  private add(left: Expression, right: Expression): number | string {
    const a = this.defined(left);
    const b = this.defined(right);
    if (typeof a === 'number' && typeof b === 'number') return a + b;
    if (typeof a === 'string' && typeof b === 'string') return a + b;
    throw new TypeError(`+ needs two numbers or two strings, got a ${typeName(a)} and a ${typeName(b)}`);
  }

  // Evaluates an operand, which must have a value.
  private defined(expression: Expression): number | string | SheetGlobal {
    const value = this.evaluateExpression(expression);
    if (value === undefined) throw new TypeError(`${describe(expression)} has no value`);
    return value;
  }

  // Evaluates an operand, which must be a number.
  private number(expression: Expression): number {
    const value = this.defined(expression);
    if (typeof value !== 'number') {
      throw new TypeError(`${describe(expression)} is a ${typeName(value)}, not a number`);
    }
    return value;
  }

  // Evaluates an operand, which must be a string.
  private string(expression: Expression): string {
    const value = this.defined(expression);
    if (typeof value !== 'string') {
      throw new TypeError(`${describe(expression)} is a ${typeName(value)}, not a string`);
    }
    return value;
  }

  // An entry result, or a built-in as a function value.
  private lookUp(name: string): Value {
    const match = RESULT_NAME.exec(name);
    const result = match ? this.results.get(Number(match[1])) : undefined;
    if (result) {
      if (!result.ok) throw new Error(`${name} failed: ${result.error}`);
      return result.value;
    }
    const builtin = findSheetGlobal(name);
    if (builtin) return builtin;
    throw new ReferenceError(`${name} is not defined`);
  }

  // A call to a built-in by name, or through an `l<n>` holding one: `l3("Budget")`.
  private call(expression: Extract<Expression, { kind: 'call' }>): Value {
    const { name, args } = expression;
    const builtin = findSheetGlobal(name) ?? this.lookUp(name);
    if (typeof builtin !== 'object') throw new TypeError(`${name} is not a function`);
    const variadic = builtin.params.some((param) => param.startsWith('...'));
    if (!variadic && args.length !== builtin.params.length) {
      const expected = builtin.params.length;
      throw new TypeError(`${name}() takes ${expected} argument${expected === 1 ? '' : 's'}, got ${args.length}`);
    }
    if (builtin.takes === 'string') return builtin.call(args.map((arg) => this.string(arg)));
    return builtin.call(args.map((arg) => this.number(arg)));
  }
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

// A saved result's value: what `format` showed, or null for no value. A function whose built-in
// no longer exists becomes a failed result.
function restoreValue(text: string | null): Result {
  if (text === null) return { ok: true, value: undefined };
  const match = FUNCTION_TEXT.exec(text);
  if (!match) return { ok: true, value: parseFormatted(text) };
  const builtin = findSheetGlobal(match[1]);
  if (builtin) return { ok: true, value: builtin };
  return { ok: false, error: formatError(new ReferenceError(`${match[1]} is not defined`)) };
}

// A value's type as error messages name it.
function typeName(value: number | string | SheetGlobal): string {
  return typeof value === 'object' ? 'function' : typeof value;
}

// How an operand is named in error messages.
function describe(expression: Expression): string {
  if (expression.kind === 'call') return `${expression.name}()`;
  if (expression.kind === 'reference') return expression.name;
  if (expression.kind === 'string' || expression.kind === 'number') return format(expression.value);
  return 'operand';
}
