import journalData from '../../docs/dev-journal.yml';

// The dev journal: next features and wishes, from docs/dev-journal.yml (parsed at build time).
export type Journal = JournalSection[];

export interface JournalSection {
  section: string;
  items: JournalItem[];
}

export interface JournalItem {
  id: number; // unique across the journal, shown as #12
  title: string;
  notes?: string;
  done?: boolean;
  tasks?: JournalItem[]; // the item broken down into smaller items, ids unique with all others
}

// The always-open, read-only tab listing the dev journal. It isn't a sheet: it can't be closed
// and isn't saved with the session.
export class JournalTab {
  readonly element = document.createElement('div');
  readonly panel = document.createElement('section');
  private readonly titleButton = document.createElement('button');

  constructor(activate: () => void) {
    this.element.className = 'tab';
    this.titleButton.className = 'tab-title';
    this.titleButton.textContent = '⭐ Journal';
    this.titleButton.setAttribute('role', 'tab');
    this.titleButton.setAttribute('aria-controls', 'journal');
    this.element.append(this.titleButton);

    this.panel.className = 'tab-panel journal';
    this.panel.id = 'journal';
    this.panel.setAttribute('role', 'tabpanel');
    this.panel.tabIndex = -1; // focused when active, so the keyboard scrolls it
    this.render(parseJournal(journalData));

    this.titleButton.addEventListener('click', activate);
  }

  setActive(active: boolean): void {
    this.element.classList.toggle('active', active);
    this.titleButton.setAttribute('aria-selected', String(active));
    this.panel.hidden = !active;
    if (active) this.panel.focus();
  }

  private render(journal: Journal | undefined): void {
    if (!journal) {
      const error = document.createElement('p');
      error.className = 'journal-error';
      error.textContent = "docs/dev-journal.yml isn't a valid journal (or two items share an id).";
      this.panel.append(error);
      return;
    }
    for (const { section, items } of journal) {
      const heading = document.createElement('h2');
      heading.textContent = section;
      const list = document.createElement('ul');
      list.append(...items.map(renderItem));
      this.panel.append(heading, list);
    }
  }
}

function renderItem(item: JournalItem): HTMLLIElement {
  const li = document.createElement('li');
  li.classList.toggle('done', item.done === true);
  const marker = document.createElement('span');
  marker.className = 'journal-marker';
  marker.textContent = item.done ? '☑' : '☐';
  const id = document.createElement('span');
  id.className = 'journal-id';
  id.textContent = `#${item.id}`;
  const title = document.createElement('span');
  title.className = 'journal-title';
  title.textContent = item.title;
  li.append(marker, id, title);
  if (item.tasks?.length) {
    const progress = document.createElement('span');
    progress.className = 'journal-progress';
    progress.textContent = `${item.tasks.filter((task) => task.done).length}/${item.tasks.length}`;
    li.append(progress);
  }
  if (item.notes) {
    const notes = document.createElement('p');
    notes.className = 'journal-notes';
    notes.textContent = item.notes.trimEnd();
    li.append(notes);
  }
  if (item.tasks?.length) {
    const tasks = document.createElement('ul');
    tasks.className = 'journal-tasks';
    tasks.append(...item.tasks.map(renderItem));
    li.append(tasks);
  }
  return li;
}

// The journal, or undefined if the YAML doesn't have the journal's shape or reuses an id
// (tasks included).
export function parseJournal(data: unknown): Journal | undefined {
  if (!Array.isArray(data) || !data.every(isSection)) return undefined;
  const ids = data.flatMap(({ items }) => items.flatMap(itemIds));
  return new Set(ids).size === ids.length ? data : undefined;
}

function itemIds(item: JournalItem): number[] {
  return [item.id, ...(item.tasks ?? []).flatMap(itemIds)];
}

type Fields = Record<string, unknown>;

function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null;
}

function isSection(data: unknown): data is JournalSection {
  return isObject(data) && typeof data.section === 'string' && Array.isArray(data.items) && data.items.every(isItem);
}

function isItem(data: unknown): data is JournalItem {
  return (
    isObject(data) &&
    Number.isInteger(data.id) &&
    typeof data.title === 'string' &&
    (data.notes === undefined || typeof data.notes === 'string') &&
    (data.done === undefined || typeof data.done === 'boolean') &&
    (data.tasks === undefined || (Array.isArray(data.tasks) && data.tasks.every(isItem)))
  );
}
