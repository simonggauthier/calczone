import type { InterpreterState } from '../messages';
import type { BinaryOperator, Expression } from './ast';
import { format, formatError } from './format';
import { Lexer } from './lexer';
import { Parser } from './parser';
import { findSheetGlobal } from './sheet-globals';

// A sheet value. `undefined` is what a built-in with nothing to return gives (e.g. `clear()`).
export type Value = number | undefined;

// An entry's outcome, kept as `l<label>`. The error is kept formatted, as it's shown.
type Result = { ok: true; value: Value } | { ok: false; error: string };

// Entry results: `l1`, `l2`, ... (no leading zero).
const RESULT_NAME = /^l([1-9]\d*)$/;

// Evaluates a sheet's entries and keeps their results, so later entries can refer to them.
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

  // Replaces the results with saved ones. `format` output parses back exactly (incl. -0, NaN).
  restore(state: InterpreterState): void {
    this.results.clear();
    for (const saved of state.results) {
      this.results.set(
        saved.label,
        saved.ok
          ? { ok: true, value: saved.value === null ? undefined : Number(saved.value) }
          : { ok: false, error: saved.error },
      );
    }
  }

  private evaluateExpression(expression: Expression): Value {
    switch (expression.kind) {
      case 'number':
        return expression.value;
      case 'reference':
        return this.lookUp(expression.name);
      case 'unary': {
        const operand = this.number(expression.operand);
        return expression.operator === '-' ? -operand : operand;
      }
      case 'binary':
        return applyBinary(expression.operator, this.number(expression.left), this.number(expression.right));
      case 'call':
        return this.call(expression);
    }
  }

  // Evaluates an operand, which must have a value.
  private number(expression: Expression): number {
    const value = this.evaluateExpression(expression);
    if (value === undefined) throw new TypeError(`${describe(expression)} has no value`);
    return value;
  }

  private lookUp(name: string): Value {
    const match = RESULT_NAME.exec(name);
    const result = match ? this.results.get(Number(match[1])) : undefined;
    if (result) {
      if (!result.ok) throw new Error(`${name} failed: ${result.error}`);
      return result.value;
    }
    if (findSheetGlobal(name)) throw new TypeError(`${name} is a function; call it as ${name}(...)`);
    throw new ReferenceError(`${name} is not defined`);
  }

  private call(expression: Extract<Expression, { kind: 'call' }>): Value {
    const { name, args } = expression;
    const builtin = findSheetGlobal(name);
    if (!builtin) {
      if (RESULT_NAME.test(name)) throw new TypeError(`${name} is not a function`);
      throw new ReferenceError(`${name} is not defined`);
    }
    const variadic = builtin.params.some((param) => param.startsWith('...'));
    if (!variadic && args.length !== builtin.params.length) {
      const expected = builtin.params.length;
      throw new TypeError(`${name}() takes ${expected} argument${expected === 1 ? '' : 's'}, got ${args.length}`);
    }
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

// How an operand is named in error messages.
function describe(expression: Expression): string {
  if (expression.kind === 'call') return `${expression.name}()`;
  if (expression.kind === 'reference') return expression.name;
  return 'operand';
}
