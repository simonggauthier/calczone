// @vitest-environment happy-dom
// UI tests: the tab strip and its sheets in a simulated DOM, the real worker running in-process.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TabStrip } from './tabs';
import { InProcessWorker } from './test-worker';

let strip: TabStrip;

beforeEach(() => {
  vi.stubGlobal('Worker', InProcessWorker);
  window.app = { quit: vi.fn(async () => {}) };
  document.body.innerHTML = '<nav id="tab-bar"></nav><div id="tab-panels"></div>';
  strip = new TabStrip(document.getElementById('tab-bar')!, document.getElementById('tab-panels')!, () => {});
  strip.open();
});

function input(): HTMLTextAreaElement {
  return document.querySelector('.tab-panel:not([hidden]) .console-input')!;
}

// Types `text` at the end of the active sheet's input, as one input event.
function type(text: string): void {
  const field = input();
  field.value += text;
  field.setSelectionRange(field.value.length, field.value.length);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

function press(key: string, modifiers: KeyboardEventInit = {}): void {
  input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
}

// The active sheet's output, line by line, once it has `count` lines.
async function output(count: number): Promise<string[]> {
  const lines = () => [...document.querySelectorAll('.tab-panel:not([hidden]) .console-line')].map((line) => line.textContent);
  await vi.waitFor(() => expect(lines()).toHaveLength(count));
  return lines();
}

describe('a sheet', () => {
  it('shows an entry and its result', async () => {
    type('1 + 1');
    press('Enter');
    expect(input().value).toBe('');
    expect(await output(2)).toEqual(['1 + 1', 'l1 ← 2']);

    type('l1 * 3');
    press('Enter');
    expect(await output(4)).toEqual(['1 + 1', 'l1 ← 2', 'l1 * 3', 'l2 ← 6']);
  });

  it('suggests the names the worker sends, its functions included', async () => {
    type('sq(x) = x^2');
    press('Enter');
    await output(2);
    type('s');
    const suggestions = () => [...document.querySelectorAll('.console-suggestions li')].map((item) => item.textContent);
    expect(suggestions()).toEqual(['sum(...values)', 'sq(x)']);
    press('ArrowDown');
    press('Tab');
    expect(input().value).toBe('sq(');
  });

  it('renames its tab from title()', async () => {
    type('title("Budget")');
    press('Enter');
    await output(2);
    expect(document.querySelector('.tab.active .tab-title')!.textContent).toBe('Budget');
  });

  it('keeps its own results', async () => {
    type('5');
    press('Enter');
    await output(2);
    strip.open();
    type('l1');
    press('Enter');
    expect(await output(2)).toEqual(['l1', 'l1 ← ReferenceError: l1 is not defined']);
  });
});
