import { beforeEach, describe, expect, it } from 'vitest';
import { capturePosts, run, TestSheet } from './test-sheet';

// clear(), exit() and title() post to the renderer.
beforeEach(() => {
  capturePosts();
});

// Each case: entries evaluated in a fresh sheet, and what the console shows for the last one.
type Case = [entries: string | string[], shown: string];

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
    ['2 ^ 3 ^ 2', '512'],
    ['-2^2', '-4'],
    ['(-2)^2', '4'],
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

  it('counts arguments before evaluating them', () => {
    expect(run('s(nope, 1)')).toBe('TypeError: s() takes 1 argument, got 2');
  });

  it('title() posts the trimmed, one-line title and returns it', () => {
    const posted = capturePosts();
    expect(run('title("  My\n  budget ")')).toBe('"My budget"');
    expect(posted).toEqual([{ type: 'title', title: 'My budget' }]);
  });

  it('clear() and exit() post to the renderer and have no value', () => {
    const posted = capturePosts();
    expect(run('clear()')).toBe('undefined');
    expect(run('exit()')).toBe('undefined');
    expect(posted).toEqual([{ type: 'clear' }, { type: 'exit' }]);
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
    [['sq(x) = x^2', 'map(sq, range(1, 4))'], 'list(1, 4, 9)'],
    ['map(1, list(1))', 'TypeError: 1 is a number, not a function'],
    ['map(s, list("a"))', 'TypeError: item 1 of list() is a string, not a number'],
    ['map(sum, list(1, 2))', 'list(1, 2)'],
    ['map(clear, list(1))', 'TypeError: clear() takes 0 arguments, got 1'],
    [['two(a, b) = a', 'map(two, list(1))'], 'TypeError: two() takes 2 arguments, got 1'],
    [['f(x) = clear()', 'map(f, list(1))'], 'TypeError: f() has no value'],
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
    ['sq(x) = x^2', '<user function sq(x) = x^2>'],
    ['  sq(x)   =  x^2  ', '<user function sq(x)   =  x^2>'],
    ['one() = 1', '<user function one() = 1>'],
    [['sq(x) = x^2', 'sq(3)'], '9'],
    [['one() = 1', 'one() + one()'], '2'],
    [['sq(x) = x^2', 'sq(1, 2)'], 'TypeError: sq() takes 1 argument, got 2'],
    [['sq(x) = x^2', 'sq'], '<user function sq(x) = x^2>'],
    [['sq(x) = x^2', '-sq'], 'TypeError: sq is a function, not a number'],
    [['twice(f, x) = f(f(x))', 'sq(x) = x^2', 'twice(sq, 3)'], '81'],
    [['twice(f, x) = f(f(x))', 'twice(s, 3)'], 'TypeError: f() is a string, not a number'],
    [['f(x) = x + y', 'f(1)'], 'ReferenceError: y is not defined'],
    [['f(x) = x + y', 'y = 2', 'f(1)'], '3'],
    [['f(x) = x + l2', '10', 'f(1)'], '11'],
    [['f(x) = g(x)', 'g(x) = x * 2', 'f(4)'], '8'],
    [['f(x) = 1', 'f(x) = 2', 'l1(0) + f(0)'], '3'],
    [['f(sum) = sum', 'f(2)'], '2'],
    [['f(x) = x', 'f(f)'], '<user function f(x) = x>'],
    [['f(x) = f(x)', 'f(1)'], 'RangeError: Maximum call stack size exceeded'],
    ['sum(x) = x', "SyntaxError: sum is a built-in and can't be redefined"],
    ['l1(x) = x', 'SyntaxError: l1 is reserved for entry results'],
    ['f(l1) = 1', 'SyntaxError: l1 is reserved for entry results'],
    ['f(1) = 2', 'SyntaxError: Expected parameter names in f() at column 1'],
    ['f(x, x) = x', "SyntaxError: Duplicate parameter 'x' at column 6"],
    ['f(x) =\n  x', 'SyntaxError: A function definition must be on one line'],
    // A parameter holding a function can be called, and anything else can't.
    [['call(g) = g(1)', 'call(s)'], '"1"'],
    [['call(g) = g(1)', 'call(2)'], 'TypeError: g is not a function'],
  ]);

  it('see only their parameters', () => {
    expect(run('x = 5', 'f(y) = x + y', 'g(x) = f(1)', 'g(100)')).toBe('6');
  });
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
    [['f(x) = x', 'f = 3', 'f'], '3'],
    [['f(x) = x', 'f = 3', 'f(1)'], 'TypeError: f is not a function'],
    [['a = 3', 'a(x) = x', 'a'], '<user function a(x) = x>'],
    [['f(x) = x', 'f = 3', 'l1(7)'], '7'],
  ]);

  it("a failed assignment doesn't delete the function of that name", () => {
    expect(run('f(x) = x', 'f = nope', 'f(1)')).toBe('1');
  });
});

describe('clear()', () => {
  it('deletes results, functions and variables', () => {
    const sheet = new TestSheet();
    sheet.run('1', 'f(x) = x', 'a = 2');
    sheet.interpreter.clear();
    expect(sheet.run('l1')).toBe('ReferenceError: l1 is not defined');
    expect(sheet.run('f(1)')).toBe('ReferenceError: f is not defined');
    expect(sheet.run('a')).toBe('ReferenceError: a is not defined');
  });
});

describe('completions()', () => {
  it('lists built-ins, then functions, then variables', () => {
    const sheet = new TestSheet();
    sheet.run('a = 3', 'f(x, y) = x', 'g = sum', 'h = f');
    const completions = sheet.interpreter.completions();
    expect(completions).toContainEqual({ name: 'sum', params: '...values' });
    expect(completions).toContainEqual({ name: 'clear', params: '' });
    expect(completions.slice(-4)).toEqual([
      { name: 'f', params: 'x, y' },
      { name: 'a' },
      { name: 'g', params: '...values' },
      { name: 'h', params: 'x, y' },
    ]);
  });
});
