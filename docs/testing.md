# Testing calczone

`npm test` runs the unit and DOM tests (Vitest, in Node); `npm run test:e2e` builds and runs the
end-to-end smoke test. Tests are `*.test.ts` next to the code, typechecked with it, anywhere in
`src/` (Vitest's `test.dir`, since Vite's root is `src/renderer`).

## Unit tests

They cover the language, saving and migrating interpreter states, the worker's messages, and the
renderer's DOM-free parts (`parseSession`, `parseJournal`, which also checks the real journal,
`InputHistory`, `highlight`).

- The language (`src/language/`): `interpreter.test.ts`, tables of entries and what the console
  shows, via `TestSheet` in `test-sheet.ts`; `session-state.test.ts` for snapshot, restore and
  migrations. Add cases with every language change.
- What built-ins ask of the app (`title`, `clear`, `exit`) is in a `TestSheet`'s `requests`
  (`[['title', 'My budget']]`).
- The worker: `eval-worker.test.ts` stubs `postMessage` and `addEventListener` and checks the
  messages it posts, the host's included.

## DOM tests

A file starting `// @vitest-environment happy-dom` builds the renderer classes on a simulated DOM:
`tabs.test.ts` (TabStrip, sessions restored), `sheet-console.test.ts`, `autocomplete.test.ts`,
`renderer.test.ts` (the entry, imported afresh per test: launch, autosave, shortcuts). Add cases
with every UI change.

- `test-ui.ts` drives them as the user does: `sheet()` is the active console's `ConsoleDriver`
  (`enter`, `type`, `press`, `lines`, `lineElements`, `waitForLines`, `suggestions`,
  `inputHighlight`), plus `tabTitles`, `activeTitle`, `clickTab`, and `highlights(element)` (its
  highlighted tokens as `kind:text`).
- `vi.stubGlobal('Worker', InProcessWorker)` (`test-worker.ts`) runs the real `eval-worker.ts`
  in-process, asynchronously like a real worker: wait for results with `waitForLines` /
  `vi.waitFor`, or `InProcessWorker.settle()` to check nothing more arrives.
- An entry that never ends would hang the test: `InProcessWorker.hold()` makes entries seem to run
  until `release()` (for Esc, Ctrl+L mid-run).
- Stub what the preload provides (`window.app`, `window.session`).
- Avoid built-in names for variables (`n`, `s`): assigning them is an error.
- Don't press Esc to dismiss suggestions unconditionally: with an entry running, Esc stops it.

They don't cover layout, CSS, main, preload or the CSP: drive the app (see CLAUDE.md) to check how
a UI change looks and works there.

## End-to-end smoke test

`e2e/smoke.e2e.ts` covers what DOM tests can't: it launches the built app, enters entries, quits
with `exit()`, relaunches and checks the sheet is restored, with no page errors (CSP violations
included).

- `e2e/app-driver.ts`'s `App` launches Electron with `CALCZONE_USER_DATA` set to a temp folder
  (never the dev session) and drives the page over CDP with Node's `WebSocket` (`enter`,
  `enterAndWait`, `lines`, `tabTitles`, `errors`; `kill` ends only its own process tree).
- Not in `npm test` or the pre-commit hook (needs a build, opens a window for a few seconds). Run it
  after changing main, preload, the session, the CSP or the build.
- Occasionally Vitest fails to collect it (`failed to find the runner`, no tests run): not
  reproducible on demand, a rerun usually passes. Once it kept failing from Git Bash for the rest
  of a session (the committed code too) while the same command passed from PowerShell.
