// Static types: what user functions declare (`f(x: number) -> number = x^2`), what built-ins
// return, and what a function body is checked against when it's defined. `any` is any value but
// none: a value typed `any` passes the definition's check and is checked when the code runs.

import { builtinSignature } from './sheet-globals';
import { UserFunction } from './user-function';
import { isFunction, typeName, type Defined, type SheetFunction, type Value } from './value';

// The type of a value: what a parameter or a variable can hold.
export type ValueType = 'number' | 'string' | 'list' | 'any' | FunctionType;

// What a function returns. `void` is no value (`clear()`), never a parameter's type.
export type Type = ValueType | 'void';

// A function's signature: `function(number, string?) -> number`, `function(...number) -> number`.
export interface FunctionType {
  readonly params: readonly ParamType[];
  readonly returns: Type;
}

export interface ParamType {
  readonly type: ValueType;
  readonly optional?: boolean; // `number?`: may be left out
  readonly rest?: boolean; // `...number`: any number of them, last only
}

// As annotations write it.
export function typeText(type: Type): string {
  if (typeof type === 'string') return type;
  const params = type.params.map((p) => `${p.rest ? '...' : ''}${typeText(p.type)}${p.optional ? '?' : ''}`);
  return `function(${params.join(', ')}) -> ${typeText(type.returns)}`;
}

// `a number`, `a function(number) -> number`, but `any` and `void` alone.
export function withArticle(type: Type): string {
  return type === 'any' || type === 'void' ? type : `a ${typeText(type)}`;
}

// How a mismatched type is named in an error: by its kind (`function`, as for values), unless
// two functions' signatures differ.
export function mismatchText(actual: Type, expected: Type): string {
  if (typeof actual === 'string') return actual;
  return typeof expected === 'string' ? 'function' : typeText(actual);
}

// How many arguments a function takes.
export function arity(fn: FunctionType): { min: number; max: number } {
  const rest = fn.params.some((p) => p.rest);
  return { min: fn.params.filter((p) => !p.optional && !p.rest).length, max: rest ? Infinity : fn.params.length };
}

// The type of the `i`th argument, or undefined past the last param.
export function paramAt(fn: FunctionType, i: number): ValueType | undefined {
  const last = fn.params.at(-1);
  if (i >= fn.params.length && last?.rest) return last.type;
  return fn.params[i]?.type;
}

// `function(...number)`, as sum and avg are: called with one list instead, it takes its items.
export function takesList(fn: FunctionType): boolean {
  const [param] = fn.params;
  return fn.params.length === 1 && param.rest === true && param.type === 'number';
}

// Throws unless a function of this signature can be called with `count` arguments.
export function checkArity(fn: FunctionType, name: string, count: number): void {
  const { min, max } = arity(fn);
  if (count >= min && count <= max) return;
  const expected = max === Infinity ? `at least ${min}` : min === max ? String(max) : `${min} to ${max}`;
  throw new TypeError(`${name}() takes ${expected} argument${max === 1 ? '' : 's'}, got ${count}`);
}

// Whether a value of type `from` can go where `to` is expected. `any` goes anywhere a value can,
// and anything with a value goes in `any`; the code checks it when it runs.
export function assignable(from: Type, to: Type): boolean {
  if (from === 'void' || to === 'void') return from === to;
  if (from === 'any' || to === 'any') return true;
  if (typeof from === 'string' || typeof to === 'string') return from === to;
  return callableAs(from, to);
}

// Whether a function `actual` can be called wherever one of signature `expected` is: with every
// argument count `expected` allows, each argument's type, and giving what `expected` returns.
function callableAs(actual: FunctionType, expected: FunctionType): boolean {
  const a = arity(actual);
  const e = arity(expected);
  if (a.min > e.min || a.max < e.max) return false;
  const positions = Math.min(Math.max(actual.params.length, expected.params.length), e.max);
  for (let i = 0; i < positions; i++) {
    if (!assignable(paramAt(expected, i)!, paramAt(actual, i)!)) return false;
  }
  return assignable(actual.returns, expected.returns);
}

export function signatureOf(fn: SheetFunction): FunctionType {
  return fn instanceof UserFunction ? fn.signature : builtinSignature(fn);
}

// A value's type: a function's is its signature. No value is `void`.
export function typeOf(value: Value): Type {
  if (value === undefined) return 'void';
  return isFunction(value) ? signatureOf(value) : (typeName(value) as ValueType);
}

// Whether a value has the type: a function must be callable as the signature says.
export function matches(value: Defined, type: ValueType): boolean {
  if (type === 'any') return true;
  if (typeof type === 'string') return typeName(value) === type;
  return isFunction(value) && assignable(signatureOf(value), type);
}

// `value`, if it has the type. `description` names it in the error.
export function expect(type: ValueType, value: Defined, description: string): Defined {
  if (matches(value, type)) return value;
  throw new TypeError(`${description} is a ${mismatchText(typeOf(value), type)}, not ${withArticle(type)}`);
}
