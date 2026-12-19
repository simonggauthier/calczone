import { describe, expect, it } from 'vitest';
import { run, TestSheet } from './test-sheet';

// Each case: entries evaluated in a fresh sheet, and what the console shows for the last one.
type Case = [entries: string | string[], shown: string];

// Definitions many cases use.
const SQ = 'sq(x: number) -> number = pow(x, 2)';
const TWICE = 'twice(f: function(number) -> number, x: number) -> number = f(f(x))';

function cases(table: Case[]): void {
  it.each(table)('%j shows %s', (entries, shown) => {
    expect(run(...[entries].flat())).toBe(shown);
  });
}

describe('arithmetic', () => {
  cases([
    ['1 + 2', '3'],
    ['2 + 3 * 4', '14'],
    ['(2 + 3) * 4', '20'],
    ['10 - 4 - 3', '3'],
    ['-2 * 3', '-6'],
    ['-(2 + 3)', '-5'],
    ['2 * -3', '-6'],
    ['1 - -1', '2'],
    ['+3', '3'],
    ['10 % 4', '2'],
    ['.5 + 1e3', '1000.5'],
    ['2.5E-1', '0.25'],
    ['0.1 + 0.2', '0.30000000000000004'],
    ['1 / 0', 'Infinity'],
    ['0 / 0', 'NaN'],
    ['-0', '-0'],
    ['2 *\n  3', '6'],
  ]);
});

describe('syntax errors', () => {
  cases([
    ['1 + )', "SyntaxError: Unexpected ')' at column 5"],
    ['1 +', 'SyntaxError: Unexpected end of input'],
    ['(1', 'SyntaxError: Unexpected end of input'],
    ['', 'SyntaxError: Unexpected end of input'],
    ['1 2', "SyntaxError: Unexpected '2' at column 3"],
    ['1 "a"', 'SyntaxError: Unexpected string at column 3'],
    ['1 $', "SyntaxError: Unexpected character '$' at column 3"],
    ['2^3', "SyntaxError: Unexpected character '^' at column 2: use pow(x, y) for powers"],
    ['sum(1,)', "SyntaxError: Unexpected ')' at column 7"],
    ['3 = 4', "SyntaxError: Unexpected '=' at column 3"],
    ['a = b = 1', "SyntaxError: Unexpected '=' at column 7"],
    ['"abc', 'SyntaxError: Unterminated string at column 1'],
    ['1 + "a\\', 'SyntaxError: Unterminated string at column 5'],
    ['"\\q"', "SyntaxError: Invalid escape '\\q' at column 2"],
    ['"\\u12"', "SyntaxError: Invalid escape '\\u' at column 2"],
  ]);
});

describe('strings', () => {
  cases([
    ['"a" + "b"', '"ab"'],
    ['""', '""'],
    ['"say \\"hi\\""', '"say \\"hi\\""'],
    ['"tab\\there"', '"tab\\there"'],
    ['"\\u0041"', '"A"'],
    ['"two\nlines"', '"two\\nlines"'],
    ['"a" + 1', 'TypeError: + needs two numbers, two strings or two lists, got a string and a number'],
    ['1 + "a"', 'TypeError: + needs two numbers, two strings or two lists, got a number and a string'],
    ['"a" * 2', 'TypeError: "a" is a string, not a number'],
    ['-"a"', 'TypeError: "a" is a string, not a number'],
  ]);
});

