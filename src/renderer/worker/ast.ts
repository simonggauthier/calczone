// Syntax tree of an entry, built by the Parser and evaluated by the Interpreter. Types only.

export type UnaryOperator = '+' | '-';
export type BinaryOperator = '+' | '-' | '*' | '/' | '%' | '^';

export type Expression =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  // A name on its own: an entry result such as `l3`.
  | { kind: 'reference'; name: string; column: number }
  | { kind: 'unary'; operator: UnaryOperator; operand: Expression }
  | { kind: 'binary'; operator: BinaryOperator; left: Expression; right: Expression }
  // A built-in function call such as `sum(1, 2)`.
  | { kind: 'call'; name: string; args: Expression[]; column: number };
