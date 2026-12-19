# calczone

Electron + TypeScript desktop app (electron-builder). Tabbed "sheets"; each sheet is a console for calczone's own small language that prints results under the input. The language grows in phases; see `docs/language-roadmap.md`. The next features and wishes are kept in `docs/dev-journal.yml`, which the app shows in its Journal tab.

## Dev journal

`docs/dev-journal.yml` drives development: it's the list of what to build next.

- When the user names a next feature or a wish, add it to the journal: to `Next` for planned features, to `Wishes` for maybe-somedays. Use a short `title` and put details and open questions in `notes` (folded `>`). Do this even when it isn't being built right away.
- Every item has a unique `id`; the user refers to items by it (`#12`). A new item takes the highest id in the journal + 1. Ids are never reused or renumbered, and an item keeps its id when it moves between sections.
- A big item can be broken down into `tasks`, a list of items (same fields, nestable) under it, with ids from the same sequence. Break an item down when asked, or when building it in steps; mark each task `done: true` as it's finished, and the item itself when all of it is.
- When the user asks for feature suggestions, add them to `AI suggestions` (same format). They aren't built from there: when the user picks one, move it to `Next` or `Wishes`.
- When choosing what to work on, or asked "what's next", go by `Next`, in order, from the top.
- When building a journal item, follow its notes. When it's done, mark it `done: true` in the same commit. If the plan changed while building it, update its notes, or the other items it affects.
- Keep `docs/language-roadmap.md` consistent with the journal for language features.

## Commands

- `npm start`: clean, build, launch
- `npm run build`: tsc for main/preload/shared, then `vite build` for the renderer (into `dist/renderer`)
- `npm run typecheck`: all four tsconfigs (main, renderer, worker, e2e), no emit (tests included)
- `npm test` / `npm run test:watch`: Vitest unit and DOM tests, in Node
- `npm run test:e2e`: build, then the end-to-end smoke test of the built app (`vitest.e2e.config.mts`); opens a window for a few seconds
- `npm run pack` / `npm run dist`: unpacked app / installers in `release/`
- `npm run install-local` / `npm run uninstall-local`: pack, then copy the unpacked app to `%LOCALAPPDATA%/Programs/calczone` with a Start Menu shortcut (`scripts/install-local.mjs`, Windows only; fails while calczone runs) / remove both. The shortcut and the window title say `Calczone`; everything else (exe, folders, data) is lowercase. The user's personal copy: don't uninstall it or kill `calczone.exe` unasked.

No linter. Unit tests (`*.test.ts` next to the code, typechecked with it) cover the language
(`interpreter.test.ts`: tables of entries and what the console shows, via `TestSheet` in
`worker/test-sheet.ts`), saving and migrating interpreter states, the worker's messages, and the
renderer's DOM-free parts (`parseSession`, `parseJournal`, which also checks the real journal,
`InputHistory`). Add cases with every language change; run them before every commit (see Git). Built-ins
that post (`title`, `clear`, `exit`) need `capturePosts()`: Node has no `postMessage`.

The UI has DOM tests (#32, #33); add cases with every UI change. A file starting
`// @vitest-environment happy-dom` builds the renderer classes on a simulated DOM: `tabs.test.ts`
(TabStrip, sessions restored), `sheet-console.test.ts`, `autocomplete.test.ts`, `renderer.test.ts`
(the entry, imported afresh per test: launch, autosave, shortcuts). `test-ui.ts` drives them as the
user does: `sheet()` is the active console's `ConsoleDriver` (`enter`, `type`, `press`, `lines`,
`waitForLines`, `suggestions`), plus `tabTitles`, `activeTitle`, `clickTab`.
`vi.stubGlobal('Worker', InProcessWorker)` (`test-worker.ts`) runs the real `eval-worker.ts`
in-process, asynchronously like a real worker: wait for results with `waitForLines`/`vi.waitFor`, or
`InProcessWorker.settle()` to check nothing more arrives. An entry that never ends would hang the
test: `InProcessWorker.hold()` makes entries seem to run until `release()` (Esc, Ctrl+L mid-run).
Stub what the preload provides (`window.app`, `window.session`). Avoid built-in names for
variables (`n`, `s`): assigning them is an error.
No layout, CSS, main, preload or CSP: still drive the app (below) to check how a UI change looks
and works there.

