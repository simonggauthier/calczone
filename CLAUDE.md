# calczone

Electron + TypeScript desktop app (electron-builder). Tabbed "sheets"; each sheet is a console for calczone's own small language that prints results under the input. The session can sync through a PHP backend subproject in `backend/` (see `backend/README.md`). The language grows in phases; see `docs/language-roadmap.md`. The next features and wishes are kept in `docs/dev-journal.yml`, which the app shows in its Journal tab.

Docs: `docs/language.md` (the language as it is, how to add a built-in, language versions), `docs/testing.md` (unit, DOM and end-to-end tests, their helpers), `docs/language-roadmap.md` (the plan). Read the relevant one before changing the language or writing tests.

## Dev journal

`docs/dev-journal.yml` drives development: it's the list of what to build next.

- When the user names a next feature or a wish, add it to the journal: to `Next` for planned features, to `Wishes` for maybe-somedays. Use a short `title` and put details and open questions in `notes` (folded `>`). Do this even when it isn't being built right away.
- Every item has a unique `id`; the user refers to items by it (`#12`). A new item takes the highest id in the journal + 1. Ids are never reused or renumbered, and an item keeps its id when it moves between sections.
- A big item can be broken down into `tasks`, a list of items (same fields, nestable) under it, with ids from the same sequence. Break an item down when asked, or when building it in steps; mark each task `done: true` as it's finished, and the item itself when all of it is.
- When the user asks for feature suggestions, add them to `AI suggestions` (same format). They aren't built from there: when the user picks one, move it to `Next` or `Wishes`.
- When choosing what to work on, or asked "what's next", go by `Next`, in order, from the top.
- When building a journal item, follow its notes. When it's done, mark it `done: true` in the same commit. If the plan changed while building it, update its notes, or the other items it affects.
- Keep `docs/language-roadmap.md` and `docs/language.md` consistent with the journal for language features.
- `docs/todo-simon.txt` is Simon's inbox of requests (new items, journal edits, notes for this file). When asked to process it, do what each line asks (new features go in the journal as above), then empty the file, in the same commit.

## Commands

- `npm start`: clean, build, launch
- `npm run build`: tsc for main/preload/shared, then `vite build` for the renderer (into `dist/renderer`)
- `npm run typecheck`: all six tsconfigs (main, language, renderer, worker, e2e, backend tests), no emit (tests included)
- `npm test` / `npm run test:watch`: Vitest unit and DOM tests, in Node
- `npm run test:e2e`: build, then the end-to-end tests of the built app (`vitest.e2e.config.mts`): the smoke test, and two devices syncing through `php -S`; opens windows for a few seconds. Run it from PowerShell if Git Bash gives `failed to find the runner`
- `npm run test:backend`: the PHP backend's API tests (`vitest.backend.config.mts`), against `php -S` on a temp database. Needs `php` (8.1+, `pdo_sqlite`, `openssl`; installed here). Not in `npm test`
- `php -S localhost:8080 backend/public/index.php` and `php backend/bin/admin.php user:add <name>`: a local sync server and a pairing code (`backend/README.md`)
- `npm run pack` / `npm run dist`: unpacked app / installers in `release/`
- `npm run install-local` / `npm run uninstall-local`: pack, then copy the unpacked app to `%LOCALAPPDATA%/Programs/calczone` with a Start Menu shortcut (`scripts/install-local.mjs`, Windows only; fails while calczone runs) / remove both. The shortcut and the window title say `Calczone`; everything else (exe, folders, data) is lowercase. The user's personal copy: don't uninstall it or kill `calczone.exe` unasked.

## Testing

No linter. See `docs/testing.md` for how the tests work and their helpers.

- Add `interpreter.test.ts` cases with every language change, and DOM test cases with every UI change.
- Run `npm test` before every commit (see Git).
- DOM tests don't cover layout, CSS, main, preload or the CSP: also drive the app (below) to check a UI change.
- Run `npm run test:e2e` after changing main, preload, the session, sync, the CSP or the build; `npm run test:backend` after changing `backend/` or the sync client.

## Layout

