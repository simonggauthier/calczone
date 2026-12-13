import type { Assignment, BinaryOperator, Entry, Expression, FunctionDefinition, Param } from './ast';
import type { Token } from './lexer';
import type { ParamType, Type, ValueType } from './types';

// Types named by a single word; `function(...) -> ...` is the other kind.
const SIMPLE_TYPES = ['number', 'string', 'list', 'any', 'void'] as const;

// Binding power of each binary operator; `^` is right-associative. Unary `+`/`-` sit between
// `* / %` and `^`, so `-2^2` is -(2^2).
const BINARY: Record<BinaryOperator, { precedence: number; rightAssociative?: boolean }> = {
  '+': { precedence: 10 },
  '-': { precedence: 10 },
  '*': { precedence: 20 },
  '/': { precedence: 20 },
  '%': { precedence: 20 },
  '^': { precedence: 40, rightAssociative: true },
};
const UNARY_PRECEDENCE = 30;

function isBinaryOperator(token: Token): token is Token & { text: BinaryOperator } {
  return token.kind === 'punctuation' && Object.hasOwn(BINARY, token.text);
}

// Pratt parser: turns an entry's tokens into one Expression, or throws a SyntaxError.
export class Parser {
  private readonly tokens: Token[];
  private position = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  // The whole entry: a single expression, a function definition
  // `f(x: number, y: number) -> number = expression`, or an assignment `a = expression`.
  parse(): Entry {
    if (this.atDefinition()) {
      const definition = this.parseDefinition();
      if (this.peek().kind !== 'eof') throw this.unexpected(this.peek());
      return definition;
    }
    const expression = this.parseExpression(0);
    const entry = this.at('=') ? this.parseEquals(expression) : expression;
    if (this.peek().kind !== 'eof') throw this.unexpected(this.peek());
    return entry;
  }

  // Whether the entry starts like a definition: a name, then parenthesized params with a type
  // (`f(x: `) or followed by a return type (`f() ->`).
  private atDefinition(): boolean {
    const [name, open] = this.tokens;
    if (name.kind !== 'identifier' || !this.isPunctuation(open, '(')) return false;
    let depth = 0;
    for (let i = 1; i < this.tokens.length; i++) {
      const token = this.tokens[i];
      if (this.isPunctuation(token, '(')) depth++;
      else if (depth === 1 && this.isPunctuation(token, ':')) return true;
      else if (this.isPunctuation(token, ')') && --depth === 0) return this.isPunctuation(this.tokens[i + 1], '->');
    }
    return false;
  }

  // At the `=` after what was parsed as an expression: a name to assign. A call there is a
  // definition without its types.
  private parseEquals(head: Expression): Assignment {
    if (head.kind === 'reference') return this.parseAssignment(head.name);
    if (head.kind === 'call') {
      throw new SyntaxError(`${head.name}() needs types, as in ${head.name}(x: number) -> number = ...`);
    }
    throw this.unexpected(this.peek());
  }

  // At the `=` after `a`.
  private parseAssignment(name: string): Assignment {
    this.position++;
    return { kind: 'assignment', name, value: this.parseExpression(0) };
  }

  // `f(x: number, y: string) -> number = expression`, from the name.
  private parseDefinition(): FunctionDefinition {
    const name = this.next().text;
    this.expect('(');
    const params: Param[] = [];
    while (!this.at(')')) {
      if (params.length > 0) this.expect(',');
      const token = this.next();
      if (token.kind !== 'identifier') throw this.unexpected(token);
      if (params.some((param) => param.name === token.text)) {
        throw new SyntaxError(`Duplicate parameter '${token.text}' at column ${token.column}`);
      }
      if (!this.at(':')) throw new SyntaxError(`Expected a type for '${token.text}' at column ${token.column}`);
      this.position++;
      params.push({ name: token.text, type: this.parseValueType() });
    }
    this.position++;
    if (!this.at('->')) throw new SyntaxError(`Expected '->' and a return type at column ${this.peek().column}`);
    this.position++;
    const returns = this.parseType();
    this.expect('=');
    return { kind: 'definition', name, params, returns, body: this.parseExpression(0) };
  }