describe('s() and n()', () => {
  cases([
    ['s(1/4)', '"0.25"'],
    ['s(-0)', '"-0"'],
    ['"total: " + s(3)', '"total: 3"'],
    ['n("2.5")', '2.5'],
    ['n("-1e3")', '-1000'],
    ['n("+.5")', '0.5'],
    ['n("NaN")', 'NaN'],
    ['n("-Infinity")', '-Infinity'],
    ['n(" 1")', 'SyntaxError: " 1" is not a number'],
    ['n("12abc")', 'SyntaxError: "12abc" is not a number'],
    ['n("")', 'SyntaxError: "" is not a number'],
    ['n("0x10")', 'SyntaxError: "0x10" is not a number'],
    ['n(1)', 'TypeError: 1 is a number, not a string'],
    ['s("a")', 'TypeError: "a" is a string, not a number'],
    ['s(1, 2)', 'TypeError: s() takes 1 argument, got 2'],
  ]);

  it.each<[string, number]>([
    ['0', 0],
    ['-0', -0],
    ['-1e-7', -1e-7],
    ['1e21', 1e21],
    ['0.1 + 0.2', 0.1 + 0.2],
    ['1.7976931348623157e308', Number.MAX_VALUE],
    ['0/0', NaN],
    ['1/0', Infinity],
    ['-1/0', -Infinity],
  ])('n(s(x)) is x for %s', (x, value) => {
    expect(new TestSheet().interpreter.evaluate(`n(s(${x}))`, 1)).toBe(value);
  });
});

describe('built-ins', () => {
  cases([
    ['sum(1, 2, 3)', '6'],
    ['sum()', '0'],
    ['avg(1, 2, 3, 4)', '2.5'],
    ['avg()', 'NaN'],
    ['sum', '<built-in function sum>'],
    ['sum * 2', 'TypeError: sum is a function, not a number'],
    ['sum + 1', 'TypeError: + needs two numbers, two strings or two lists, got a function and a number'],
    ['s(sum)', 'TypeError: sum is a function, not a number'],
    ['sum("2")', 'TypeError: "2" is a string, not a number'],
    ['sum(1, sum(2, "a"))', 'TypeError: "a" is a string, not a number'],
    ['range()', 'TypeError: range() takes 1 to 3 arguments, got 0'],
    ['clear(1)', 'TypeError: clear() takes 0 arguments, got 1'],
    ['nope', 'ReferenceError: nope is not defined'],
    ['nope(1)', 'ReferenceError: nope is not defined'],
  ]);

  describe('math', () => {
    cases([
      ['min(3, 1, 2)', '1'],
      ['max(3, 1, 2)', '3'],
      ['max(range(5))', '4'],
      ['min()', 'RangeError: min() needs at least one value'],
      ['max(list())', 'RangeError: max() needs at least one value'],
      ['min(1, "a")', 'TypeError: "a" is a string, not a number'],
      ['abs(-2.5)', '2.5'],
      ['sqrt(16)', '4'],
      ['sqrt(-1)', 'NaN'],
      ['floor(-2.5)', '-3'],
      ['ceil(2.1)', '3'],
      ['trunc(-2.7)', '-2'],
      ['sign(-3)', '-1'],
      ['pow(2, 10)', '1024'],
      ['pow(-2, 2)', '4'],
      ['-pow(2, 2)', '-4'],
      ['pow(2, 0.5)', '1.4142135623730951'],
      ['pow(2)', 'TypeError: pow() takes 2 arguments, got 1'],
      ['exp(0)', '1'],
      ['ln(e())', '1'],
      ['ln(0)', '-Infinity'],
      ['log(1000)', '3'],
      ['log(8, 2)', '3'],
      ['log(81, 9)', '2'],
      ['sin(0)', '0'],
      ['cos(pi())', '-1'],
      ['tan(0)', '0'],
      ['asin(1) * 2', '3.141592653589793'],
      ['acos(1)', '0'],
      ['atan(1) * 4', '3.141592653589793'],
      ['atan2(1, -1)', '2.356194490192345'],
      ['deg(pi())', '180'],
      ['rad(180)', '3.141592653589793'],
      ['round(sin(rad(30)), 10)', '0.5'],
      ['pi()', '3.141592653589793'],
      ['e()', '2.718281828459045'],
      ['pi', '<built-in function pi>'],
      ['pi * 2', 'TypeError: pi is a function, not a number'],
      ['pi(1)', 'TypeError: pi() takes 0 arguments, got 1'],
    ]);

    cases([
      ['round(2.5)', '3'],
      ['round(-2.5)', '-3'],
      ['round(2.4)', '2'],
      ['round(3.14159, 2)', '3.14'],
      ['round(1.005, 2)', '1.01'],
      ['round(-1.005, 2)', '-1.01'],
      ['round(1234.5, -2)', '1200'],
      ['round(1e-7, 7)', '1e-7'],
      ['round(1e21, 2)', '1e+21'],
      ['round(0.1 + 0.2, 15)', '0.3'],
      ['round(5, 400)', '5'],
      ['round(5, -400)', '0'],
      ['round(0/0)', 'NaN'],
      ['round(-1/0)', '-Infinity'],
      ['round(1.5, 0.5)', 'RangeError: round() digits must be a whole number, not 0.5'],
    ]);
  });

  it('counts arguments before evaluating them', () => {
    expect(run('s(nope, 1)')).toBe('TypeError: s() takes 1 argument, got 2');
  });

  it('title() asks the host for the trimmed, one-line title and returns it', () => {
    const sheet = new TestSheet();
    expect(sheet.run('title("  My\n  budget ")')).toBe('"My budget"');
    expect(sheet.requests).toEqual([['title', 'My budget']]);
  });

  it('clear() and exit() ask the host and have no value', () => {
    const sheet = new TestSheet();
    expect(sheet.run('clear()')).toBe('undefined');
    expect(sheet.run('exit()')).toBe('undefined');
    expect(sheet.requests).toEqual([['clear'], ['exit']]);
  });

  it('pair() asks the host with the trimmed secret and has no value', () => {
    const sheet = new TestSheet();
    expect(sheet.run('pair(" abcde-fghjk ")')).toBe('undefined');
    expect(sheet.requests).toEqual([['pair', 'abcde-fghjk']]);
  });

  it('pair() refuses what is too short to be a code or a token, and a number', () => {
    const sheet = new TestSheet();
    expect(sheet.run('pair("abc")')).toBe('Error: pair() takes a pairing code (XXXXX-XXXXX) or the admin token');
    expect(sheet.run('pair(12345678901)')).toBe('TypeError: 12345678901 is a number, not a string');
    expect(sheet.requests).toEqual([]);
  });

  it('a call with no value is not an operand', () => {
    expect(run('1 + exit()')).toBe('TypeError: exit() has no value');
    expect(run('sum(clear())')).toBe('TypeError: clear() has no value');
  });
});

