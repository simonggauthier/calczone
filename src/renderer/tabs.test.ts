// @vitest-environment happy-dom
// The tab strip: the journal tab and the sheets, opening, closing and switching them, and each
// sheet saved and restored, with the real worker running in-process.

import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { LANGUAGE_VERSION } from '../language/version';
import type { SessionData } from './session';
import { TabStrip } from './tabs';
import { activeTitle, clickTab, resetPage, sheet, tabTitles } from './test-ui';
import { InProcessWorker } from './test-worker';

let strip: TabStrip;
let onChange: Mock<() => void>;

// A strip on an empty page, with nothing open yet.
function newStrip(): TabStrip {
  const { bar, panels } = resetPage();
  onChange = vi.fn();
  return new TabStrip(bar, panels, onChange);
}

beforeEach(() => {
  vi.stubGlobal('Worker', InProcessWorker);
  window.app = { quit: vi.fn(async () => {}) };
  strip = newStrip();
  strip.open();
});

describe('TabStrip', () => {
  it('starts with the journal, then a sheet, active, then the new-sheet button', () => {
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1']);
    expect(activeTitle()).toBe('Sheet 1');
    expect(document.getElementById('tab-bar')!.lastElementChild!.className).toBe('tab-new');
    expect(document.activeElement).toBe(sheet().input);
  });

  it('shows only the active tab\'s panel', () => {
    strip.open();
    expect(document.querySelectorAll('.tab-panel:not([hidden])')).toHaveLength(1);
    expect(sheet().root.id).toBe('sheet-2');
    clickTab('⭐ Journal');
    expect(sheet().root.id).toBe('journal');
    expect(document.querySelector('.journal h2')!.textContent).toBe('Next');
    expect(document.activeElement).toBe(sheet().root);
  });

  it('opens sheets numbered on, never reusing a number', () => {
    strip.open();
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1', 'Sheet 2']);
    expect(activeTitle()).toBe('Sheet 2');
    strip.close();
    (document.querySelector('.tab-new') as HTMLElement).click();
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1', 'Sheet 3']);
    expect(activeTitle()).toBe('Sheet 3');
  });

  it('activates a tab when clicked', () => {
    strip.open();
    clickTab('Sheet 1');
    expect(activeTitle()).toBe('Sheet 1');
    expect(document.activeElement).toBe(sheet().input);
  });

  it('activates the next sheet when closing the active one, or the previous one if it was last', () => {
    strip.open();
    strip.open();
    clickTab('Sheet 2');
    clickTab('Sheet 2', 'close');
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1', 'Sheet 3']);
    expect(activeTitle()).toBe('Sheet 3');
    strip.close();
    expect(activeTitle()).toBe('Sheet 1');
  });

  it('keeps the active tab when closing another one', () => {
    strip.open();
    clickTab('Sheet 1', 'close');
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 2']);
    expect(activeTitle()).toBe('Sheet 2');
  });

  it("can't close the last sheet, and hides close buttons while there's one", () => {
    const bar = document.getElementById('tab-bar')!;
    expect(bar.classList).toContain('single');
    strip.close();
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1']);
    strip.open();
    expect(bar.classList).not.toContain('single');
    strip.close();
    expect(bar.classList).toContain('single');
  });

  it("can't close the journal", () => {
    strip.open();
    clickTab('⭐ Journal');
    strip.close();
    expect(tabTitles()).toEqual(['⭐ Journal', 'Sheet 1', 'Sheet 2']);
    expect(activeTitle()).toBe('⭐ Journal');
  });

  it('cycles through the tabs, the journal included, wrapping around', () => {
    strip.open();
    strip.cycle(1);
    expect(activeTitle()).toBe('⭐ Journal');
    strip.cycle(1);
    expect(activeTitle()).toBe('Sheet 1');
    strip.cycle(-1);
    strip.cycle(-1);
    expect(activeTitle()).toBe('Sheet 2');
  });

  it('tells the session when a tab opens, closes or changes', () => {
    onChange.mockClear();
    strip.open();
    expect(onChange).toHaveBeenCalled();
    onChange.mockClear();
    strip.cycle(1);
    expect(onChange).toHaveBeenCalled();
    onChange.mockClear();
    strip.close(); // the journal: nothing happens
    expect(onChange).not.toHaveBeenCalled();
    strip.cycle(1);
    onChange.mockClear();
    strip.close();
    expect(onChange).toHaveBeenCalled();
  });

  it('gives each sheet its own results, functions and title', async () => {
    sheet().enter('sq(x: number) -> number = pow(x, 2)');
    await sheet().waitForLines(2);
    sheet().enter('title("Squares")');
    await sheet().waitForLines(4);
    strip.open();
    sheet().enter('l1');
    expect(await sheet().waitForLines(2)).toEqual(['l1', 'l1 ← ReferenceError: l1 is not defined']);
    sheet().enter('sq(2)');
    expect((await sheet().waitForLines(4))[3]).toBe('l2 ← ReferenceError: sq is not defined');
    expect(tabTitles()).toEqual(['⭐ Journal', 'Squares', 'Sheet 2']);
  });
});

