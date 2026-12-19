# calczone language reference

What the sheet language does today, and how it's implemented. What's planned is in
`language-roadmap.md`; what's next in `dev-journal.yml`. The tests (`interpreter.test.ts`) are the
exact spec: this describes the rules, and the error messages quoted here are examples.

The code is in `src/language/` (file names below are in it unless a path says otherwise). It
depends on nothing outside that folder and has no DOM or WebWorker types (its own tsconfig);
the worker (`src/renderer/worker/eval-worker.ts`) runs it and connects it to the app.

## Entries and values

- One expression, function definition or assignment per entry. Newlines are whitespace.
- Numbers are plain floats (`3`, `.5`, `1e3`), with `+ - * / %` and parentheses, all
  left-associative; unary `+`/`-` bind tighter than any of them. There's no power operator: `^` is a
  SyntaxError pointing to `pow(x, y)` (language version 5 removed it), so `-pow(2, 2)` is -4.
- Errors use JS error names: `SyntaxError: Unexpected ')' at column 5`.
- Values are `number | string | function | list | undefined` (`undefined` = a built-in with no
  result), in `value.ts`. Their static types (`types.ts`) add `any` and `void` (no
  value, only returned).

## Strict types

No implicit conversions. Arithmetic is between numbers only, and nothing mixes a number with
another type. Any new type or operator must throw a `TypeError` on mismatched operands rather than
convert them. Conversions are explicit built-ins: `s(number)` gives the number as a string, as the
console shows it; `n(string)` reads it back, accepting only that form (signed literal, `NaN`,
`Infinity`; no spaces), so `n(s(x))` is `x`.

## Strings

`"..."` literals, which may span lines, with JSON's escapes (`\" \\ \b \f \n \r \t \uXXXX`).
Results show them as JSON (`format`), so a shown string can be typed back in, and the session saves
them that way (`parseFormatted` reads them back). `+` joins two strings; a string and a number throw
(`TypeError: + needs two numbers, two strings or two lists, got a string and a number`). Other
operators, unary minus and built-in arguments need numbers (`TypeError: "a" is a string, not a
number`).

## Math

Built-ins on numbers, which follow the floats as the operators do (`sqrt(-1)` is `NaN`, `ln(0)`
`-Infinity`, no errors):

- `abs`, `sqrt`, `floor`, `ceil`, `trunc` (toward 0), `sign`, `pow(x, y)`, `exp`, `ln` (natural),
  `log(x, base?)` (base 10 by default; 10 and 2 are exact: `log(1000)` is 3).
- `round(x, digits?)`: halves away from 0 (`round(-2.5)` is -3); `digits` may be negative
  (`round(1234, -2)` is 1200), and must be whole (else a `RangeError`). It moves the decimal point
  in the number's text, not by multiplying, so it rounds the number as shown: `round(1.005, 2)` is
  1.01.
- `min`, `max`: variadic, or one list, like `sum`; with no value a `RangeError`.
- Trig in radians: `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2(y, x)`; `deg(radians)` and
  `rad(degrees)` convert (`sin(rad(30))`).
- `pi()` and `e()` are calls, not constants: a built-in's name alone is the function (`pi` is
  `<built-in function pi>`), as `true()`/`false()` will be (journal #70).

## The app

- `title(text)` renames the sheet's tab (`""` restores its default name), `clear()` clears the
  sheet as Ctrl+L does, `exit()` quits.
- `pair(secret)` connects this device to the sync server in `src/shared/defaults.json`
  (`syncServer`), named after the computer, with a pairing code from another device
  (`XXXXX-XXXXX`) or the server's admin token (anything else: a code for `syncUser` is asked of
  the admin API first). It has no value; the app does it after the entry, then logs `Connected to
  ...` or a `Pairing failed: ...` notice. The secret is masked (`pair("…")`) in the entry and the
  input history before they're saved, since the session is synced. Less than 10 characters is an
  `Error`. Language version 6, whose migration drops the functions and variables named `pair`.

## Function values

A built-in named without parentheses (`title`) is a function value, its `SheetGlobal` object, shown
and saved as `<built-in function title>`. Every operator and built-in argument rejects functions
(`TypeError: sum is a function, not a number`). Any name holding a function can be called (`l3(2)`,
`g(x)` with a parameter `g`, `g = sum; g(1, 2)`).

## Lists

- Made by built-ins, never a literal: `list(1, "a", list(2))`, `range(start, end?, step?)` (end
  excluded, `range(3)` from 0; step 0, non-finite arguments or more than 100,000 items throw a
  `RangeError`).
- A frozen JS array (`List` in `value.ts`). Items are any values but none (functions and lists
  included, mixed).
- Shown as the `list(...)` call that makes them, so a shown list can be typed back in.
- `len(l)`; `at(l, i)` counting from 0, like `range` (`RangeError` outside 0..len-1 or not an
  integer); `map(f, l)` calls `f` with each item (`f` must be callable as a `function(any) -> any`).
- `+` joins two lists; any other operator, or a list mixed with another type, throws
  (`TypeError: l3 is a list, not a number`).
- A variadic number built-in (`sum`, `avg`, `min`, `max`) also takes one list of numbers: `sum(range(1, 11))`
  (`item 2 of l3 is a string, not a number`).
- Saved item by item (`SavedValue`: `{ list: [...] }`, built by `saveValue`), since a user
  function's source inside a list's text has no clear end.

## User functions

- `f(x: number, g: function(number) -> string) -> string = expression`, one line. The parser reads
  a name, then parenthesized params with a `:` or followed by `->`.