describe('lists', () => {
  cases([
    ['list(1, "a", list(2))', 'list(1, "a", list(2))'],
    ['list()', 'list()'],
    ['list(sum)', 'list(<built-in function sum>)'],
    ['range(3)', 'list(0, 1, 2)'],
    ['range(2, 5)', 'list(2, 3, 4)'],
    ['range(0, 1, 0.25)', 'list(0, 0.25, 0.5, 0.75)'],
    ['range(5, 0, -2)', 'list(5, 3, 1)'],
    ['range(0)', 'list()'],
    ['range(3, 1)', 'list()'],
    ['range(0, 1, 0)', 'RangeError: range() step must not be 0'],
    ['range(1/0)', 'RangeError: range() needs finite numbers'],
    ['range(0/0)', 'RangeError: range() needs finite numbers'],
    ['range(1e12)', 'RangeError: range() would make more than 100000 items'],
    ['len(range(100000))', '100000'],
    ['len(list())', '0'],
    ['len(1)', 'TypeError: 1 is a number, not a list'],
    ['len(list(1), list(2))', 'TypeError: len() takes 1 argument, got 2'],
    ['at(list(7, 8, 9), 0)', '7'],
    ['at(list(7, 8, 9), 2)', '9'],
    ['at(list(7, 8, 9), 3)', 'RangeError: at() index 3 is out of range for a list of 3 items'],
    ['at(list(7), -1)', 'RangeError: at() index -1 is out of range for a list of 1 item'],
    ['at(list(7), 0.5)', 'RangeError: at() index 0.5 is out of range for a list of 1 item'],
    ['at(list(), 0)', 'RangeError: at() index 0 is out of range for a list of 0 items'],
    ['at(list(7), "0")', 'TypeError: "0" is a string, not a number'],
    ['list(1) + list(2, 3)', 'list(1, 2, 3)'],
    ['list(1) + 1', 'TypeError: + needs two numbers, two strings or two lists, got a list and a number'],
    ['list(1) * 2', 'TypeError: list() is a list, not a number'],
    ['-range(2)', 'TypeError: range() is a list, not a number'],
    ['sum(range(1, 11))', '55'],
    ['avg(list(1, 2))', '1.5'],
    ['sum(list(1, "a"))', 'TypeError: item 2 of list() is a string, not a number'],
    ['sum(list(1), 2)', 'TypeError: list() is a list, not a number'],
    ['map(s, range(3))', 'list("0", "1", "2")'],
    ['map(s, list())', 'list()'],
    [[SQ, 'map(sq, range(1, 4))'], 'list(1, 4, 9)'],
    [[SQ, 'map(sq, list("a"))'], 'TypeError: item 1 of list() is a string, not a number'],
    ['map(1, list(1))', 'TypeError: 1 is a number, not a function(any) -> any'],
    ['map(s, list("a"))', 'TypeError: item 1 of list() is a string, not a number'],
    ['map(sum, list(1, 2))', 'list(1, 2)'],
    ['map(clear, list(1))', 'TypeError: clear is a function() -> void, not a function(any) -> any'],
    [['two(a: any, b: any) -> any = a', 'map(two, list(1))'], 'TypeError: two is a function(any, any) -> any, not a function(any) -> any'],
    [['f(x: any) -> void = clear()', 'map(f, list(1))'], 'TypeError: f is a function(any) -> void, not a function(any) -> any'],
  ]);

  it('are frozen', () => {
    const value = new TestSheet().interpreter.evaluate('list(1)', 1);
    expect(Object.isFrozen(value)).toBe(true);
  });
});

