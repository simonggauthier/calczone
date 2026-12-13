import type { Expression } from './ast';

// A function defined in the sheet, such as `f(x) = x^2 + 1`. Like a built-in, it's a value that
// can be stored in `l<n>` and called. It's fully described by its source (no closures), which
// is how it's shown and saved.
export class UserFunction {
  readonly name: string;
  readonly params: string[];
  readonly body: Expression;
  readonly source: string; // the definition, as typed: `f(x) = x^2 + 1`

  constructor(name: string, params: string[], body: Expression, source: string) {
    this.name = name;
    this.params = params;
    this.body = body;
    this.source = source;
  }
}