The end-to-end smoke test (#59, `e2e/smoke.e2e.ts`, `npm run test:e2e`) covers what DOM tests can't:
it launches the built app, enters entries, quits with `exit()`, relaunches and checks the sheet is
restored, with no page errors (CSP violations included). `e2e/app-driver.ts`'s `App` launches
Electron with `CALCZONE_USER_DATA` set to a temp folder (never the dev session) and drives the page
over CDP with Node's `WebSocket` (`enter`, `enterAndWait`, `lines`, `tabTitles`, `errors`; `kill`
ends only its own process tree). Not in `npm test` or the pre-commit hook (needs a build, opens a
window); run it after changing main, preload, the session, the CSP or the build. Occasionally Vitest
fails to collect it (`failed to find the runner`, no tests run): not reproducible on demand, a rerun
passes.

## Layout

```
e2e/                             end-to-end tests of the built app (own tsconfig; vitest.e2e.config.mts)
  smoke.e2e.ts                   launch, enter, exit(), relaunch, restored
  app-driver.ts                  App: launches Electron on a temp user data folder, drives the page over CDP
src/main/main.ts                 main process (window, menu, lifecycle)
src/preload/preload.ts           contextBridge API; types in src/shared/api.ts, declared in renderer/global.d.ts
src/renderer/                    bundled by Vite (vite.config.mts), one class per file
  renderer.ts                    entry: restores the session, TabStrip + window shortcuts (Ctrl+T/W/Tab)
  session.ts                     session types, parseSession (shape check), SessionAutosave
  tabs.ts                        TabStrip, Tab (title, active state, owns a SheetConsole)
  journal-tab.ts                 JournalTab: the read-only dev journal (docs/dev-journal.yml); parseJournal
  yml.d.ts                       types *.yml imports as unknown
  sheet-console.ts               SheetConsole: builds the console, connects the parts below, input key actions
  sheet-evaluator.ts             SheetEvaluator: the sheet's worker, entry ids/labels, run/clear/stop
  console-output.ts              ConsoleOutput: the output log
  input-history.ts               InputHistory: Up/Down history (no DOM)
  autocomplete.ts                Autocomplete: suggestion list for built-ins, functions and variables
  messages.ts                    renderer <-> worker message types
  language.ts                    LANGUAGE_VERSION, saved with each sheet's interpreter state
  test-worker.ts                 InProcessWorker: the real worker run in-process, for DOM tests
  test-ui.ts                     DOM test helpers: ConsoleDriver (sheet()), tab titles, clicks
  worker/                        evaluator worker (own tsconfig, WebWorker lib)
    eval-worker.ts               entry: evaluate, clear, posts the sheet's names for autocomplete
    lexer.ts, parser.ts, ast.ts  Lexer (tokens with columns), Parser (Pratt), syntax tree types
    interpreter.ts               Interpreter: evaluates the tree, keeps l<n> results, functions, variables; snapshot/restore
    user-function.ts             UserFunction: a function defined in the sheet (name, typed params, body, source, signature)
    types.ts                     static types (ValueType, FunctionType), assignable, typeOf, expect: the type rules
    checker.ts                   TypeChecker: a user function's body against its declared types, without running it
    migrations.ts                upgrades a saved InterpreterState from older language versions
    value.ts                     Value types (List, SheetFunction...), isList, isFunction, typeName
    sheet-globals.ts             built-in sheet functions (sum, avg, s, n, list, range, len, at, map, title, clear, exit)
    format.ts, post.ts           value/error formatting, saveValue; typed postMessage
    test-sheet.ts                test helpers: TestSheet (entries in, console text out), capturePosts
```

## Behavior worth knowing