describe('results', () => {
  cases([
    [['2', 'l1 * 3'], '6'],
    [['2', 'l1 + l2'], 'ReferenceError: l2 is not defined'],
    [['1 +', 'l1'], 'Error: l1 failed: SyntaxError: Unexpected end of input'],
    [['nope', '1 + l1'], 'Error: l1 failed: ReferenceError: nope is not defined'],
    ['l9', 'ReferenceError: l9 is not defined'],
    [['1', 'l01'], 'ReferenceError: l01 is not defined'],
    [['sum', 'l1(1, 2)'], '3'],
    [['title', 'l1'], '<built-in function title>'],
    [['1', 'l1(2)'], 'TypeError: l1 is not a function'],
  ]);
});

describe('user functions', () => {
  cases([
    [SQ, '<user function sq(x: number) -> number = pow(x, 2)>'],
    ['  sq(x:number)->number   =  pow(x, 2)  ', '<user function sq(x:number)->number   =  pow(x, 2)>'],
    ['one() -> number = 1', '<user function one() -> number = 1>'],
    [[SQ, 'sq(3)'], '9'],
    [['one() -> number = 1', 'one() + one()'], '2'],
    [[SQ, 'sq(1, 2)'], 'TypeError: sq() takes 1 argument, got 2'],
    [[SQ, 'sq'], '<user function sq(x: number) -> number = pow(x, 2)>'],
    [[SQ, '-sq'], 'TypeError: sq is a function, not a number'],
    [[TWICE, SQ, 'twice(sq, 3)'], '81'],
    [['y = 2', 'f(x: number) -> number = x + y', 'f(1)'], '3'],
    [['10', 'f(x: number) -> number = x + l1', 'f(1)'], '11'],
    [['g(x: number) -> number = x * 2', 'f(x: number) -> number = g(x)', 'f(4)'], '8'],
    [['f(x: number) -> number = 1', 'f(x: number) -> number = 2', 'l1(0) + f(0)'], '3'],
    [['f(sum: number) -> number = sum', 'f(2)'], '2'],
    [['f(x: any) -> any = x', 'f(f)'], '<user function f(x: any) -> any = x>'],
    // The function's own signature is declared, so it can call itself.
    [['f(x: number) -> number = f(x)', 'f(1)'], 'RangeError: Maximum call stack size exceeded'],
    ['sum(x: number) -> number = x', "SyntaxError: sum is a built-in and can't be redefined"],
    ['l1(x: number) -> number = x', 'SyntaxError: l1 is reserved for entry results'],
    ['f(l1: number) -> number = 1', 'SyntaxError: l1 is reserved for entry results'],
    ['f(x: number) -> number =\n  x', 'SyntaxError: A function definition must be on one line'],
    // A parameter holding a function can be called, and anything else can't.
    [['call(g: any) -> any = g(1)', 'call(s)'], '"1"'],
    [['call(g: any) -> any = g(1)', 'call(2)'], 'TypeError: g is not a function'],
  ]);

  it('see only their parameters', () => {
    expect(run('x = 5', 'f(y: number) -> number = x + y', 'g(x: number) -> number = f(1)', 'g(100)')).toBe('6');
  });
});

