// Syntax highlighting: how text splits into spans, their kinds, and the mistakes each mode flags.

import { describe, expect, it } from 'vitest';
import { highlight, type HighlightMode } from './highlight';

// The tokens as `kind:text`, `!` after a flagged one; whitespace left out.
function tokens(source: string, mode: HighlightMode = 'entry'): string[] {
  return highlight(source, mode)
    .filter((span) => span.kind !== undefined)
    .map(({ text, kind, error }) => `${kind}:${text}${error ? '!' : ''}`);
}

describe('highlight', () => {
  it('covers the whole text, whitespace included', () => {
    const source = ' sum(1,\n  "a b" ) ^ x ';
    expect(highlight(source, 'entry').map((span) => span.text).join('')).toBe(source);
  });

  it.each([
    ['1 + 2.5e3', ['number:1', 'punctuation:+', 'number:2.5e3']],
    ['"a \\"b\\" c" + x', ['string:"a \\"b\\" c"', 'punctuation:+', 'name:x']],
    ['sum(l1, a)', ['call:sum', 'punctuation:(', 'name:l1', 'punctuation:,', 'name:a', 'punctuation:)']],
    ['x2 = .5', ['name:x2', 'punctuation:=', 'number:.5']],
    ['map(sq, l)', ['call:map', 'punctuation:(', 'name:sq', 'punctuation:,', 'name:l', 'punctuation:)']],
  ])('%s', (source, expected) => {
    expect(tokens(source)).toEqual(expected);
  });

  it('tells types in annotations from names', () => {
    expect(tokens('f(x: number, g: function(...number, string?) -> list) -> any = g(x)')).toEqual([
      'call:f', 'punctuation:(',
      'name:x', 'punctuation::', 'type:number', 'punctuation:,',
      'name:g', 'punctuation::', 'type:function', 'punctuation:(', 'punctuation:...', 'type:number', 'punctuation:,',
      'type:string', 'punctuation:?', 'punctuation:)', 'punctuation:->', 'type:list', 'punctuation:)',
      'punctuation:->', 'type:any', 'punctuation:=', 'call:g', 'punctuation:(', 'name:x', 'punctuation:)',
    ]);
  });

  it('reads a name in a call inside a function type as code again', () => {
    expect(tokens('h(f: function(number) -> number) -> number = f(n(x))')).toContain('call:n');
  });

  describe('in a submitted entry', () => {
    it.each([
      ['1 # 2', ['number:1', 'punctuation:#!', 'number:2']],
      ['sum(1))', ['call:sum', 'punctuation:(', 'number:1', 'punctuation:)', 'punctuation:)!']],
      ['sum((1)', ['call:sum', 'punctuation:(!', 'punctuation:(', 'number:1', 'punctuation:)']],
      ['"abc', ['string:"abc!']],
      ['"ab\\', ['string:"ab\\!']],
    ])('flags %s', (source, expected) => {
      expect(tokens(source, 'entry')).toEqual(expected);
    });
  });

  describe('in the input being typed', () => {
    it('flags only what typing more cannot fix', () => {
      expect(tokens('sum((1', 'draft')).toEqual(['call:sum', 'punctuation:(', 'punctuation:(', 'number:1']);
      expect(tokens('"ab\\', 'draft')).toEqual(['string:"ab\\']);
      expect(tokens('1) & 2', 'draft')).toEqual(['number:1', 'punctuation:)!', 'punctuation:&!', 'number:2']);
    });

    it('keeps a character outside the basic plane whole', () => {
      expect(tokens('1 😀', 'draft')).toEqual(['number:1', 'punctuation:😀!']);
    });
  });

  describe('in a result', () => {
    it('flags nothing', () => {
      expect(tokens('<user function f(x: number) -> number = x % 2>', 'value')).toEqual([
        'punctuation:<', 'name:user', 'name:function', 'call:f', 'punctuation:(', 'name:x', 'punctuation::',
        'type:number', 'punctuation:)', 'punctuation:->', 'type:number', 'punctuation:=', 'name:x',
        'punctuation:%', 'number:2', 'punctuation:>',
      ]);
    });

    it('reads NaN and Infinity as numbers', () => {
      expect(tokens('list(NaN, -Infinity)', 'value')).toEqual([
        'call:list', 'punctuation:(', 'number:NaN', 'punctuation:,', 'punctuation:-', 'number:Infinity', 'punctuation:)',
      ]);
      expect(tokens('NaN', 'entry')).toEqual(['name:NaN']);
    });
  });
});
