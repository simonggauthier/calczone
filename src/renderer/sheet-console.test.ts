// @vitest-environment happy-dom
// A sheet's console: entries, keys, history, suggestions, and stopping or clearing entries, with
// the real worker running in-process.

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { TabStrip } from './tabs';
import { FakeSync, highlights, resetPage, sheet, type ConsoleDriver } from './test-ui';
import { InProcessWorker } from './test-worker';

let console_: ConsoleDriver;
let onChange: Mock<() => void>;

beforeEach(() => {
  vi.stubGlobal('Worker', InProcessWorker);
  window.app = { quit: vi.fn(async () => {}) };
  const { bar, panels } = resetPage();
  onChange = vi.fn();
  new TabStrip(bar, panels, onChange).open();
  console_ = sheet();
});

afterEach(() => InProcessWorker.release());

describe('entries', () => {
  it('shows an entry, then its result as l<n>', async () => {
    console_.enter('1 + 1');
    expect(console_.input.value).toBe('');
    expect(console_.lines()).toEqual(['1 + 1']);
    expect(await console_.waitForLines(2)).toEqual(['1 + 1', 'l1 ← 2']);

    console_.enter('l1 * 3');
    expect(await console_.waitForLines(4)).toEqual(['1 + 1', 'l1 ← 2', 'l1 * 3', 'l2 ← 6']);
  });

  it('shows an error in error style', async () => {
    console_.enter('1 +');
    expect(await console_.waitForLines(2)).toEqual(['1 +', 'l1 ← SyntaxError: Unexpected end of input']);
    const [entry, result] = console_.root.querySelectorAll('.console-line');
    expect(entry.classList).toContain('console-entry');
    expect(result.classList).toContain('console-error');
    expect(result.querySelector('.console-label')!.textContent).toBe('l1 ← ');
  });

  it('ignores an empty entry', async () => {
    console_.enter('  ');
    expect(await console_.settledLines()).toEqual([]);
    expect(console_.input.value).toBe('  ');
  });

  it('inserts a newline on Shift+Enter rather than evaluating', () => {
    console_.type('1 +');
    expect(console_.press('Enter', { shiftKey: true }).defaultPrevented).toBe(false);
    expect(console_.lines()).toEqual([]);
  });

  it('shows the prompt as running until the result arrives', async () => {
    const prompt = console_.root.querySelector('.console-prompt')!;
    expect(prompt.textContent).toBe('›');
    InProcessWorker.hold();
    console_.enter('2');
    expect(console_.running).toBe(true);
    expect(prompt.textContent).toBe('…');
    InProcessWorker.release();
    await console_.waitForLines(2);
    expect(console_.running).toBe(false);
    expect(prompt.textContent).toBe('›');
  });

  it('tells the session about every change', async () => {
    onChange.mockClear();
    console_.type('1');
    expect(onChange).toHaveBeenCalledTimes(1);
    console_.press('Enter');
    expect(onChange).toHaveBeenCalledTimes(2);
    await console_.waitForLines(2);
    expect(onChange.mock.calls.length).toBeGreaterThan(2); // the result and the new state
  });

  it('focuses the input when the console is clicked', () => {
    console_.input.blur();
    (console_.root.querySelector('.console-output') as HTMLElement).click();
    expect(document.activeElement).toBe(console_.input);
  });
});

describe('history', () => {
  it('walks back and forth through past entries with Up/Down, keeping the draft', async () => {
    console_.enter('a = 1');
    console_.enter('a + 1');
    console_.enter('a + 1'); // a repeat isn't kept twice
    await console_.waitForLines(6);
    console_.type('dra');

    console_.press('ArrowUp');
    expect(console_.input.value).toBe('a + 1');
    expect(console_.input.selectionStart).toBe(5);
    console_.press('ArrowUp');
    expect(console_.input.value).toBe('a = 1');
    expect(console_.press('ArrowUp').defaultPrevented).toBe(true);
    expect(console_.input.value).toBe('a = 1');

    console_.press('ArrowDown');
    expect(console_.input.value).toBe('a + 1');
    console_.press('ArrowDown');
    expect(console_.input.value).toBe('dra');
  });

  it('leaves Up/Down to the textarea away from the first/last line', async () => {
    console_.enter('1');
    await console_.waitForLines(2);
    console_.type('2 +\n3');
    expect(console_.press('ArrowUp').defaultPrevented).toBe(false);
    console_.input.setSelectionRange(0, 0);
    expect(console_.press('ArrowDown').defaultPrevented).toBe(false);
    expect(console_.press('ArrowUp').defaultPrevented).toBe(true);
    expect(console_.input.value).toBe('1');
  });
});

