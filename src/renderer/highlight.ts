import { IDENTIFIER, LONG_PUNCTUATION, NUMBER, PUNCTUATION } from '../language/lexer';

// Syntax highlighting for entries and results: splits text into spans the way the Lexer would,
// but never throws, since the text may be half-typed or not an entry at all.

export type HighlightKind = 'number' | 'string' | 'name' | 'call' | 'type' | 'punctuation';

// A piece of the text: a token with its kind, or whitespace (no kind). `error`: a mistake the
// mode flags.
export interface Span {
  text: string;
  kind?: HighlightKind;
  error?: boolean;
}

// What the text is, which decides the mistakes flagged:
// - 'draft': the input being typed. Only what typing more can't fix: an unexpected character, a
//   `)` with no `(`.
// - 'entry': a submitted entry. Also an unterminated string and a `(` never closed.
// - 'value': a result as shown. Nothing (`<built-in function sum>` isn't an entry); NaN and
//   Infinity are numbers.
export type HighlightMode = 'draft' | 'entry' | 'value';

// Longer text is shown plain: a list of 100,000 items would be hundreds of thousands of elements.
export const HIGHLIGHT_LIMIT = 10_000;

const WHITESPACE = /\s+/y;
// A string literal, possibly unterminated (no closing quote: group 1 is undefined). A backslash
// at the end is still part of it: an escape being typed.
const STRING = /"(?:[^"\\]|\\[\s\S]?)*(")?/y;

export function highlight(source: string, mode: HighlightMode): Span[] {
  const spans: Span[] = [];
  for (let position = 0; position < source.length; ) {
    const span = spanAt(source, position, mode);
    spans.push(span);
    position += span.text.length;
  }
  classify(spans.filter((span) => span.kind !== undefined), mode);
  return spans;
}

// The text highlighted, as nodes for an element: a span per token (class `hl-<kind>`, plus
// `hl-error`), text nodes for whitespace and plain punctuation.
export function highlightedNodes(source: string, mode: HighlightMode): Node[] {
  if (source.length > HIGHLIGHT_LIMIT) return [document.createTextNode(source)];
  return highlight(source, mode).map(({ text, kind, error }) => {
    if (kind === undefined || (kind === 'punctuation' && !error)) return document.createTextNode(text);
    const element = document.createElement('span');
    element.className = error ? `hl-${kind} hl-error` : `hl-${kind}`;
    element.textContent = text;
    return element;
  });
}

// The span starting at `position`.
function spanAt(source: string, position: number, mode: HighlightMode): Span {
  const at = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = position;
    return pattern.exec(source);
  };
  const whitespace = at(WHITESPACE);
  if (whitespace) return { text: whitespace[0] };
  // Numbers before names, as in the Lexer.
  const number = at(NUMBER);
  if (number) return { text: number[0], kind: 'number' };
  const identifier = at(IDENTIFIER);
  if (identifier) return { text: identifier[0], kind: 'name' };
  const string = at(STRING);
  if (string) {
    const unterminated = string[1] === undefined && mode === 'entry';
    return { text: string[0], kind: 'string', ...(unterminated && { error: true }) };
  }
  const long = LONG_PUNCTUATION.find((text) => source.startsWith(text, position));
  if (long) return { text: long, kind: 'punctuation' };
  const char = String.fromCodePoint(source.codePointAt(position)!);
  const unexpected = !PUNCTUATION.includes(char) && mode !== 'value';
  return { text: char, kind: 'punctuation', ...(unexpected && { error: true }) };
}

// Gives names their kind from the tokens around them, and flags unbalanced parentheses.
// A name is a type after `:` or `->` (`x: number`, `-> number`), or inside a function type's
// parentheses (`function(...number, string?)`); otherwise a call before `(`.
function classify(tokens: Span[], mode: HighlightMode): void {
  const parens: { span: Span; type: boolean }[] = [];
  let opensType = false; // the next `(` opens a function type's parameters
  tokens.forEach((token, i) => {
    const previous = tokens[i - 1]?.text ?? '';
    const next = tokens[i + 1]?.text;
    const inType = parens.at(-1)?.type ?? false;
    if (token.kind === 'name') {
      if (previous === ':' || previous === '->' || (inType && ['(', ',', '...'].includes(previous))) {
        token.kind = 'type';
        opensType = next === '(';
      } else if (next === '(') {
        token.kind = 'call';
      } else if (mode === 'value' && (token.text === 'NaN' || token.text === 'Infinity')) {
        token.kind = 'number';
      }
    } else if (token.text === '(') {
      parens.push({ span: token, type: opensType });
      opensType = false;
    } else if (token.text === ')') {
      if (!parens.pop() && mode !== 'value') token.error = true;
    }
  });
  if (mode === 'entry') for (const { span } of parens) span.error = true;
}
