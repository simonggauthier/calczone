import { SheetConsole } from './sheet-console';

// A sheet: its tab in the tab bar and its panel holding the console.
export class Tab {
  readonly element = document.createElement('div');
  readonly panel = document.createElement('section');
  readonly console: SheetConsole;
  private readonly titleButton = document.createElement('button');
  private readonly closeButton = document.createElement('button');
  private readonly defaultTitle: string;

  // `number` is the sheet's number for its default title ("Sheet 2") and element ids.
  constructor(number: number, actions: { activate(): void; close(): void }) {
    const id = `sheet-${number}`;
    this.defaultTitle = `Sheet ${number}`;

    this.element.className = 'tab';
    this.titleButton.className = 'tab-title';
    this.titleButton.setAttribute('role', 'tab');
    this.titleButton.setAttribute('aria-controls', id);
    this.closeButton.className = 'tab-close';
    this.closeButton.textContent = '×';
    this.closeButton.title = 'Close tab (Ctrl+W)';
    this.element.append(this.titleButton, this.closeButton);
    this.setTitle('');

    this.panel.className = 'tab-panel';
    this.panel.id = id;
    this.panel.setAttribute('role', 'tabpanel');
    this.console = new SheetConsole(id, (title) => this.setTitle(title));
    this.panel.append(this.console.element);

    this.titleButton.addEventListener('click', actions.activate);
    this.closeButton.addEventListener('click', actions.close);
  }

  // An empty title (e.g. `title('')` in the sheet) restores the default one.
  setTitle(title: string): void {
    title ||= this.defaultTitle;
    this.titleButton.textContent = title;
    this.closeButton.setAttribute('aria-label', `Close ${title}`);
  }

  setActive(active: boolean): void {
    this.element.classList.toggle('active', active);
    this.titleButton.setAttribute('aria-selected', String(active));
    this.panel.hidden = !active;
    if (active) this.console.focus();
  }

  dispose(): void {
    this.element.remove();
    this.panel.remove();
    this.console.dispose();
  }
}

// The open sheets: tab buttons in `bar`, their panels in `panels`. One is always active, and
// the last remaining one can't be closed.
export class TabStrip {
  private readonly bar: HTMLElement;
  private readonly panels: HTMLElement;
  private readonly tabs: Tab[] = [];
  private active: Tab | undefined;
  private opened = 0; // numbers sheets; never reused

  constructor(bar: HTMLElement, panels: HTMLElement) {
    this.bar = bar;
    this.panels = panels;
  }

  open(): void {
    const tab: Tab = new Tab(++this.opened, {
      activate: () => this.activate(tab),
      close: () => this.close(tab),
    });
    this.tabs.push(tab);
    this.bar.append(tab.element);
    this.panels.append(tab.panel);
    this.activate(tab);
    this.updateClosable();
  }

  // Closes `tab` (the active one by default) and activates its neighbor.
  close(tab = this.active): void {
    if (!tab || this.tabs.length === 1) return;
    const index = this.tabs.indexOf(tab);
    this.tabs.splice(index, 1);
    tab.dispose();
    if (tab === this.active) this.activate(this.tabs[Math.min(index, this.tabs.length - 1)]);
    this.updateClosable();
  }

  activate(tab: Tab): void {
    this.active = tab;
    for (const t of this.tabs) t.setActive(t === tab);
  }

  // Activates the tab `step` places after the active one, wrapping around.
  cycle(step: number): void {
    if (!this.active) return;
    const index = this.tabs.indexOf(this.active);
    this.activate(this.tabs[(index + step + this.tabs.length) % this.tabs.length]);
  }

  // Hides the close buttons while only one tab is open.
  private updateClosable(): void {
    this.bar.classList.toggle('single', this.tabs.length === 1);
  }
}
