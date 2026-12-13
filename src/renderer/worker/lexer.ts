// Splits an entry's source into tokens for the Parser. Columns are 1-based, for error messages.

export type TokenKind = 'number' | 'identifier' | 'punctuation' | 'eof';

export interface Token {
  kind: TokenKind;
  text: string;
  column: number;
}

const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const IDENTIFIER = /[A-Za-z_]\w*/y;
const PUNCTUATION = '+-*/%^(),';

export class Lexer {
  private readonly source: string;
  private position = 0;

  constructor(source: string) {
    this.source = source;
  }

  // All tokens, ending with an `eof` token. Whitespace (newlines included) only separates tokens.
  tokens(): Token[] {
    const tokens: Token[] = [];
    for (;;) {
      this.skipWhitespace();
      const column = this.position + 1;
      if (this.position >= this.source.length) {
        tokens.push({ kind: 'eof', text: '', column });
        return tokens;
      }
      const char = this.source[this.position];
      const number = this.match(NUMBER);
      const identifier = number === undefined ? this.match(IDENTIFIER) : undefined;
      if (number !== undefined) tokens.push({ kind: 'number', text: number, column });
      else if (identifier !== undefined) tokens.push({ kind: 'identifier', text: identifier, column });
      else if (PUNCTUATION.includes(char)) {
        tokens.push({ kind: 'punctuation', text: char, column });
        this.position++;
      } else {
        throw new SyntaxError(`Unexpected character '${char}' at column ${column}`);
      }
    }
  }

  private skipWhitespace(): void {
    while (this.position < this.source.length && /\s/.test(this.source[this.position])) this.position++;
  }

  // The text `pattern` (a sticky regex) matches at the current position, consumed.
  private match(pattern: RegExp): string | undefined {
    pattern.lastIndex = this.position;
    const match = pattern.exec(this.source);
    if (!match) return undefined;
    this.position += match[0].length;
    return match[0];
  }
}
