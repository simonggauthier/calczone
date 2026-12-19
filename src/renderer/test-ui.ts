// Test helpers for UI tests (happy-dom): the page's tabs and a sheet's console, driven and read as
// the user does.

import { expect, vi } from 'vitest';
import type { SyncApi, SyncStatus } from '../shared/api';
import { InProcessWorker } from './test-worker';

// The elements renderer.ts expects, empty.
export function resetPage(): { bar: HTMLElement; panels: HTMLElement } {
  document.body.innerHTML = '<header id="top-bar"><nav id="tab-bar" role="tablist"></nav></header><div id="tab-panels"></div>';
  return { bar: document.getElementById('tab-bar')!, panels: document.getElementById('tab-panels')! };
}

// The tab titles, the journal's first.
export function tabTitles(): string[] {
  return [...document.querySelectorAll('.tab-title')].map((title) => title.textContent);
}

export function activeTitle(): string | null {
  const active = document.querySelectorAll('.tab.active .tab-title');
  expect(active).toHaveLength(1);
  return active[0].textContent;
}

// Clicks the tab titled `title`, or its close button.
export function clickTab(title: string, part: 'title' | 'close' = 'title'): void {
  const tab = [...document.querySelectorAll('.tab')].find((t) => t.querySelector('.tab-title')!.textContent === title);
  if (!tab) throw new Error(`No tab titled ${title}`);
  (tab.querySelector(`.tab-${part}`) as HTMLElement).click();
}

// The syntax-highlighted tokens in `element`, as `kind:text`, `!` after a flagged one. Plain
// punctuation and whitespace aren't in spans, so they're left out.
export function highlights(element: Element): string[] {
  return [...element.querySelectorAll('[class^="hl-"]')].map((span) => {
    const flagged = span.classList.contains('hl-error') ? '!' : '';
    return `${span.classList[0].slice('hl-'.length)}:${span.textContent}${flagged}`;
  });
}

// The console shown: the active sheet's.
export function sheet(): ConsoleDriver {
  const panels = document.querySelectorAll('.tab-panel:not([hidden])');
  expect(panels).toHaveLength(1);
  return new ConsoleDriver(panels[0]);
}

export class ConsoleDriver {
  readonly root: Element;

  constructor(root: Element) {
    this.root = root;
  }

  get input(): HTMLTextAreaElement {
    return this.root.querySelector('.console-input')!;
  }

  // The input's highlighted copy, under it.
  get inputHighlight(): Element {
    return this.root.querySelector('.console-input-highlight')!;
  }

  // The output log's lines, as elements.
  lineElements(): Element[] {
    return [...this.root.querySelectorAll('.console-line')];
  }

  // Types `text` at the caret, in place of the selection, as one input event.
  type(text: string): void {
    const { input } = this;
    input.setRangeText(text, input.selectionStart, input.selectionEnd, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // Types an entry and presses Enter.
  enter(code: string): void {
    this.type(code);
    this.press('Enter');
  }

  // A key press on the input (keydown, then keyup), returning the keydown: `defaultPrevented`
  // tells whether the console acted on it.
  press(key: string, modifiers: KeyboardEventInit = {}): KeyboardEvent {
    const init = { key, bubbles: true, cancelable: true, ...modifiers };
    const keydown = new KeyboardEvent('keydown', init);
    this.input.dispatchEvent(keydown);
    this.input.dispatchEvent(new KeyboardEvent('keyup', init));
    return keydown;
  }

  // The output log, line by line.
  lines(): string[] {
    return [...this.root.querySelectorAll('.console-line')].map((line) => line.textContent);
  }

  // The output log once it has `count` lines (results arrive asynchronously).
  async waitForLines(count: number): Promise<string[]> {
    await vi.waitFor(() => expect(this.lines()).toHaveLength(count));
    return this.lines();
  }

  // The output log once the worker has nothing left to answer.
  async settledLines(): Promise<string[]> {
    await InProcessWorker.settle();
    return this.lines();
  }

  // The suggestions shown, or [] if hidden; the selected one is starred.
  suggestions(): string[] {
    const list = this.root.querySelector('.console-suggestions') as HTMLElement;
    if (list.hidden) return [];
    return [...list.children].map((item) => (item.getAttribute('aria-selected') === 'true' ? '*' : '') + item.textContent);
  }

  get running(): boolean {
    return this.root.querySelector('.console')!.classList.contains('running');
  }
}

// Stands in for window.sync (main's SessionSync): requests are vi.fn()s, resolved by default;
// status() and the listeners follow `emit`.
export class FakeSync implements SyncApi {
  current: SyncStatus = { state: 'off' };
  private readonly statusListeners = new Set<(status: SyncStatus) => void>();
  private readonly openListeners = new Set<() => void>();

  status = vi.fn(async () => this.current);
  connect = vi.fn(async (_server: string, _code: string, _deviceName: string) => {});
  pair = vi.fn(async (_server: string, _user: string, _secret: string) => {});
  createPairingCode = vi.fn(async () => ({ code: 'ABCDE-FGHJK', expiresAt: Date.UTC(2026, 0, 1, 12, 30) }));
  disconnect = vi.fn(async () => {});

  onStatus(listener: (status: SyncStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  onOpen(listener: () => void): () => void {
    this.openListeners.add(listener);
    return () => this.openListeners.delete(listener);
  }

  // Main sends a status.
  emit(status: SyncStatus): void {
    this.current = status;
    for (const listener of this.statusListeners) listener(status);
  }

  // File > Sync… was chosen.
  open(): void {
    for (const listener of this.openListeners) listener();
  }
}