describe('saving and restoring sheets', () => {
  it('restores what snapshot() saved, without evaluating anything again', async () => {
    sheet().enter('k = 3');
    await sheet().waitForLines(2);
    sheet().enter('sq(x: number) -> number = pow(x, 2)');
    await sheet().waitForLines(4);
    sheet().enter('title("Squares")');
    await sheet().waitForLines(6);
    sheet().type('sq(');
    strip.open();
    strip.open();
    strip.close();
    clickTab('Squares');
    clickTab('⭐ Journal'); // the last sheet active is saved as active
    await InProcessWorker.settle();
    const saved = strip.snapshot();
    expect(saved).toMatchObject({ version: 1, opened: 3, active: 0 });
    expect(saved.tabs.map((tab) => tab.number)).toEqual([1, 2]);
    expect(saved.tabs[0]).toMatchObject({
      title: 'Squares',
      console: {
        draft: 'sq(',
        history: ['k = 3', 'sq(x: number) -> number = pow(x, 2)', 'title("Squares")'],
        nextLabel: 4,
        interpreter: { language: LANGUAGE_VERSION, functions: ['sq(x: number) -> number = pow(x, 2)'], variables: [{ name: 'k', value: '3' }] },
      },
    });

    strip = newStrip();
    strip.restore(JSON.parse(JSON.stringify(saved)) as SessionData);
    expect(tabTitles()).toEqual(['⭐ Journal', 'Squares', 'Sheet 2']);
    expect(activeTitle()).toBe('Squares');
    const restored = sheet();
    expect(restored.lines()).toEqual([
      'k = 3',
      'l1 ← 3',
      'sq(x: number) -> number = pow(x, 2)',
      'l2 ← <user function sq(x: number) -> number = pow(x, 2)>',
      'title("Squares")',
      'l3 ← "Squares"',
    ]);
    expect(restored.input.value).toBe('sq(');
    restored.press('ArrowUp');
    expect(restored.input.value).toBe('title("Squares")');

    restored.input.value = '';
    restored.enter('sq(k) + l1');
    expect((await restored.waitForLines(8)).slice(6)).toEqual(['sq(k) + l1', 'l4 ← 12']);
    strip.open();
    expect(tabTitles()).toEqual(['⭐ Journal', 'Squares', 'Sheet 2', 'Sheet 4']);
  });

  it('saves the upgraded state of a sheet from an older language version', async () => {
    strip = newStrip();
    strip.restore({
      version: 1,
      opened: 1,
      active: 0,
      tabs: [
        {
          number: 1,
          title: '',
          console: {
            draft: '',
            history: [],
            output: [],
            nextLabel: 1,
            // Version 1: `len` wasn't a built-in yet, and functions declared no types.
            interpreter: { results: [], functions: ['len(x) = x', 'g(x) = x'] },
          },
        },
      ],
    });
    await vi.waitFor(() => expect(strip.snapshot().tabs[0].console.interpreter.language).toBe(LANGUAGE_VERSION));
    expect(onChange).toHaveBeenCalled();
    expect(strip.snapshot().tabs[0].console.interpreter.functions).toEqual([]);
  });
});