describe('suggestions', () => {
  it('take Up/Down and Tab while shown', async () => {
    console_.enter('sq(x: number) -> number = pow(x, 2)');
    await console_.waitForLines(2);

    console_.type('s'); // a built-in itself: first
    expect(console_.suggestions()).toEqual(['*s(number)', 'sum(...values)', 'sqrt(x)', 'sign(x)', 'sin(x)', 'sq(x: number)']);
    console_.press('ArrowDown');
    console_.press('ArrowDown');
    console_.press('Tab');
    expect(console_.input.value).toBe('sqrt(');

    console_.input.value = '';
    console_.type('s');
    console_.press('ArrowUp');
    console_.press('ArrowUp');
    console_.press('Tab');
    expect(console_.input.value).toBe('sin(');
    expect(console_.lines()).toHaveLength(2);
  });

  it('take Enter when it completes the word typed', async () => {
    await InProcessWorker.settle(); // the worker has sent the names
    console_.type('1 + su');
    expect(console_.press('Enter').defaultPrevented).toBe(true);
    expect(console_.input.value).toBe('1 + sum(');
    expect(console_.lines()).toEqual([]);

    console_.input.value = '';
    console_.type('a');
    console_.press('ArrowDown');
    console_.press('Enter');
    expect(console_.input.value).toBe('abs(');
    expect(await console_.settledLines()).toEqual([]);
  });

  it("don't take Enter on the word itself: it evaluates, and hides them", async () => {
    console_.enter('a = 2');
    await console_.waitForLines(2);
    console_.type('3 * a');
    expect(console_.suggestions()).toEqual([
      '*a', 'avg(...values)', 'abs(x)', 'asin(x)', 'acos(x)', 'atan(x)', 'atan2(y, x)', 'at(list, index)',
    ]);
    console_.press('Enter');
    expect(console_.suggestions()).toEqual([]);
    expect(console_.input.value).toBe('');
    expect((await console_.waitForLines(4)).slice(2)).toEqual(['3 * a', 'l2 ← 6']);

    console_.enter('av(x: any) -> any = x'); // a function: Enter doesn't add "("
    await console_.waitForLines(6);
    console_.type('g = av');
    expect(console_.suggestions()).toEqual(['*av(x: any)', 'avg(...values)']);
    console_.press('Enter');
    expect((await console_.waitForLines(8)).slice(6)).toEqual(['g = av', 'l4 ← <user function av(x: any) -> any = x>']);
  });

  it("don't show for the word alone", async () => {
    console_.enter('total = 3');
    await console_.waitForLines(2);
    console_.type('total');
    expect(console_.suggestions()).toEqual([]);
    expect(console_.press('ArrowUp').defaultPrevented).toBe(true); // the history's
    expect(console_.input.value).toBe('total = 3');
  });

  it('include variables, and not what clear() deleted', async () => {
    console_.enter('total = 3');
    await console_.waitForLines(2);
    console_.type('to');
    expect(console_.suggestions()).toEqual(['*total']);
    console_.press('Tab');
    expect(console_.input.value).toBe('total');

    console_.input.value = '';
    console_.enter('clear()');
    await console_.settledLines();
    console_.type('to');
    expect(console_.suggestions()).toEqual([]);
  });

  it('Esc hides them', () => {
    console_.type('su');
    console_.press('Escape');
    expect(console_.suggestions()).toEqual([]);
  });
});

describe('syntax highlighting', () => {
  it('highlights the input as it is typed, flagging only what typing more cannot fix', () => {
    console_.type('sum(1, "a');
    expect(highlights(console_.inputHighlight)).toEqual(['call:sum', 'number:1', 'string:"a']);
    console_.type('") ) #');
    expect(highlights(console_.inputHighlight)).toEqual([
      'call:sum', 'number:1', 'string:"a"', 'punctuation:)!', 'punctuation:#!',
    ]);
    // The copy holds the same text, plus a space giving a final empty line its height.
    expect(console_.inputHighlight.textContent).toBe(`${console_.input.value} `);
  });

  it('follows the input when its text changes without typing', async () => {
    console_.enter('total = 3');
    await console_.waitForLines(2);
    expect(console_.inputHighlight.textContent).toBe(' '); // cleared on Enter

    console_.press('ArrowUp'); // the history
    expect(highlights(console_.inputHighlight)).toEqual(['name:total', 'number:3']);

    console_.input.value = '';
    console_.type('su');
    onChange.mockClear();
    console_.press('Tab'); // a suggestion
    expect(highlights(console_.inputHighlight)).toEqual(['call:sum']);
    expect(onChange).toHaveBeenCalled(); // the draft is saved too
  });

  it('highlights entries and results in the output, not errors', async () => {
    console_.enter('sq(x: number) -> number = pow(x, 2)');
    await console_.waitForLines(2);
    console_.enter('sum((1)');
    await console_.waitForLines(4);
    console_.enter('list(sq(2), "a")');
    await console_.waitForLines(6);
    const [definition, defined, unclosed, error, call, result] = console_.lineElements();
    expect(highlights(definition)).toEqual(['call:sq', 'name:x', 'type:number', 'type:number', 'call:pow', 'name:x', 'number:2']);
    expect(highlights(defined)).toEqual(['name:user', 'name:function', 'call:sq', 'name:x', 'type:number', 'type:number', 'call:pow', 'name:x', 'number:2']);
    expect(highlights(unclosed)).toEqual(['call:sum', 'punctuation:(!', 'number:1']);
    expect(highlights(error)).toEqual([]);
    expect(highlights(call)).toEqual(['call:list', 'call:sq', 'number:2', 'string:"a"']);
    expect(highlights(result)).toEqual(['call:list', 'number:4', 'string:"a"']);
    expect(result.textContent).toBe('l3 ← list(4, "a")');
  });

  it('shows very long text plain', async () => {
    console_.enter('range(10000)');
    await console_.waitForLines(2);
    expect(highlights(console_.lineElements()[1])).toEqual([]);
    expect(console_.lines()[1]).toMatch(/^l1 ← list\(0, 1, 2, .*, 9999\)$/);
  });
});