- Every param and the return declare a type: `number`, `string`, `list` (items untyped), `any` (any
  value but none), `function(number, string?, ...number) -> number`; `void` only as a return.
  `f(x) = ...` is a SyntaxError (`f() needs types, as in ...`).
- The entry's value is the `UserFunction`, shown and saved with its trimmed source:
  `<user function sq(x: number) -> number = pow(x, 2)>`.
- The body sees only its parameters (no closures). Everything else (`l<n>`, variables, functions,
  built-ins) is looked up at call time, in the order parameter, result, variable or user function,
  built-in.
- Defining it checks the body with `TypeChecker` (`checker.ts`), against the types of params,
  literals, and what every name the body uses holds now. Each name must exist, else a
  `ReferenceError`; the function itself has its declared signature, so it can recurse. The body's
  type must be `assignable` to the return type. A value typed `any` (`at()`'s result, an `any`
  param) passes, and is checked when it runs.
- Before each call the body is checked again against the names' current types, once per entry
  (`Interpreter.generation`): `TypeError: f() is no longer valid: a is a string, not a number`.
- A call checks each argument against its param type (a function argument by signature:
  `s is a function(number) -> string, not a function(number) -> number`), and the result against
  the return type (`f() must return a number, not a string`).
- Redefining replaces the function; results holding the old one keep it.
- Without `if`, recursion can't stop: it ends in `RangeError: Maximum call stack size exceeded`.
- Kept by name in the interpreter, saved as sources in `InterpreterState.functions` (optional, for
  older sessions).

## Variables

- `a = expression` (the parser reads a name followed by `=`). The entry shows the value and takes
  an `l<n>`.
- The value must exist (`a = exit()` throws `TypeError: exit() has no value`); a failed assignment
  leaves the variable as it was.
- Kept in `Interpreter.variables`, saved as `{ name, value }` with `saveValue`d values in
  `InterpreterState.variables` (optional, for older sessions), read back with `restoreValue`.

## Names

- Variables and user functions share one namespace, last wins: an assignment deletes a function of
  that name, a definition deletes a variable.
- Neither can be named after a built-in or `l<n>`.
- `clear()` deletes them; Esc keeps them (`stop()` restores them into the new worker).
- The worker re-sends `globals` (built-ins, user functions, variables: `Interpreter.completions()`)
  after each eval, clear and restore, for autocomplete.

## Results

- Stored in `l<n>` per sheet by the `Interpreter`; referencing a failed entry raises
  `l3 failed: ...`.
- Each entry has a never-reused `id` (matches the result message) and a `label` (the `n`).
- Ctrl+L / `clear()` empty the output, delete the results, functions and variables, and restart
  labels at 1. Entries still running then finish silently: evaluation is synchronous, so the worker
  handles the `clear` after them, and `SheetEvaluator` drops their result messages.
- Esc terminates and restarts the worker: results reset, functions and variables kept, numbering
  continues.

## Syntax highlighting

The renderer highlights the input, entries and successful results (`src/renderer/highlight.ts`)
with the Lexer's own patterns (`NUMBER`, `IDENTIFIER`, `PUNCTUATION`, `LONG_PUNCTUATION`, exported
from `lexer.ts`), so new punctuation is highlighted without flagging it. It never throws:
numbers, strings, names, calls (a name before `(`) and types (after `:` or `->`, and inside a
function type's parentheses). It flags an unexpected character and a `)` with no `(`; in a
submitted entry also an unclosed `(` and an unterminated string; nothing in a result. A new
token kind (a keyword, a comment) needs a case there too. Text over 10,000 characters is shown
plain.

## Adding a built-in

Add an entry `{ name, params, returns, call }` to `sheetGlobals` in `sheet-globals.ts`.
Never name one `l<n>`.

- `params` is shown by autocomplete. The argument count is checked before the arguments are
  evaluated: a param ending in `?` is optional, and one starting with `...` takes any number.
- `returns` is its return type (`'void'` for none), which function bodies are checked against.
- Arguments arrive as numbers, as strings with `takes: 'string'`, or with one `ValueType` per param
  (`takes: ['list', 'number']`; `'any'` is any value; a function type such as map's
  `{ params: [{ type: 'any' }], returns: 'any' }`; the last repeats for `...`). The interpreter
  rejects other types.
- Together they make its signature (`builtinSignature`: `function(number, number?, number?) -> list`
  for range).
- With an array `takes`, annotate `call`'s `args: Defined[]` and cast (TypeScript can't narrow that
  variant).
- `call(args, context)`: `context.descriptions` names the arguments in errors;
  `context.call(fn, name, args, descriptions)` calls a function value with the sheet's checks
  (`map`).
- A built-in that acts on the app (`title`, `clear`, `exit`, `pair`) asks `context.host`, a `SheetHost`:
  the language can't reach the UI itself. Add the request to `SheetHost`, then to the worker's host
  in `eval-worker.ts` (it posts a message), `messages.ts`, `SheetEvaluatorHandlers` and
  `SheetConsole`. `TestSheet` records host requests in `requests`.

## Saved states and language versions

Each `InterpreterState` carries the `language` version it was written in (absent = 1). When a
language change makes saved states read differently or fail (syntax, reserved names, `format`
output, function semantics), bump `LANGUAGE_VERSION` (`version.ts`) and add a migration to
`MIGRATIONS` (`migrations.ts`, plain data, never the current parser on old syntax; each
migration's comment says what changed). `restore` migrates, and the worker then posts the upgraded
state so it gets saved. A change that only makes former errors valid (as variables did: `a = 3`
was a SyntaxError) needs no bump.
