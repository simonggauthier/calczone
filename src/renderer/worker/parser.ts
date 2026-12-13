import type { BinaryOperator, Expression } from './ast';
import type { Token } from './lexer';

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

  // The whole entry must be a single expression.
  parse(): Expression {
    const expression = this.parseExpression(0);
    if (this.peek().kind !== 'eof') throw this.unexpected(this.peek());
    return expression;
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
    const token = this.peek();
    return token.kind === 'punctuation' && token.text === punctuation;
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