  // A parameter's type: any type but `void`.
  private parseValueType(): ValueType {
    const token = this.peek();
    const type = this.parseType();
    if (type === 'void') throw new SyntaxError(`void is only a return type, at column ${token.column}`);
    return type;
  }

  // `number`, `string`, `list`, `any`, `void`, or `function(number, ...string) -> number`.
  private parseType(): Type {
    const token = this.next();
    if (token.kind !== 'identifier') throw this.unexpected(token);
    if ((SIMPLE_TYPES as readonly string[]).includes(token.text)) return token.text as (typeof SIMPLE_TYPES)[number];
    if (token.text !== 'function') throw new SyntaxError(`Unknown type '${token.text}' at column ${token.column}`);
    this.expect('(');
    const params: ParamType[] = [];
    while (!this.at(')')) {
      if (params.length > 0) this.expect(',');
      if (params.at(-1)?.rest) throw new SyntaxError(`Only the last parameter can take any number, at column ${this.peek().column}`);
      const rest = this.at('...');
      if (rest) this.position++;
      const type = this.parseValueType();
      const optional = !rest && this.at('?');
      if (optional) this.position++;
      params.push({ type, ...(rest && { rest }), ...(optional && { optional }) });
    }
    this.position++;
    this.expect('->');
    return { params, returns: this.parseType() };
  }

  private parseExpression(minPrecedence: number): Expression {
    let left = this.parsePrefix();
    for (;;) {
      const token = this.peek();
      if (!isBinaryOperator(token)) return left;
      const { precedence, rightAssociative } = BINARY[token.text];
      if (precedence < minPrecedence) return left;
      this.position++;
      const right = this.parseExpression(rightAssociative ? precedence : precedence + 1);
      left = { kind: 'binary', operator: token.text, left, right };
    }
  }

  private parsePrefix(): Expression {
    const token = this.next();
    if (token.kind === 'number') return { kind: 'number', value: Number(token.text) };
    if (token.kind === 'string') return { kind: 'string', value: token.value };
    if (token.kind === 'identifier') {
      if (!this.at('(')) return { kind: 'reference', name: token.text, column: token.column };
      this.position++;
      return { kind: 'call', name: token.text, args: this.parseArguments(), column: token.column };
    }
    if (token.text === '+' || token.text === '-') {
      return { kind: 'unary', operator: token.text, operand: this.parseExpression(UNARY_PRECEDENCE) };
    }
    if (token.text === '(') {
      const expression = this.parseExpression(0);
      this.expect(')');
      return expression;
    }
    throw this.unexpected(token);
  }

  // After the opening parenthesis: `a, b, c)`, or just `)`.
  private parseArguments(): Expression[] {
    const args: Expression[] = [];
    if (this.at(')')) {
      this.position++;
      return args;
    }
    for (;;) {
      args.push(this.parseExpression(0));
      if (this.at(')')) {
        this.position++;
        return args;
      }
      this.expect(',');
    }
  }

  private peek(): Token {
    return this.tokens[this.position];
  }

  private next(): Token {
    const token = this.peek();
    if (token.kind !== 'eof') this.position++;
    return token;
  }

  private at(punctuation: string): boolean {
    return this.isPunctuation(this.peek(), punctuation);
  }

  private isPunctuation(token: Token | undefined, punctuation: string): boolean {
    return token?.kind === 'punctuation' && token.text === punctuation;
  }

  private expect(punctuation: string): void {
    if (!this.at(punctuation)) throw this.unexpected(this.peek());
    this.position++;
  }

  private unexpected(token: Token): SyntaxError {
    if (token.kind === 'eof') return new SyntaxError('Unexpected end of input');
    if (token.kind === 'string') return new SyntaxError(`Unexpected string at column ${token.column}`);
    return new SyntaxError(`Unexpected '${token.text}' at column ${token.column}`);
  }
}
