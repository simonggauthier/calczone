# Sheet language roadmap

Sheets evaluate entries with calczone's own language (`src/renderer/worker/`: `Lexer` →
`Parser` → `Interpreter`), not JavaScript. Owning the interpreter means all sheet state is
plain data we control. That is what makes saving sessions, including user-defined functions,
possible: JS closures can't be serialized in general.

The language grows in phases.

**Strict types, in every phase.** No implicit conversions: an operator only works on the types
it's defined for, and anything else is a `TypeError`. Arithmetic is between numbers only, `+`
joins two strings, and nothing mixes a number with another type (`"a" + 1`, `-"a"`,
`sum("2")` all throw). Functions mix with nothing either (`sum + 1`, `s(sum)` throw). New types
(lists: `list(1) + 1` throws) and operators (comparisons) follow the same rule. Conversions
are explicit built-ins: `s(3)` is `"3"`, `n("3")` is `3`.

**Every type comes from a literal or a built-in.** The only literals are numbers and strings;
every other type is the return type of a built-in function (`clear()` gives "no value", a
chart or an image would come from the built-in that makes it). New types don't add new
literal syntax. Functions defined in the sheet (`f(x) = ...`) are the one exception so far:
they come from a definition. They will have to declare their parameter and return types,
and the definition is validated against them (see phase 3).

## Where it stands

Values are numbers, strings, functions (built-in or defined in the sheet), lists and "no value"
(`undefined`, from `clear()` / `exit()`). Done: phases 1 and 2, single-line functions from
phase 3, strings, `title()` and lists from phase 4, and autosave from phase 5. Next up: rich
results, then note taking written in the language (see Open decisions for both), then
comparisons, `if` and loops.

## 1. Arithmetic (done)

- Number literals (`3`, `.5`, `1e3`). Values are plain floats (JS numbers).
- `+ - * / % ^` and parentheses. `^` is right-associative and binds tighter than unary minus
  (`-2^2 = -4`).
- `l<n>` references to earlier results. Referencing a failed entry throws `l3 failed: ...`.
- Calls to built-ins: `sum`, `avg`, `clear`, `exit`; later `s`/`n` (number to string and back)
  and `title` with strings. Autocomplete suggests them.

## 2. Variables (done)

- `a = 3`. Variables live in the interpreter and persist across entries. The entry shows the
  assigned value and takes an `l<n>` like any other. The value must exist (`a = exit()` is a
  `TypeError`); if evaluating it fails, the variable keeps its old value.
- Variables and user functions share one set of names, last one wins: `f = 3` replaces a
  function `f`, and `f(x) = ...` a variable `f`. Results holding the old value keep it. Names
  can't be built-ins or `l<n>`.
