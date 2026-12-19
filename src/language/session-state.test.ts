// Saving a sheet's interpreter state and restoring it (Interpreter.snapshot/restore), and
// migrating states saved by older language versions.

import { describe, expect, it } from 'vitest';
import { LANGUAGE_VERSION } from './version';
import type { InterpreterState } from './state';
import { format, parseFormatted } from './format';
import { Interpreter } from './interpreter';
import { migrate, stateVersion } from './migrations';
import { TestSheet } from './test-sheet';

// A new interpreter restored from `state`, as a fresh worker gets it.
function restored(state: InterpreterState): TestSheet {
  const interpreter = new Interpreter();
  interpreter.restore(state);
  return new TestSheet(interpreter, Math.max(0, ...state.results.map(({ label }) => label)));
}

// Saved as the session file holds it.
function throughJson(state: InterpreterState): InterpreterState {
  return JSON.parse(JSON.stringify(state)) as InterpreterState;
}

describe('format and parseFormatted', () => {
  it.each([0, -0, 2.5, -1e-7, 1e21, NaN, Infinity, -Infinity, '', 'a"b\\c\n\t\u0001é😀'])(
    'read back %j exactly',
    (value) => {
      expect(parseFormatted(format(value))).toBe(value);
    },
  );
});

describe('snapshot and restore', () => {
  const entries = [
    '1 / 0',
    '-0',
    '0 / 0',
    '"a\\"b\\n"',
    'sq(x: number) -> number = pow(x, 2)',
    'list(1, "x", list(sum, sq), range(2))',
    'nope',
    'clear()',
    'a = sq',
    'b = list("y")',
    'title',
  ];

  it('restores every result, function and variable', () => {
    const sheet = new TestSheet();
    sheet.run(...entries);
    const copy = restored(throughJson(sheet.interpreter.snapshot()));
    expect(copy.run('l1')).toBe('Infinity');
    expect(copy.run('l2')).toBe('-0');
    expect(copy.run('l3')).toBe('NaN');
    expect(copy.run('l4')).toBe('"a\\"b\\n"');
    expect(copy.run('l5(3)')).toBe('9');
    expect(copy.run('l6')).toBe('list(1, "x", list(<built-in function sum>, <user function sq(x: number) -> number = pow(x, 2)>), list(0, 1))');
    expect(copy.run('l7')).toBe('Error: l7 failed: ReferenceError: nope is not defined');
    expect(copy.run('l8')).toBe('undefined');
    expect(copy.run('sq(2) + a(3)')).toBe('13');
    expect(copy.run('b')).toBe('list("y")');
    expect(copy.run('l11("Budget")')).toBe('"Budget"');
    expect(copy.run('g = at(at(l6, 2), 1)', 'g(4)')).toBe('16');
  });

  it('a restored snapshot snapshots the same', () => {
    const sheet = new TestSheet();
    sheet.run(...entries);
    const state = sheet.interpreter.snapshot();
    expect(state.language).toBe(LANGUAGE_VERSION);
    expect(restored(throughJson(state)).interpreter.snapshot()).toEqual(state);
  });

  it('replaces the state it had', () => {
    const sheet = new TestSheet();
    sheet.run('1', 'f(x: any) -> any = x', 'a = 1');
    sheet.interpreter.restore({ language: LANGUAGE_VERSION, results: [] });
    expect(sheet.interpreter.snapshot()).toEqual({ language: LANGUAGE_VERSION, results: [], functions: [], variables: [] });
  });

  it('reads states saved before functions and variables existed', () => {
    const copy = restored({ results: [{ label: 1, ok: true, value: '3' }] });
    expect(copy.run('l1 * 2')).toBe('6');
  });

  it("drops functions and variables whose names it can't take", () => {
    const copy = restored({
      language: LANGUAGE_VERSION,
      results: [],
      functions: ['sum(x: any) -> any = x', 'f(x: any) -> any = x', 'g(x: any) -> any = )', 'h(x) = x'],
      variables: [
        { name: 'avg', value: '1' },
        { name: 'l3', value: '1' },
        { name: 'a', value: '2' },
      ],
    });
    expect(copy.interpreter.snapshot()).toMatchObject({ functions: ['f(x: any) -> any = x'], variables: [{ name: 'a', value: '2' }] });
  });

  it('a function it no longer knows fails its result, and drops its variable', () => {
    const copy = restored({
      language: LANGUAGE_VERSION,
      results: [
        { label: 1, ok: true, value: '<built-in function gone>' },
        { label: 2, ok: true, value: { list: ['1', '<built-in function gone>'] } },
        { label: 3, ok: true, value: '<user function f(x: number) -> number = )>' },
      ],
      variables: [{ name: 'a', value: '<built-in function gone>' }],
    });
    expect(copy.run('l1')).toBe('Error: l1 failed: ReferenceError: gone is not defined');
    expect(copy.run('l2')).toBe('Error: l2 failed: ReferenceError: gone is not defined');
    expect(copy.run('l3')).toBe("Error: l3 failed: SyntaxError: Unexpected ')' at column 26");
    expect(copy.run('a')).toBe('ReferenceError: a is not defined');
  });

  it("can't restore a state from a newer language version", () => {
    expect(() => restored({ language: LANGUAGE_VERSION + 1, results: [] })).toThrow(RangeError);
  });
});

