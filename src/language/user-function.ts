import type { Expression, Param } from './ast';
import type { FunctionType, Type } from './types';

// A function defined in the sheet, such as `sq(x: number) -> number = x^2`. Like a built-in, it's
// a value that can be stored in `l<n>` and called. It's fully described by its source (no
// closures), which is how it's shown and saved.
export class UserFunction {
  readonly name: string;
  readonly params: readonly Param[];
  readonly body: Expression;
  readonly source: string; // the definition, as typed: `sq(x: number) -> number = x^2`
  readonly signature: FunctionType;

  constructor(name: string, params: readonly Param[], returns: Type, body: Expression, source: string) {
    this.name = name;
    this.params = params;
    this.body = body;
    this.source = source;
    this.signature = { params: params.map(({ type }) => ({ type })), returns };
  }
}