- `clear()` deletes variables too, like results and functions: it resets the sheet. Esc keeps
  them. **Later:** clearing deletes only the results and keeps variables and functions, with
  another way to reset everything (journal #57).
- Autocomplete suggests variables (by name alone, or as `g(` if one holds a function). They ride
  on the `globals` message.
- Function bodies look variables up at call time, like everything else outside their
  parameters. A variable holding a function is callable (`g = sum`, then `g(1, 2)`).
- Saved in `InterpreterState.variables`, values formatted as results are. No language version
  bump: `a = 3` used to be a `SyntaxError`, so nothing saved reads differently.

## 3. User functions (single-line done)

- **Function values (done):** a built-in named without parentheses (`title`) is a function
  value, shown and saved as `<built-in function title>`. Any name holding a function can be called
  (`l3("Budget")`, or a parameter), with the same argument checks as a direct call.
- **Single-line functions (done):** `f(x) = x^2 + 1`, one expression on one line. The entry's
  value is the function, shown as `<user function f(x) = x^2 + 1>`. Redefining replaces it (results
  holding the old one keep it). Names can't be built-ins or `l<n>`. Functions take any values,
  functions included: `twice(f, x) = f(f(x))`, then `twice(sq, 3)`.
- Functions see their parameters only, with no closures; other names (`l<n>`, variables,
  functions, built-ins) are looked up when called. A function is then fully described by its source text,
  which is how sessions save it. `clear()` deletes functions;
  Esc keeps them.
- **Later:** bodies can't use `l<n>`: defining `f(x) = x + l3` throws. Results belong to the
  log, which clearing empties; functions outlive it. Saved functions using one are dropped by
  a migration (a `LANGUAGE_VERSION` bump). See journal #58.
- **Later:** variadic user functions. A last parameter marked with `...`, like the built-ins'
  (`ff(...xs) = sum(xs)`), takes the remaining arguments as a list: `ff(2, 3)`. Params before
  it are still required. See journal #68.
- Recursion works but can't stop without `if` (phase 4): it ends in a `RangeError`.
- Only a name can be called (`sum(...)`, `l3(...)`), not any expression (`(l3)(1)`).
- **Later:** declared types. A user function declares the type of each parameter and the type
  it returns (syntax open, e.g. `f(x: number): number = x^2`). The definition is validated:
  the body's type, worked out from the parameter types, literals and built-ins' return types,
  must match the declared return type, or the definition is a `TypeError`. Names the body
  looks up at call time (variables, other user functions) can change type after the
  definition, so they're checked again when called. Types are `number`, `string`, `function`
  and `list` (open: whether a list type names its items' type, `list(number)`), then the types
  built-ins define as they're added (a chart, an image...). So
  built-ins declare their return types too. A function type carries its signature
  (`function(number): number`), so calls to a function parameter are checked at definition,
  and passing a function with a different signature is a `TypeError`; built-ins declare
  their parameter types as well. Functions with no value (`clear`, `exit`) return `void`
  (`function(): void`): it's only a return type, never a parameter's, and assigning it is
  still a `TypeError`. A variadic built-in marks its last parameter with `...`: `sum` is
  `function(...number): number`, and also takes one list of numbers (an overload, or a
  separate signature: open). Existing functions have no types: this bumps
  `LANGUAGE_VERSION`, and the migration deletes all saved user functions, along with the
  results and variables holding one.
- **Later:** multi-line bodies, once there are statements to put in them.
- **Maybe:** anonymous functions (`x => x^2`, `() => f2(5)`), to pass to `map` or to fix a
  function's arguments without naming a wrapper. No closures: like user functions, the body
  sees only its own parameters, so the source text describes it fully. Using an enclosing
  function's parameter in the body is a `SyntaxError` at definition. See journal #23.

## 4. Strings and lists

- **Strings (done):** `"..."` literals with JSON's escapes, which may span lines, shown as JSON
  so they can be typed back in. `+` joins two strings; mixing a string and a number with `+` is
  a `TypeError`, as is any other operator on a string.
- **`title("…")` (done):** renames the tab (trimmed, on one line) and returns the title;
  `title("")` restores the default name.
- **Lists (done):** a type from built-ins, with no literal: `list(1, "a", list(2))`. Items are
  any values, mixed, lists and functions included. Lists are shown as that call, so a shown list
  can be typed back in. `range(start, end?, step?)` is back from the JS version (`range(3)` is
  `list(0, 1, 2)`, end excluded; at most 100,000 items). `len(l)`; `at(l, i)` counts from 0,
  like `range`. `map(f, l)` calls a function on each item (`map(sq, range(1, 6))`). `+` joins two
  lists; anything else on a list is a `TypeError`. `sum` and `avg` take numbers or one list of
  numbers (`sum(range(1, 11))`). The session saves lists item by item. The new built-ins'
  names are reserved: language version 2, whose migration drops the sheet's functions and
  variables that had them.
- Then, possibly: comparisons, `if`, and loops. Esc already stops a runaway loop by
  terminating the worker. First a boolean type, with no literal: built-ins `true()` and
  `false()` make one, and it's shown as that call, like a list. `eq(x, y)` compares
  two values of the same type (different types, or functions, throw a `TypeError`; lists are
  compared item by item with the same rules, so mismatched items throw too; `eq(NaN, NaN)` is
  true). No conversions to or from booleans. The
  comparison operators then return it too.

## 5. Session save/load

- **Autosave (done):** the session is saved to `<userData>/session.json` and restored on launch.
  It's one file for all tabs. Per tab: title, input history, draft, output lines and the worker's
  `InterpreterState`, restored as a snapshot without replaying. The worker pushes a `state`
  message after every change, and a fresh worker gets a `restore` request. Results are saved
  as the console shows them (built-in function values by name), lists item by item. Variables (phase 2, values
  formatted the same way) and user functions as source (phase 3) go into `InterpreterState`.
- **Language versioning (done):** each saved `InterpreterState` records the `language` version it
  was written in (`LANGUAGE_VERSION`, currently 2, since lists; absent in older saves, which
  are 1). On
  restore, the worker runs migrations from that version up to the current one. A session from
  a newer version can't be read: it's set aside as `session-unreadable-<time>.json`, as a corrupt
  one is, and a fresh sheet opens. Breaking changes in the phases above (keywords like `if`, a
  different syntax for multi-line functions) bump the version and add a migration for saved
  function sources, variables and results. Syntax that only makes former errors valid (as
  `a = 3` did) needs none. Input history and output lines are kept as text and
  never migrated.
- **Later:** File menu Open / Save / Save As for named session files (`dialog` + `fs` in main),
  reusing the same JSON.

## Open decisions

- Syntax style: single-line functions are math-like (`f(x) = ...`). Multi-line bodies are still
  open: keep that form or use a keyword-based one (`fn f(x) { ... }`).
- Notes: sheets should hold notes next to calculations, each one an entry the language accepts
  (no free-text bypass). The language grows to fit them: comments, strings shown as prose,
  embedded values. Syntax and display are undecided; see the journal item.
- Rich results: result types that render as something other than text (a chart, an image from
  an HTTP request). New value types under the strict-types rule, or a display tag on results?
  See the journal item.
- Exact decimals (`0.1 + 0.2 = 0.3`) vs plain floats.
- Error positions: columns currently count from the start of the entry, so they're off for
  multi-line entries. Switch to line:column.
