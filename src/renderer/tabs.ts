import { JournalTab } from './journal-tab';
import type { SessionData, TabData } from './session';
import { SheetConsole } from './sheet-console';

// A sheet: its tab in the tab bar and its panel holding the console.
export class Tab {
  readonly element = document.createElement('div');
  readonly panel = document.createElement('section');
  readonly console: SheetConsole;
  readonly number: number;
  private readonly titleButton = document.createElement('button');
  private readonly closeButton = document.createElement('button');
  private readonly defaultTitle: string;
  private title = ''; // set by the sheet; '' for the default title

  // `number` is the sheet's number for its default title ("Sheet 2") and element ids.
  // `onChange` is called when anything snapshot() returns may have changed. `saved`: the sheet
  // from a saved session.
  constructor(number: number, actions: { activate(): void; close(): void; onChange(): void }, saved?: TabData) {
    const id = `sheet-${number}`;
    this.number = number;
    this.defaultTitle = `Sheet ${number}`;

    this.element.className = 'tab';
    this.titleButton.className = 'tab-title';
    this.titleButton.setAttribute('role', 'tab');
    this.titleButton.setAttribute('aria-controls', id);
    this.closeButton.className = 'tab-close';
    this.closeButton.textContent = '×';
    this.closeButton.title = 'Close tab (Ctrl+W)';
    this.element.append(this.titleButton, this.closeButton);
    this.showTitle(saved?.title ?? '');

    this.panel.className = 'tab-panel';
    this.panel.id = id;
    this.panel.setAttribute('role', 'tabpanel');
    this.console = new SheetConsole(
      id,
      {
        setTitle: (title) => {
          this.showTitle(title);
          actions.onChange();
        },
        onChange: actions.onChange,
      },
      saved?.console,
    );
    this.panel.append(this.console.element);

    this.titleButton.addEventListener('click', actions.activate);
    this.closeButton.addEventListener('click', actions.close);
  }

  setActive(active: boolean): void {
    this.element.classList.toggle('active', active);
    this.titleButton.setAttribute('aria-selected', String(active));
    this.panel.hidden = !active;
    if (active) this.console.focus();
  }

  snapshot(): TabData {
    return { number: this.number, title: this.title, console: this.console.snapshot() };
  }

  dispose(): void {
    this.element.remove();
    this.panel.remove();
    this.console.dispose();
  }

  // An empty title (e.g. `title('')` in the sheet) shows the default one.
  private showTitle(title: string): void {
    this.title = title;
    const shown = title || this.defaultTitle;
    this.titleButton.textContent = shown;
    this.closeButton.setAttribute('aria-label', `Close ${shown}`);
  }
}

// The open sheets: tab buttons in `bar`, their panels in `panels`, after the always-open
// journal tab and before the new-sheet button. One tab is always active, and the last remaining
// sheet can't be closed.
export class TabStrip {
  private readonly bar: HTMLElement;
  private readonly panels: HTMLElement;
  private readonly onChange: () => void;
  private readonly journal: JournalTab;
  private readonly newButton = document.createElement('button'); // after the last sheet
  private readonly tabs: Tab[] = []; // the sheets
  private active: Tab | JournalTab | undefined;
  private lastSheet: Tab | undefined; // the active sheet, or the last one active; saved as active
  private opened = 0; // numbers sheets; never reused

  // `onChange` is called when anything snapshot() returns may have changed.
  constructor(bar: HTMLElement, panels: HTMLElement, onChange: () => void) {
    this.bar = bar;
    this.panels = panels;
    this.onChange = onChange;
    this.journal = new JournalTab(() => this.activate(this.journal));
    this.journal.setActive(false);
    this.newButton.className = 'tab-new';
    this.newButton.textContent = '+';
    this.newButton.title = 'New sheet (Ctrl+T)';
    this.newButton.setAttribute('aria-label', 'New sheet');
    this.newButton.addEventListener('click', () => this.open());
    bar.append(this.journal.element, this.newButton);
    panels.append(this.journal.panel);
  }

  open(): void {
    this.activate(this.add(++this.opened));
  }

  // Opens the sheets of a saved session. Call on an empty strip, in place of open().
  restore(session: SessionData): void {
    this.opened = session.opened;
    const tabs = session.tabs.map((saved) => this.add(saved.number, saved));
    this.activate(tabs[session.active]);
  }

  // Closes sheet `tab` (the active one by default) and activates its neighbor. The journal
  // can't be closed.
  close(tab = this.active): void {
    if (!(tab instanceof Tab) || this.tabs.length === 1) return;
    const index = this.tabs.indexOf(tab);
    this.tabs.splice(index, 1);
    tab.dispose();
    const neighbor = this.tabs[Math.min(index, this.tabs.length - 1)];
    if (tab === this.lastSheet) this.lastSheet = neighbor;
    if (tab === this.active) this.activate(neighbor);
    this.updateClosable();
    this.onChange();
  }

  activate(tab: Tab | JournalTab): void {
    this.active = tab;
    if (tab instanceof Tab) this.lastSheet = tab;
    this.journal.setActive(tab === this.journal);
    for (const t of this.tabs) t.setActive(t === tab);
    this.onChange();
  }

  // Activates the tab `step` places after the active one, wrapping around. The journal is first.
  cycle(step: number): void {
    if (!this.active) return;
    const all = [this.journal, ...this.tabs];
    const index = all.indexOf(this.active);
    this.activate(all[(index + step + all.length) % all.length]);
  }

  snapshot(): SessionData {
    return {
      version: 1,
      opened: this.opened,
      active: this.lastSheet ? this.tabs.indexOf(this.lastSheet) : 0,
      tabs: this.tabs.map((tab) => tab.snapshot()),
    };
  }

  private add(number: number, saved?: TabData): Tab {
    const tab: Tab = new Tab(
      number,
      {
        activate: () => this.activate(tab),
        close: () => this.close(tab),
        onChange: this.onChange,
      },
      saved,
    );
    this.tabs.push(tab);
    this.newButton.before(tab.element);
    this.panels.append(tab.panel);
    this.updateClosable();
    return tab;
  }

  // Hides the close buttons while only one tab is open.
  private updateClosable(): void {
    this.bar.classList.toggle('single', this.tabs.length === 1);
  }
}
