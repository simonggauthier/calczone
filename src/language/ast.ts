// Syntax tree of an entry, built by the Parser and evaluated by the Interpreter. Types only.

import type { Type, ValueType } from './types';

export type UnaryOperator = '+' | '-';
export type BinaryOperator = '+' | '-' | '*' | '/' | '%' | '^';

export type Expression =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  // A name on its own: a parameter, an entry result such as `l3`, a variable, or a function as a
  // value.
  | { kind: 'reference'; name: string; column: number }
  | { kind: 'unary'; operator: UnaryOperator; operand: Expression }
  | { kind: 'binary'; operator: BinaryOperator; left: Expression; right: Expression }
  // A function call such as `sum(1, 2)`, or `l3(1, 2)` if `l3` (or a parameter) holds a function.
  | { kind: 'call'; name: string; args: Expression[]; column: number };

// A parameter of a function definition, with its declared type: `x: number`.
export interface Param {
  readonly name: string;
  readonly type: ValueType;
}

// `f(x: number, y: number) -> number = x * y`: defines a function whose body is one expression.
export interface FunctionDefinition {
  kind: 'definition';
  name: string;
  params: Param[];
  returns: Type;
  body: Expression;
}

// `a = expression`: sets a variable.
export interface Assignment {
  kind: 'assignment';
  name: string;
  value: Expression;
}

// A whole entry.
export type Entry = Expression | FunctionDefinition | Assignment;