describe('migrations', () => {
  it('a state without a version is version 1', () => {
    expect(stateVersion({ results: [] })).toBe(1);
    expect(migrate({ results: [] }).language).toBe(LANGUAGE_VERSION);
  });

  it('leaves a current state as it is', () => {
    const state: InterpreterState = { language: LANGUAGE_VERSION, results: [], functions: ['f(x: any) -> any = x'] };
    expect(migrate(state)).toEqual(state);
  });

  it('1 → 2 drops functions and variables named after the list built-ins', () => {
    const state = migrate({
      results: [{ label: 1, ok: true, value: '<function range(x) = x>' }],
      functions: ['range(x) = x', 'at (x, i) = x', 'f(x) = x', 'lists(x) = x'],
      variables: [
        { name: 'len', value: '1' },
        { name: 'map', value: '"m"' },
        { name: 'a', value: '2' },
      ],
    }, 3);
    expect(state).toEqual({
      language: 3, // and 2 → 3 marks the function as a user one
      results: [{ label: 1, ok: true, value: '<user function range(x) = x>' }],
      functions: ['f(x) = x', 'lists(x) = x'],
      variables: [{ name: 'a', value: '2' }],
    });
  });

  it('2 → 3 shows whether saved functions are built-ins or user functions', () => {
    const state = migrate({
      language: 2,
      results: [
        { label: 1, ok: true, value: '<function sum>' },
        { label: 2, ok: true, value: { list: ['1', '"<function sum>"', { list: ['<function sq(x) = x^2>'] }] } },
        { label: 3, ok: true, value: null },
        { label: 4, ok: false, error: 'TypeError: sum is a function, not a number' },
      ],
      functions: ['sq(x) = x^2'],
      variables: [
        { name: 'a', value: '<function avg>' },
        { name: 'b', value: '2' },
      ],
    }, 3);
    expect(state).toEqual({
      language: 3,
      results: [
        { label: 1, ok: true, value: '<built-in function sum>' },
        { label: 2, ok: true, value: { list: ['1', '"<function sum>"', { list: ['<user function sq(x) = x^2>'] }] } },
        { label: 3, ok: true, value: null },
        { label: 4, ok: false, error: 'TypeError: sum is a function, not a number' },
      ],
      functions: ['sq(x) = x^2'],
      variables: [
        { name: 'a', value: '<built-in function avg>' },
        { name: 'b', value: '2' },
      ],
    });
  });

  it('3 → 4 deletes user functions, and the results and variables holding one', () => {
    const state = migrate({
      language: 3,
      results: [
        { label: 1, ok: true, value: '<built-in function sum>' },
        { label: 2, ok: true, value: '<user function sq(x) = x^2>' },
        { label: 3, ok: true, value: { list: ['1', { list: ['<user function sq(x) = x^2>'] }] } },
        { label: 4, ok: true, value: { list: ['"<user function sq(x) = x^2>"'] } },
        { label: 5, ok: true, value: null },
        { label: 6, ok: false, error: 'TypeError: sq is a function, not a number' },
      ],
      functions: ['sq(x) = x^2'],
      variables: [
        { name: 'a', value: '<user function sq(x) = x^2>' },
        { name: 'b', value: { list: ['<user function sq(x) = x^2>'] } },
        { name: 'c', value: '<built-in function avg>' },
      ],
    }, 4);
    expect(state).toEqual({
      language: 4,
      results: [
        { label: 1, ok: true, value: '<built-in function sum>' },
        { label: 4, ok: true, value: { list: ['"<user function sq(x) = x^2>"'] } },
        { label: 5, ok: true, value: null },
        { label: 6, ok: false, error: 'TypeError: sq is a function, not a number' },
      ],
      functions: [],
      variables: [{ name: 'c', value: '<built-in function avg>' }],
    });
    const copy = restored(state);
    expect(copy.run('l1(1, 2)')).toBe('3');
    expect(copy.run('l2')).toBe('ReferenceError: l2 is not defined');
    expect(copy.run('c')).toBe('<built-in function avg>');
  });

  it('5 → 6 drops the functions and variables named pair', () => {
    const pairFunction = '<user function pair(x: number) -> list = list(x, x)>';
    const state = migrate({
      language: 5,
      results: [
        { label: 1, ok: true, value: pairFunction },
        { label: 2, ok: true, value: '"pair"' },
      ],
      functions: ['pair(x: number) -> list = list(x, x)', 'pairs(x: number) -> number = x'],
      variables: [
        { name: 'pair', value: '2' },
        { name: 'p', value: { list: [pairFunction] } },
        { name: 'q', value: '3' },
      ],
    }, 6);
    expect(state).toEqual({
      language: 6,
      results: [{ label: 2, ok: true, value: '"pair"' }],
      functions: ['pairs(x: number) -> number = x'],
      variables: [{ name: 'q', value: '3' }],
    });
    expect(restored(state).run('pairs(q)')).toBe('3');
  });

  it('4 → 5 drops what uses ^ or has a math built-in\'s name', () => {
    const cube = '<user function cube(x: number) -> number = x^3>';
    const state = migrate({
      language: 4,
      results: [
        { label: 1, ok: true, value: cube },
        { label: 2, ok: true, value: { list: ['1', { list: [cube] }] } },
        { label: 3, ok: true, value: '<user function sqrt(x: number) -> number = x>' },
        { label: 4, ok: true, value: '<user function up(x: string) -> string = x + "^">' },
        { label: 5, ok: true, value: '"2^3"' },
        { label: 6, ok: true, value: '<built-in function sum>' },
        { label: 7, ok: false, error: "SyntaxError: Unexpected character '$' at column 2" },
      ],
      functions: [
        'cube(x: number) -> number = x^3',
        'sqrt(x: number) -> number = x',
        'e () -> number = 3',
        'up(x: string) -> string = x + "^"',
        'esc(x: string) -> string = x + "\\"^"',
        'twice(x: number) -> number = x * 2',
      ],
      variables: [
        { name: 'pi', value: '3.14' },
        { name: 'e', value: '2.7' },
        { name: 'a', value: cube },
        { name: 'b', value: { list: [cube] } },
        { name: 'c', value: '"^"' },
      ],
    }, 5);
    expect(state).toEqual({
      language: 5,
      results: [
        { label: 4, ok: true, value: '<user function up(x: string) -> string = x + "^">' },
        { label: 5, ok: true, value: '"2^3"' },
        { label: 6, ok: true, value: '<built-in function sum>' },
        { label: 7, ok: false, error: "SyntaxError: Unexpected character '$' at column 2" },
      ],
      functions: ['up(x: string) -> string = x + "^"', 'esc(x: string) -> string = x + "\\"^"', 'twice(x: number) -> number = x * 2'],
      variables: [{ name: 'c', value: '"^"' }],
    });
    const copy = restored(state);
    expect(copy.run('l4("a")')).toBe('"a^"');
    expect(copy.run('esc("a")')).toBe('"a\\"^"');
    expect(copy.run('twice(2) + pi()')).toBe('7.141592653589793');
    expect(copy.run('l1')).toBe('ReferenceError: l1 is not defined');
  });
});
