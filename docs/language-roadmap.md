# Sheet language roadmap

Sheets evaluate entries with CalcZone's own language (`src/renderer/worker/`: `Lexer` →
`Parser` → `Interpreter`), not JavaScript. Owning the interpreter means all sheet state is
plain data we control. That is what makes saving sessions, including user-defined functions,
possible: JS closures can't be serialized in general.

The language grows in phases.

## 1. Arithmetic (done)

- Number literals (`3`, `.5`, `1e3`). Values are plain floats (JS numbers).
- `+ - * / % ^` and parentheses. `^` is right-associative and binds tighter than unary minus
  (`-2^2 = -4`).
- `l<n>` references to earlier results.
- Calls to built-ins: `sum`, `avg`, `clear`, `exit`.

## 2. Variables

- `a = 3`. Variables live in the interpreter's environment and persist across entries.
- `clear()` resets results only.
- Autocomplete also suggests user-defined names. It will need a message from the worker when
  names change.

## 3. User functions

- `f(x) = x^2 + 1`.
- Functions see their parameters and globals only, with no closures. A function is then fully
  described by its source text, which keeps serialization trivial.

## 4. Strings and lists

- Bring back `title("…")` and `range(start, end, step)`, which existed in the JS version.
- Then, possibly: comparisons, `if`, and loops. Esc already stops a runaway loop by
  terminating the worker.

## 5. Session save/load

- **Worker:** new `snapshot`/`restore` requests in `messages.ts` exchange the environment as
  JSON: variables as data, functions as source.
- **Renderer:** builds a session object with, per tab, the title, input history, output lines
  and worker snapshot.
- **Privileged side:**
  - `saveSession`/`openSession` in `shared/api.ts`, implemented in preload and declared in
    `global.d.ts`.
  - Main handles them with `dialog` + `fs` via `ipcMain.handle`.
  - File menu items: Open / Save / Save As.

## Open decisions

- Syntax style: math-like (`f(x) = ...`) vs keyword-based (`fn f(x) { ... }`).
- Exact decimals (`0.1 + 0.2 = 0.3`) vs plain floats.
- Session format: one file for all tabs, or one per tab.
- What a session saves: the output log, or only inputs and definitions (replayed on load).
- Autosave on quit / restore on launch.
- Error positions: columns currently count from the start of the entry, so they're off for
  multi-line entries. Switch to line:column.
