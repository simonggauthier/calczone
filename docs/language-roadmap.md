# Sheet language roadmap

Sheets evaluate entries with CalcZone's own language (`src/renderer/worker/`: `Lexer` →
`Parser` → `Interpreter`), not JavaScript. Owning the interpreter means all sheet state is
plain data we control. That is what makes saving sessions, including user-defined functions,
possible: JS closures can't be serialized in general.

The language grows in phases.

**Strict types, in every phase.** No implicit conversions: an operator only works on the types
it's defined for, and anything else is a `TypeError`. Arithmetic is between numbers only, `+`
joins two strings, and nothing mixes a number with another type (`"a" + 1`, `-"a"`,
`sum("2")` all throw). New types (lists) and operators (comparisons) follow the same rule.
Conversions are explicit built-ins: `s(3)` is `"3"`, `n("3")` is `3`.

## 1. Arithmetic (done)

- Number literals (`3`, `.5`, `1e3`). Values are plain floats (JS numbers).
- `+ - * / % ^` and parentheses. `^` is right-associative and binds tighter than unary minus
  (`-2^2 = -4`).
- `l<n>` references to earlier results.
- Calls to built-ins: `sum`, `avg`, `clear`, `exit`, and `s`/`n` (number to string and back, added with strings).

## 2. Variables

- `a = 3`. Variables live in the interpreter's environment and persist across entries.
- `clear()` resets results only.
- Autocomplete also suggests user-defined names. It will need a message from the worker when
  names change.

## 3. User functions

- `f(x) = x^2 + 1`.
- Functions see their parameters and globals only, with no closures. A function is then fully
  described by its source text, which keeps serialization trivial.
- Built-ins are already values: `title` (no parentheses) is `<function title>`, and an `l<n>`
  holding one can be called (`l3("Budget")`). User functions can be values the same way.

## 4. Strings and lists

- **Strings (done):** `"..."` literals with JSON's escapes, shown as JSON so they can be typed
  back in. `+` joins two strings; mixing a string and a number with `+` is a
  `TypeError`, as is any other operator on a string.
- `title("…")` renames the tab (done). Bring back `range(start, end, step)` too, which existed
  in the JS version.
- Then, possibly: comparisons, `if`, and loops. Esc already stops a runaway loop by
  terminating the worker.

## 5. Session save/load

- **Autosave (done):** the session is saved to `<userData>/session.json` and restored on launch.
  It's one file for all tabs. Per tab: title, input history, draft, output lines and the worker's
  `InterpreterState`, restored as a snapshot without replaying. The worker pushes a `state`
  message after every change, and a fresh worker gets a `restore` request. Variables (phase 2)
  and functions as source (phase 3) go into `InterpreterState`.
- **Later:** File menu Open / Save / Save As for named session files (`dialog` + `fs` in main),
  reusing the same JSON.

## Open decisions

- Syntax style: math-like (`f(x) = ...`) vs keyword-based (`fn f(x) { ... }`).
- Exact decimals (`0.1 + 0.2 = 0.3`) vs plain floats.
- Error positions: columns currently count from the start of the entry, so they're off for
  multi-line entries. Switch to line:column.