```
.github/workflows/deploy-backend.yml   deploys backend/ by SFTP on a push to main that changes it
backend/                         sync server: plain PHP 8.1+, SQLite via PDO, no Composer (README.md: run, deploy, API)
  public/index.php               front controller (router script for php -S; .htaccess for Apache)
  .htaccess                      when backend/ itself is served (the SFTP deploy): everything to public/index.php
  config.php                     settings: env vars, overridden by config.local.php (gitignored; the deploy writes it)
  src/                           Api (routes, the admin API), Signature (signed requests), Devices (pairing codes), Sessions (revisions), Database (schema)
  bin/admin.php                  CLI: user:add, code, devices, device:revoke
  tests/                         API tests (npm run test:backend), php-server.ts (starts php -S, also for e2e)
docs/                            language reference, roadmap, testing guide, dev journal
e2e/                             end-to-end tests of the built app (own tsconfig; vitest.e2e.config.mts)
  smoke.e2e.ts                   launch, enter, exit(), relaunch, restored
  sync.e2e.ts                    two apps syncing through the PHP backend
  app-driver.ts                  App: launches Electron on a temp user data folder, drives the page over CDP
src/language/                    the sheet language, bundled into the worker (own tsconfig: ES only, no DOM/WebWorker)
  lexer.ts, parser.ts, ast.ts    Lexer (tokens with columns), Parser (Pratt), syntax tree types
  interpreter.ts                 Interpreter: evaluates the tree, keeps l<n> results, functions, variables; snapshot/restore
  user-function.ts               UserFunction: a function defined in the sheet (name, typed params, body, source, signature)
  types.ts                       static types (ValueType, FunctionType), assignable, typeOf, expect: the type rules
  checker.ts                     TypeChecker: a user function's body against its declared types, without running it
  migrations.ts                  upgrades a saved InterpreterState from older language versions
  value.ts                       Value types (List, SheetFunction...), isList, isFunction, typeName
  sheet-globals.ts               built-in sheet functions (sum, avg, math, s, n, list, range, len, at, map, title, clear, exit, pair); SheetHost
  format.ts                      value/error formatting, saveValue
  state.ts                       InterpreterState (saved), SheetGlobalInfo (autocomplete): the plain data the app gets
  version.ts                     LANGUAGE_VERSION, saved with each sheet's interpreter state
  test-sheet.ts                  test helpers: TestSheet (entries in, console text out, host requests)
src/main/main.ts                 main process (window, menu, lifecycle, IPC); no other main file imports Electron
  session-store.ts               SessionStore: session.json (atomic writes), set-aside and copies
  sync/session-sync.ts           SessionSync: local-first sync with the server (launch, pushes, conflicts, connect)
  sync/api-client.ts             SyncClient: signed requests to the backend's API; checkServerUrl
  sync/device-key.ts             DeviceKey: this device's ECDSA P-256 key, encrypted at rest (safeStorage)
src/preload/preload.ts           contextBridge API; types in src/shared/api.ts, declared in renderer/global.d.ts
src/shared/defaults.json         app defaults: syncServer and syncUser, which pair() connects to and as
src/renderer/                    bundled by Vite (vite.config.mts), one class per file
  renderer.ts                    entry: restores the session, TabStrip + window shortcuts (Ctrl+T/W/Tab)
  session.ts                     session types, parseSession (shape check), SessionAutosave
  tabs.ts                        TabStrip, Tab (title, active state, owns a SheetConsole)
  journal-tab.ts                 JournalTab: the read-only dev journal (docs/dev-journal.yml); parseJournal
  sync-indicator.ts              SyncIndicator: where sync stands, in the top bar (details in its tooltip)
  yml.d.ts                       types *.yml imports as unknown
  sheet-console.ts               SheetConsole: builds the console, connects the parts below, input key actions
  sheet-evaluator.ts             SheetEvaluator: the sheet's worker, entry ids/labels, run/clear/stop
  console-output.ts              ConsoleOutput: the output log
  input-history.ts               InputHistory: Up/Down history (no DOM)
  autocomplete.ts                Autocomplete: suggestion list for built-ins, functions and variables
  highlight.ts                   syntax highlighting (input, entries, results), from the lexer's patterns
  messages.ts                    renderer <-> worker message types
  test-worker.ts                 InProcessWorker: the real worker run in-process, for DOM tests
  test-ui.ts                     DOM test helpers: ConsoleDriver (sheet()), tab titles, clicks, FakeSync (window.sync)
  worker/                        evaluator worker (own tsconfig, WebWorker lib): the language's glue
    eval-worker.ts               entry: runs an Interpreter, answers requests, posts results, state, names; the SheetHost
    post.ts                      typed postMessage
```

## Changing the language

The full reference is `docs/language.md`. The rules for any change:

- Types are strict: no implicit conversions. A new type or operator throws a `TypeError` on mismatched operands rather than converting them; conversions are explicit built-ins (`s`, `n`).
- Shown values can be typed back in (strings as JSON, lists as `list(...)`); keep it that way for new types.
- Built-ins go in `sheetGlobals` (`language/sheet-globals.ts`); see "Adding a built-in" in `docs/language.md`.
- `src/language/` depends on nothing outside it, and has no DOM or WebWorker types: what it needs from the app goes through `SheetHost`, which the worker implements.
- When a change makes saved states read differently or fail (syntax, reserved names, `format` output, function semantics), bump `LANGUAGE_VERSION` and add a migration (see "Saved states and language versions"). For now migrations aren't important: a migration may simply drop whatever the old language had that the new one reads differently (results, variables, functions) instead of converting it.
- Update `docs/language.md`, the roadmap and the journal in the same commit.