- Language (phases 1 and 2, single-line functions from phase 3, strings and lists from phase 4): one expression, function definition or assignment per entry. It supports plain-float numbers (`3`, `.5`, `1e3`), `+ - * / % ^` and parentheses. `^` is right-associative and tighter than unary minus (`-2^2 = -4`). Also `l<n>` references and calls to built-ins. Newlines are whitespace. Errors use JS error names (`SyntaxError: Unexpected ')' at column 5`). Values are `number | string | function | list | undefined` (`undefined` = a built-in with no result), in `worker/value.ts`. Their static types (`worker/types.ts`) add `any` and `void` (no value, only returned).
- Types are strict: no implicit conversions. Arithmetic is between numbers only, and nothing mixes a number with another type. Any new type or operator must throw a `TypeError` on mismatched operands rather than convert them. Conversions are explicit built-ins: `s(number)` gives the number as a string, as the console shows it; `n(string)` reads it back, accepting only that form (signed literal, `NaN`, `Infinity`; no spaces), so `n(s(x))` is `x`.
- Strings: `"..."` literals, which may span lines, with JSON's escapes (`\" \\ \b \f \n \r \t \uXXXX`). Results show them as JSON (`format`), so a shown string can be typed back in, and the session saves them that way (`parseFormatted` reads them back). `+` joins two strings; a string and a number throw (`TypeError: + needs two numbers, two strings or two lists, got a string and a number`). Other operators, unary minus and built-in arguments need numbers (`TypeError: "a" is a string, not a number`).
- Functions: a built-in named without parentheses (`title`) is a function value, its `SheetGlobal` object, shown and saved as `<built-in function title>` (the kind, #67, bumped `LANGUAGE_VERSION` to 3: the migration rewrites saved `<function …>` values). Every operator and built-in argument rejects functions (`TypeError: sum is a function, not a number`).
- Lists: made by built-ins, never a literal: `list(1, "a", list(2))`, `range(start, end?, step?)` (end excluded, `range(3)` from 0; step 0, non-finite arguments or more than 100,000 items throw a `RangeError`). A frozen JS array (`List` in `value.ts`); items are any values but none (functions and lists included, mixed). Shown as the `list(...)` call that makes them, so a shown list can be typed back in. `len(l)`, `at(l, i)` counting from 0, like `range` (`RangeError` outside 0..len-1 or not an integer), `map(f, l)` (calls `f` with each item; `f` must be callable as a `function(any) -> any`). `+` joins two lists; any other operator, or a list mixed with another type, throws (`TypeError: l3 is a list, not a number`). A variadic number built-in (`sum`, `avg`) also takes one list of numbers: `sum(range(1, 11))` (`item 2 of l3 is a string, not a number`). Saved item by item (`SavedValue`: `{ list: [...] }`, built by `saveValue`), since a user function's source inside a list's text has no clear end. Adding them bumped `LANGUAGE_VERSION` to 2: the migration drops saved functions and variables named after the new built-ins.
- User functions: `f(x: number, g: function(number) -> string) -> string = expression`, one line (the parser reads a name, then parenthesized params with a `:` or followed by `->`). Every param and the return declare a type (#10): `number`, `string`, `list` (items untyped), `any` (any value but none), `function(number, string?, ...number) -> number`; `void` only as a return. `f(x) = ...` is a SyntaxError (`f() needs types, as in ...`). The entry's value is the `UserFunction`, shown and saved with its trimmed source: `<user function sq(x: number) -> number = x^2>`. The body sees only its parameters (no closures); everything else (`l<n>`, variables, functions, built-ins) is looked up at call time, in the order parameter, result, variable or user function, built-in. Defining it checks the body with `TypeChecker` (`checker.ts`): the types of params, literals, and what every name the body uses holds now (it must exist, else a `ReferenceError`; the function itself has its declared signature, so it can recurse); the body's type must be `assignable` to the return type. A value typed `any` (`at()`'s result, an `any` param) passes, and is checked when it runs. Before each call the body is checked again against the names' current types, once per entry (`Interpreter.generation`): `TypeError: f() is no longer valid: a is a string, not a number`. A call checks each argument against its param type (a function argument by signature: `s is a function(number) -> string, not a function(number) -> number`), and the result against the return type (`f() must return a number, not a string`). Any name holding a function can be called (`l3(2)`, `g(x)` with a parameter `g`). Redefining replaces the function; results holding the old one keep it. Names can't be built-ins or `l<n>`. The interpreter keeps them by name, saved as sources in `InterpreterState.functions` (optional, for older sessions). `clear()` deletes them; Esc keeps them (`stop()` restores them into the new worker). The worker re-sends `globals` (built-ins, user functions, variables: `Interpreter.completions()`) after each eval, clear and restore, for autocomplete. Without `if`, recursion can't stop: it ends in `RangeError: Maximum call stack size exceeded`. Declaring types bumped `LANGUAGE_VERSION` to 4: the migration deletes saved user functions, and the results and variables holding one.
- Variables: `a = expression` (the parser reads a name followed by `=`). The entry shows the value and takes an `l<n>`. The value must exist (`a = exit()` throws `TypeError: exit() has no value`); a failed assignment leaves the variable as it was. Variables and user functions share one namespace, last wins: an assignment deletes a function of that name, a definition deletes a variable. Same name rules as functions (not built-ins, not `l<n>`). A variable holding a function is callable (`g = sum; g(1, 2)`). Kept in `Interpreter.variables`, saved as `{ name, value }` with `saveValue`d values in `InterpreterState.variables` (optional, for older sessions) and read back with `restoreValue`. `clear()` deletes them; Esc keeps them. Adding them needed no language version bump (`a = 3` was a SyntaxError).
- Results are stored in `l<n>` per sheet by the `Interpreter`; referencing a failed entry raises `l3 failed: ...`. Each entry has a never-reused `id` (matches the result message) and a `label` (the `n`). Ctrl+L / `clear()` empty the output, delete the results, functions and variables, and restart labels at 1. Entries still running then finish silently: evaluation is synchronous, so the worker handles the `clear` after them, and `SheetEvaluator` drops their result messages. Esc terminates and restarts the worker (results reset, functions and variables kept; numbering continues).
- Built-ins: add an entry `{ name, params, returns, call }` to `sheetGlobals` in `worker/sheet-globals.ts`. `params` is shown by autocomplete. `returns` is its return type (`'void'` for none), which function bodies are checked against. The argument count is checked before the arguments are evaluated: a param ending in `?` is optional, and one starting with `...` takes any number. Arguments arrive as numbers, as strings with `takes: 'string'`, or with one `ValueType` per param (`takes: ['list', 'number']`; `'any'` is any value; a function type such as map's `{ params: [{ type: 'any' }], returns: 'any' }`; the last repeats for `...`); the interpreter rejects other types. Together they make its signature (`builtinSignature`: `function(number, number?, number?) -> list` for range). With an array `takes`, annotate `call`'s `args: Defined[]` and cast (TypeScript can't narrow that variant). `call(args, context)`: `context.descriptions` names the arguments in errors, `context.call(fn, name, args, descriptions)` calls a function value with the sheet's checks (`map`). A built-in that needs the UI posts a message (`title`, `clear`, `exit`): add it to `messages.ts`, `SheetEvaluatorHandlers` and `SheetConsole`. Never name one `l<n>`.
- Journal tab: always first, can't be closed (Ctrl+W ignores it), read-only, and not part of the session; Ctrl+Tab cycles through it. It shows `docs/dev-journal.yml` (sections of items: `id`, shown as `#12`, `title`, optional `notes`, optional `done`, optional `tasks`, items nested under it with a done count; a reused id, tasks included, makes it invalid), which a Vite plugin in `vite.config.mts` parses at build time (a YAML error fails the build), so rebuild after editing. While it's active, the session saves the last active sheet as `active`. See "Dev journal" for how it's maintained.
- Autocomplete: names starting with the word at the caret; the word itself, if it's a name, comes first, but isn't shown alone. Up/Down pick, Tab inserts `name(` (`name()` if no params; just `name` for a variable not holding a function, whose `SheetGlobalInfo` has no `params`), Esc dismisses. Enter inserts too when the pick completes the word (`completesWord`), else evaluates, like VS Code's "smart" Enter (#61): `x * a` with a variable `a` (listed before `at`) evaluates, as does `g = sq`. Nothing is suggested inside a string literal.
- Session: autosaved to `<userData>/session.json` (`%APPDATA%/calczone-dev` in dev, set in `main.ts`; `%APPDATA%/calczone` packaged, the installed copy's, so dev needs its own; the env var `CALCZONE_USER_DATA` overrides both, for the e2e test). It's saved 500 ms after any change (`onChange` callbacks up through `TabStrip`) and synchronously on `beforeunload` (`saveNow` → `sendSync`), then restored on launch. Each tab is a full snapshot: output lines, history, draft, `nextLabel`, and the worker's `InterpreterState`, so nothing is re-evaluated. The worker pushes its state (`state` message) after every eval/clear, because unload can't wait on it. A fresh worker gets `restore` first. New interpreter state goes in `InterpreterState` (`messages.ts`) and `isConsole` in `session.ts`. Each `InterpreterState` carries the `language` version it was written in (absent = 1). When a language change makes saved states read differently or fail (syntax, reserved names, `format` output, function semantics), bump `LANGUAGE_VERSION` (`language.ts`) and add a migration to `MIGRATIONS` (`worker/migrations.ts`, plain data, never the current parser on old syntax). `restore` migrates, and the worker then posts the upgraded state so it gets saved. The session's `version` is only for the file's shape. A missing session starts a fresh sheet. One that can't be read (corrupt, invalid, or from a newer language) is first renamed to `session-unreadable-<time>.json` (`window.session.setAside`), so it isn't overwritten. Main only stores the string (atomic tmp + rename). Delete the file to reset. Driving the dev app reads and overwrites the dev session: back it up first.

## Architecture rules

- Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` and the strict CSP (`'self'` only, no inline, no `'unsafe-eval'`).
- Privileged features: type in `shared/api.ts`, implement in preload, declare in `global.d.ts`; Node/OS work goes in main via `ipcMain.handle`. The sandboxed preload can only `require('electron')` (`import type` is fine).
- Entries are interpreted, never run as JavaScript (no `eval`). They're evaluated only in the worker, so a long evaluation can't freeze the UI and Esc can stop it. The worker sends back only strings.
- Vite config: `base: './'` (the app loads over `file://`), worker `format: 'iife'`, and a plugin that imports `*.yml` as parsed data (with the `yaml` devDependency). The worker must be created as `new Worker(new URL('./worker/eval-worker.ts', import.meta.url))` for Vite to bundle it.
- tsconfigs extend `tsconfig.base.json`: root (main/preload/shared, Node, `nodenext`, emits), `src/renderer` (DOM, noEmit), `src/renderer/worker` (WebWorker, noEmit). TypeScript is v7: use `nodenext`/`bundler`, not `node10`.

## Gotchas

- Claude Code's VS Code env sets `ELECTRON_RUN_AS_NODE=1`; unset it to run the app or the packaged exe (`env -u ELECTRON_RUN_AS_NODE ...`).
- `ELECTRON_ENABLE_LOGGING=1` prints renderer/worker console output to stdout.
- Write regexes and other backslash-heavy code with Edit/Write, not shell heredocs or `node -e`: the shell quoting has silently dropped backslashes.
- npm blocks install scripts; `electron-winstaller`'s is intentionally unapproved (Vite 8/rolldown needs none). No app icon; builds unsigned; Mac/Linux targets untested.
- No Python on this machine; script with Node.

## Driving the app

```sh
npm run build
env -u ELECTRON_RUN_AS_NODE npx electron . --remote-debugging-port=9333 --remote-allow-origins='*' &
curl -s localhost:9333/json   # pick the target whose url ends in index.html (workers are listed too)
```

- Drive from a Node script with the built-in `WebSocket`. `Runtime.evaluate` (no top-level `await`; use `returnByValue`) can set `.console-input` and dispatch `keydown`, then read `.console-line`. For real typing use `Input.insertText` / `Input.dispatchKeyEvent`. `Page.captureScreenshot` returns a base64 PNG.
- In test helpers, don't press Esc to dismiss suggestions unconditionally: with an entry running, Esc stops it.
- `Runtime.evaluate` bypasses the page CSP.
- Stop with `taskkill //IM electron.exe //F`. This also kills any instance the user has open.

## Git

- Commit when you see fit, without waiting to be asked: when a piece of work is done and
  verified (a feature, a fix, a journal or docs update), before starting something unrelated.
- For now, everything goes on `main`: commit there directly, no branches or PRs.
- A commit includes everything in the working tree, including the user's own changes.
- Run `npm test` before every commit, docs-only ones included (the journal is tested). Don't
  commit with failing tests: fix the code, or the test if the behavior changed on purpose.
  `.githooks/pre-commit` enforces it; a fresh clone enables it with
  `git config core.hooksPath .githooks`. Never skip it with `--no-verify`.
