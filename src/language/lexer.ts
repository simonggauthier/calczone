// Splits an entry's source into tokens for the Parser. Columns are 1-based, for error messages.

export type Token =
  | { kind: 'number' | 'identifier' | 'punctuation' | 'eof'; text: string; column: number }
  // `text` is the literal as written, quotes and escapes included; `value` is what it stands for.
  | { kind: 'string'; text: string; value: string; column: number };

// Also used by the renderer's syntax highlighting (highlight.ts).
export const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
export const IDENTIFIER = /[A-Za-z_]\w*/y;
export const PUNCTUATION = '+-*/%(),=:?';
// Punctuation of more than one character, read before the single ones: a definition's return
// type (`-> number`) and a variadic parameter's type (`function(...number) -> number`).
export const LONG_PUNCTUATION = ['->', '...'];

// String escapes: JSON's, which is how results show strings, so a shown string can be typed
// back in. Plus `\uXXXX`.
const ESCAPES: Record<string, string> = { '"': '"', '\\': '\\', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
const HEX4 = /[0-9A-Fa-f]{4}/y;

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
      const long = LONG_PUNCTUATION.find((text) => this.source.startsWith(text, this.position));
      if (number !== undefined) tokens.push({ kind: 'number', text: number, column });
      else if (identifier !== undefined) tokens.push({ kind: 'identifier', text: identifier, column });
      else if (char === '"') tokens.push(this.string(column));
      else if (long !== undefined) {
        tokens.push({ kind: 'punctuation', text: long, column });
        this.position += long.length;
      } else if (PUNCTUATION.includes(char)) {
        tokens.push({ kind: 'punctuation', text: char, column });
        this.position++;
      } else if (char === '^') {
        // An operator until language version 5.
        throw new SyntaxError(`Unexpected character '^' at column ${column}: use pow(x, y) for powers`);
      } else {
        throw new SyntaxError(`Unexpected character '${char}' at column ${column}`);
      }
    }
  }

  // A string literal, from its opening quote. It may span lines.
  private string(column: number): Token {
    const start = this.position++;
    let value = '';
    for (;;) {
      if (this.position >= this.source.length) throw new SyntaxError(`Unterminated string at column ${column}`);
      const char = this.source[this.position++];
      if (char === '"') return { kind: 'string', text: this.source.slice(start, this.position), value, column };
      value += char === '\\' ? this.escape(column) : char;
    }
  }

  // After a backslash: the character the escape stands for.
  private escape(stringColumn: number): string {
    const column = this.position; // the backslash's
    if (this.position >= this.source.length) throw new SyntaxError(`Unterminated string at column ${stringColumn}`);
    const char = this.source[this.position++];
    if (Object.hasOwn(ESCAPES, char)) return ESCAPES[char];
    const hex = char === 'u' ? this.match(HEX4) : undefined;
    if (hex !== undefined) return String.fromCharCode(parseInt(hex, 16));
    throw new SyntaxError(`Invalid escape '\\${char}' at column ${column}`);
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