describe('type annotations', () => {
  cases([
    ['f(g: function(number, string?) -> list, h: function(...number) -> function() -> void) -> any = 1', '<user function f(g: function(number, string?) -> list, h: function(...number) -> function() -> void) -> any = 1>'],
    ['sq(x) = pow(x, 2)', 'SyntaxError: sq() needs types, as in sq(x: number) -> number = ...'],
    ['f(1) = 2', 'SyntaxError: f() needs types, as in f(x: number) -> number = ...'],
    ['f(x) -> number = x', "SyntaxError: Expected a type for 'x' at column 3"],
    ['f(x: number, y) -> number = x', "SyntaxError: Expected a type for 'y' at column 14"],
    ['f(x: number) = x', "SyntaxError: Expected '->' and a return type at column 14"],
    ['f(1) -> number = 2', "SyntaxError: Unexpected '1' at column 3"],
    ['f(x: number, x: number) -> number = x', "SyntaxError: Duplicate parameter 'x' at column 14"],
    ['f(x: nope) -> number = 1', "SyntaxError: Unknown type 'nope' at column 6"],
    ['f(x: void) -> number = 1', 'SyntaxError: void is only a return type, at column 6'],
    ['f(g: function(void) -> number) -> number = 1', 'SyntaxError: void is only a return type, at column 15'],
    ['f(g: function(...number, number) -> number) -> number = 1', 'SyntaxError: Only the last parameter can take any number, at column 26'],
    ['f(x: number) -> number', 'SyntaxError: Unexpected end of input'],
    ['f(x: number) -> number = x 1', "SyntaxError: Unexpected '1' at column 28"],
    ['1 -> 2', "SyntaxError: Unexpected '->' at column 3"],
    ['1 : 2', "SyntaxError: Unexpected ':' at column 3"],
  ]);
});