## App behavior worth knowing

- Journal tab: always first, can't be closed (Ctrl+W ignores it), read-only, not part of the session; a "Hide what's done" checkbox, on at every launch, hides done items and tasks; Ctrl+Tab cycles through it. A Vite plugin in `vite.config.mts` parses `docs/dev-journal.yml` at build time (a YAML error fails the build; a reused id, tasks included, makes it invalid), so rebuild after editing. While it's active, the session saves the last active sheet as `active`.
- Autocomplete: names starting with the word at the caret. Tab inserts `name(` (`name()` with no params, `name` for a variable not holding a function). Enter inserts too when the pick completes the word (`completesWord`), else evaluates, like VS Code's "smart" Enter. Nothing is suggested inside a string literal.
- Session: autosaved to `<userData>/session.json`: `%APPDATA%/calczone-dev` in dev (set in `main.ts`), `%APPDATA%/calczone` packaged (the installed copy's), `CALCZONE_USER_DATA` overrides both (e2e). Saved 500 ms after any change (`onChange` callbacks up through `TabStrip`) and synchronously on `beforeunload` (`saveNow` → `sendSync`). Each tab is a full snapshot (output lines, history, draft, `nextLabel`, the worker's `InterpreterState`), so nothing is re-evaluated on launch. The worker pushes its state after every eval/clear, because unload can't wait on it; a fresh worker gets `restore` first. New interpreter state goes in `InterpreterState` (`language/state.ts`) and `isConsole` in `session.ts`. The session's `version` is only for the file's shape. One that can't be read (corrupt, invalid, or from a newer language) is renamed to `session-unreadable-<time>.json` first, so it isn't overwritten. Main only stores the string (atomic tmp + rename). Driving the dev app reads and overwrites the dev session: back it up first, or set `CALCZONE_USER_DATA` to a temp folder.
- Sync (`SessionSync`, journal #71): off until connected with `pair(secret)` in a sheet; the top bar's indicator shows where it stands. Local first: `session.json` stays the source, each save is pushed 5 s later (and on quit, in `will-quit`), and at launch the server's copy is taken when it's newer and the local one has no changes of its own: changes are told by the content's hash against the base revision's (`sync.json`), since the page saves on every unload. A conflict keeps this device's session and saves the server's as `session-server-<time>.json`; connecting to a server that has a session writes it, keeps the local one as `session-before-sync-<time>.json`, drops the page's saves (`acceptsSaves`) and reloads the window. A session from a newer language on the server is never taken nor overwritten. Offline: retries with backoff. `pair()` connects to `defaults.json`'s server with a code or the admin token (masked in the saved entry and history); there's no menu or dialog, nor a way to disconnect in the app. Each device has its own key (`device-key.bin`, encrypted with `safeStorage`) and signs every request; it joins with a one-time pairing code (admin CLI or API). Plain `http` only for localhost.

## Architecture rules

- Keep `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` and the strict CSP (`'self'` only, no inline, no `'unsafe-eval'`).
- Privileged features: type in `shared/api.ts`, implement in preload, declare in `global.d.ts`; Node/OS work goes in main via `ipcMain.handle`. All networking is main's (the sync client): the renderer and worker never reach the network, and the CSP stays `'self'`. The sandboxed preload can only `require('electron')` (`import type` is fine).
- Entries are interpreted, never run as JavaScript (no `eval`). They're evaluated only in the worker, so a long evaluation can't freeze the UI and Esc can stop it. The worker sends back only strings.
- Vite config: `base: './'` (the app loads over `file://`), worker `format: 'iife'`, and a plugin that imports `*.yml` as parsed data (with the `yaml` devDependency). The worker must be created as `new Worker(new URL('./worker/eval-worker.ts', import.meta.url))` for Vite to bundle it. Vite's root is `src/renderer`, so Vitest's `test.dir` is `src/` (absolute) to find the tests in `src/language` too, and not `backend/tests`.
- tsconfigs extend `tsconfig.base.json`: root (main/preload/shared, Node, `nodenext`, emits), `src/renderer` (DOM, noEmit), `src/renderer/worker` (WebWorker, noEmit), `src/language` (ES only, noEmit), `e2e` and `backend/tests` (Node, noEmit). Main's tests compile into `dist/` with it; electron-builder leaves out `*.test.js`. TypeScript is v7: use `nodenext`/`bundler`, not `node10`.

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
- A push to `main` that changes `backend/` deploys it to the live server (`.github/workflows/deploy-backend.yml`). Push only when asked.
- A commit includes everything in the working tree, including the user's own changes.
- Run `npm test` before every commit, docs-only ones included (the journal is tested). Don't
  commit with failing tests: fix the code, or the test if the behavior changed on purpose.
  `.githooks/pre-commit` enforces it; a fresh clone enables it with
  `git config core.hooksPath .githooks`. Never skip it with `--no-verify`.
