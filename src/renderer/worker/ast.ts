// Syntax tree of an entry, built by the Parser and evaluated by the Interpreter. Types only.

export type UnaryOperator = '+' | '-';
export type BinaryOperator = '+' | '-' | '*' | '/' | '%' | '^';

export type Expression =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  // A name on its own: an entry result such as `l3`, or a built-in as a function value.
  | { kind: 'reference'; name: string; column: number }
  | { kind: 'unary'; operator: UnaryOperator; operand: Expression }
  | { kind: 'binary'; operator: BinaryOperator; left: Expression; right: Expression }
  // A function call such as `sum(1, 2)`, or `l3(1, 2)` if `l3` holds a function.
  | { kind: 'call'; name: string; args: Expression[]; column: number };