describe('checking a definition', () => {
  cases([
    ['f(x: number) -> string = x', 'TypeError: f() must return a string, not a number'],
    ['f(x: string) -> number = x * 2', 'TypeError: x is a string, not a number'],
    ['f(x: string) -> number = -x', 'TypeError: x is a string, not a number'],
    ['f(x: number, y: string) -> number = x + y', 'TypeError: + needs two numbers, two strings or two lists, got a number and a string'],
    ['f(g: function() -> number) -> number = g + 1', 'TypeError: + needs two numbers, two strings or two lists, got a function and a number'],
    ['f(x: string) -> string = x + "!"', '<user function f(x: string) -> string = x + "!">'],
    [['f(l: list) -> list = l + list(1)', 'f(list(0))'], 'list(0, 1)'],
    [['f(l: list) -> number = len(l) + sum(l)', 'f(list(1, 2))'], '5'],
    ['f(l: list) -> number = sum(l, 1)', 'TypeError: l is a list, not a number'],
    ['f(x: number) -> number = n(x)', 'TypeError: x is a number, not a string'],
    ['f(x: number) -> number = x(1)', 'TypeError: x is not a function'],
    ['f(x: number) -> number = s(1, 2)', 'TypeError: s() takes 1 argument, got 2'],
    ['f(x: number) -> number = x + nope', 'ReferenceError: nope is not defined'],
    ['f(x: number) -> number = nope(x)', 'ReferenceError: nope is not defined'],
    [['nope', 'f(x: number) -> number = x + l1'], 'Error: l1 failed: ReferenceError: nope is not defined'],
    [['clear()', 'f(x: number) -> number = x + l1'], 'TypeError: l1 has no value'],
    ['f(k: number) -> string = f(k - 1) * 2', 'TypeError: f() is a string, not a number'],
    // void: no value.
    [['f() -> void = clear()', 'f()'], 'undefined'],
    ['f() -> number = clear()', 'TypeError: f() must return a number, not void'],
    ['f() -> any = clear()', 'TypeError: f() must return any, not void'],
    ['f() -> void = 1', 'TypeError: f() must return void, not a number'],
    ['f() -> number = 1 + clear()', 'TypeError: clear() has no value'],
    // Function types.
    ['f(g: function(number) -> number) -> number = g("a")', 'TypeError: "a" is a string, not a number'],
    ['f(g: function(number) -> number) -> string = g(1)', 'TypeError: f() must return a string, not a number'],
    ['f(g: function(number) -> number) -> number = g()', 'TypeError: g() takes 1 argument, got 0'],
    ['f(g: function(number, number?) -> number) -> number = g(1) + g(1, 2)', '<user function f(g: function(number, number?) -> number) -> number = g(1) + g(1, 2)>'],
    ['f(g: function(...number) -> number) -> number = g() + g(1, 2, 3) + g(list(1))', '<user function f(g: function(...number) -> number) -> number = g() + g(1, 2, 3) + g(list(1))>'],
    ['f() -> function(number) -> string = s', '<user function f() -> function(number) -> string = s>'],
    ['f() -> function(number) -> number = s', 'TypeError: f() must return a function(number) -> number, not a function(number) -> string'],
    [[SQ, 'f() -> function(any) -> any = sq'], '<user function f() -> function(any) -> any = sq>'],
    // any: checked when the function runs.
    [['f(l: list) -> number = at(l, 0)', 'f(list(2))'], '2'],
    [['f(l: list) -> number = at(l, 0)', 'f(list("a"))'], 'TypeError: f() must return a number, not a string'],
    ['f(l: list) -> string = at(l, 0) + 1', 'TypeError: f() must return a string, not a number'],
    [['f(x: any) -> number = x * 2', 'f(3)'], '6'],
    [['f(x: any) -> number = x * 2', 'f("a")'], 'TypeError: x is a string, not a number'],
    [['f(x: any) -> any = x + x', 'f("a")'], '"aa"'],
    [['f(g: any) -> any = g()', 'f(clear)'], 'TypeError: f() must return any, not void'],
  ]);
});

describe('calling a user function', () => {
  cases([
    [[SQ, 'sq("a")'], 'TypeError: "a" is a string, not a number'],
    [[SQ, 'sq(sum)'], 'TypeError: sum is a function, not a number'],
    [['f(l: list) -> number = len(l)', 'f(1)'], 'TypeError: 1 is a number, not a list'],
    [[TWICE, 'twice(sum, 1)'], '1'],
    [[TWICE, 'twice(s, 3)'], 'TypeError: s is a function(number) -> string, not a function(number) -> number'],
    [[TWICE, 'twice(range, 1)'], 'TypeError: range is a function(number, number?, number?) -> list, not a function(number) -> number'],
    [[TWICE, 'twice(clear, 1)'], 'TypeError: clear is a function() -> void, not a function(number) -> number'],
    [[TWICE, 'twice(1, 1)'], 'TypeError: 1 is a number, not a function(number) -> number'],
    [[SQ, 'f(g: function(any) -> any) -> any = g(2)', 'f(sq)'], '4'],
    [[SQ, 'f(g: function(any) -> any) -> any = g("a")', 'f(sq)'], 'TypeError: "a" is a string, not a number'],
  ]);
});