describe('stopping and clearing', () => {
  it('Esc stops a running entry, keeping functions and variables, labels counting on', async () => {
    console_.enter('k = 2');
    await console_.waitForLines(2);
    console_.enter('f(x: number) -> number = x * k');
    await console_.waitForLines(4);

    InProcessWorker.hold();
    console_.enter('f(1)');
    console_.type('av'); // a suggestion is shown: the first Esc hides it
    expect(console_.suggestions()).toEqual(['*avg(...values)']);
    console_.press('Escape');
    expect(console_.running).toBe(true);
    console_.input.value = '';
    console_.press('Escape');
    expect(console_.running).toBe(false);
    InProcessWorker.release();

    expect(await console_.settledLines()).toEqual([
      'k = 2',
      'l1 ← 2',
      'f(x: number) -> number = x * k',
      'l2 ← <user function f(x: number) -> number = x * k>',
      'f(1)',
      'Evaluation stopped. Results in this sheet were reset.',
    ]);
    console_.enter('f(5)');
    expect((await console_.waitForLines(8)).slice(6)).toEqual(['f(5)', 'l4 ← 10']);
    console_.enter('l1');
    expect((await console_.waitForLines(10)).slice(8)).toEqual(['l1', 'l5 ← ReferenceError: l1 is not defined']);
  });

  it("Esc does nothing when nothing's running", async () => {
    console_.enter('1');
    await console_.waitForLines(2);
    expect(console_.press('Escape').defaultPrevented).toBe(false);
    expect(await console_.settledLines()).toEqual(['1', 'l1 ← 1']);
  });

  it('Ctrl+L empties the output and deletes everything, restarting labels at 1', async () => {
    console_.enter('zz = 1');
    await console_.waitForLines(2);
    console_.type('dra');
    expect(console_.press('l', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(console_.lines()).toEqual([]);
    expect(console_.input.value).toBe('dra');

    console_.input.value = '';
    console_.enter('zz');
    expect(await console_.waitForLines(2)).toEqual(['zz', 'l1 ← ReferenceError: zz is not defined']);
  });

  it("Ctrl+L drops the results of entries still running", async () => {
    InProcessWorker.hold();
    console_.enter('1');
    console_.press('l', { ctrlKey: true });
    InProcessWorker.release();
    expect(await console_.settledLines()).toEqual([]);
    expect(console_.running).toBe(false);
    console_.enter('2');
    expect(await console_.waitForLines(2)).toEqual(['2', 'l1 ← 2']);
  });

  it('clear() clears the sheet as Ctrl+L does', async () => {
    console_.enter('1');
    console_.enter('clear()');
    expect(await console_.settledLines()).toEqual([]);
    console_.enter('l1');
    expect(await console_.waitForLines(2)).toEqual(['l1', 'l1 ← ReferenceError: l1 is not defined']);
  });
});

describe('built-ins that reach the UI', () => {
  it('title() renames the tab', async () => {
    console_.enter('title("Budget")');
    await console_.waitForLines(2);
    expect(document.querySelector('.tab.active .tab-title')!.textContent).toBe('Budget');
    console_.enter('title("")');
    await console_.waitForLines(4);
    expect(document.querySelector('.tab.active .tab-title')!.textContent).toBe('Sheet 1');
  });

  describe('pair()', () => {
    let sync: FakeSync;
    const token = 'a-long-admin-token-0123456789';

    beforeEach(() => {
      sync = new FakeSync();
      window.sync = sync;
    });

    it('connects to the default server, masking the secret in the entry and the history', async () => {
      console_.enter(`pair("${token}")`);
      await vi.waitFor(() => expect(console_.lines()).toContain('Connected to https://gauthier.app/calczone.'));
      expect(sync.pair).toHaveBeenCalledWith('https://gauthier.app/calczone', 'simon', token);
      expect(console_.lines()[0]).toBe('pair("…")');
      console_.press('ArrowUp');
      expect(console_.input.value).toBe('pair("…")');
      expect(console_.root.textContent).not.toContain(token);
    });

    it('says why pairing failed', async () => {
      sync.pair.mockRejectedValueOnce(new Error("Error invoking remote method 'sync:pair': Error: Already connected: disconnect first"));
      console_.enter(`pair("${token}")`);
      await vi.waitFor(() => expect(console_.lines()).toContain('Pairing failed: Already connected: disconnect first'));
    });
  });

  it('exit() quits the app', async () => {
    console_.enter('exit()');
    await vi.waitFor(() => expect(window.app.quit).toHaveBeenCalled());
  });
});