describe('names that changed since a definition', () => {
  cases([
    [['a = 2', 'f(x: number) -> number = x * a', 'a = 3', 'f(1)'], '3'],
    [['a = 2', 'f(x: number) -> number = x * a', 'a = "b"', 'f(1)'], 'TypeError: f() is no longer valid: a is a string, not a number'],
    [['g(x: number) -> number = x', 'f(x: number) -> number = g(x)', 'g(x: string) -> string = x', 'f(1)'], 'TypeError: f() is no longer valid: x is a number, not a string'],
    [['g(x: number) -> number = x', 'f(x: number) -> number = g(x)', 'g = 1', 'f(1)'], 'TypeError: f() is no longer valid: g is not a function'],
    [['g(x: number) -> number = x', 'f(x: number) -> number = g(x)', 'g(x: any) -> number = 7', 'f(1)'], '7'],
    // A result holding an older version of a function calls the current one by name.
    [['f(k: number) -> number = f(k)', 'f(k: string) -> string = k', 'l1(1)'], 'TypeError: f() is no longer valid: k is a number, not a string'],
  ]);
});

describe('variables', () => {
  cases([
    ['a = 3', '3'],
    [['a = 3', 'a * 2'], '6'],
    [['a = 3', 'a = a + 1', 'a'], '4'],
    [['a = 3', 'l1'], '3'],
    [['a = "x"', 'a + a'], '"xx"'],
    [['a = range(2)', 'len(a)'], '2'],
    [['g = sum', 'g(1, 2)'], '3'],
    [['a = 1', 'a = nope', 'a'], '1'],
    ['a = clear()', 'TypeError: clear() has no value'],
    ['sum = 1', "SyntaxError: sum is a built-in and can't be redefined"],
    ['l2 = 1', 'SyntaxError: l2 is reserved for entry results'],
    // Variables and functions share one set of names, last one wins.
    [['f(x: any) -> any = x', 'f = 3', 'f'], '3'],
    [['f(x: any) -> any = x', 'f = 3', 'f(1)'], 'TypeError: f is not a function'],
    [['a = 3', 'a(x: any) -> any = x', 'a'], '<user function a(x: any) -> any = x>'],
    [['f(x: any) -> any = x', 'f = 3', 'l1(7)'], '7'],
  ]);

  it("a failed assignment doesn't delete the function of that name", () => {
    expect(run('f(x: any) -> any = x', 'f = nope', 'f(1)')).toBe('1');
  });
});

describe('clear()', () => {
  it('deletes results, functions and variables', () => {
    const sheet = new TestSheet();
    sheet.run('1', 'f(x: any) -> any = x', 'a = 2');
    sheet.interpreter.clear();
    expect(sheet.run('l1')).toBe('ReferenceError: l1 is not defined');
    expect(sheet.run('f(1)')).toBe('ReferenceError: f is not defined');
    expect(sheet.run('a')).toBe('ReferenceError: a is not defined');
  });
});

describe('completions()', () => {
  it('lists built-ins, then functions, then variables', () => {
    const sheet = new TestSheet();
    sheet.run('a = 3', 'f(x: number, y: function(string) -> list) -> number = x', 'g = sum', 'h = f');
    const completions = sheet.interpreter.completions();
    expect(completions).toContainEqual({ name: 'sum', params: '...values' });
    expect(completions).toContainEqual({ name: 'clear', params: '' });
    expect(completions.slice(-4)).toEqual([
      { name: 'f', params: 'x: number, y: function(string) -> list' },
      { name: 'a' },
      { name: 'g', params: '...values' },
      { name: 'h', params: 'x: number, y: function(string) -> list' },
    ]);
  });
});
