// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import journalData from '../../docs/dev-journal.yml';
import { JournalTab, parseJournal } from './journal-tab';

describe('JournalTab', () => {
  const journal = [
    {
      section: 'Next',
      items: [
        { id: 1, title: 'Done', done: true, tasks: [{ id: 2, title: 'Done task', done: true }] },
        {
          id: 3,
          title: 'Half done',
          tasks: [
            { id: 4, title: 'Done task', done: true },
            { id: 5, title: 'Task left' },
          ],
        },
      ],
    },
    { section: 'Finished', items: [{ id: 6, title: 'Done', done: true }] },
    { section: 'Empty', items: [] },
  ];

  // A tab on an empty page, as the user sees it.
  function newTab(data: unknown): JournalTab {
    const tab = new JournalTab(() => {}, data);
    document.body.replaceChildren(tab.panel);
    return tab;
  }

  // The ids of the items shown: neither they nor an item they're a task of is hidden.
  function shownIds(tab: JournalTab): string[] {
    return [...tab.panel.querySelectorAll('li')]
      .filter((item) => !item.closest('[hidden]'))
      .map((item) => item.querySelector('.journal-id')!.textContent!);
  }

  function hideDone(tab: JournalTab): HTMLInputElement {
    return tab.panel.querySelector<HTMLInputElement>('.journal-hide-done input')!;
  }

  function allDoneNotes(tab: JournalTab): string[] {
    return [...tab.panel.querySelectorAll<HTMLElement>('.journal-all-done')]
      .filter((note) => !note.hidden)
      .map((note) => note.previousElementSibling!.previousElementSibling!.textContent!);
  }

  it("hides what's done by default, keeping the done counts", () => {
    const tab = newTab(journal);
    expect(hideDone(tab).checked).toBe(true);
    expect(shownIds(tab)).toEqual(['#3', '#5']);
    expect([...tab.panel.querySelectorAll('.journal-progress')].map((count) => count.textContent)).toEqual(['1/1', '1/2']);
  });

  it("shows what's done when unchecked, and hides it again when checked", () => {
    const tab = newTab(journal);
    hideDone(tab).click();
    expect(hideDone(tab).checked).toBe(false);
    expect(shownIds(tab)).toEqual(['#1', '#2', '#3', '#4', '#5', '#6']);
    hideDone(tab).click();
    expect(shownIds(tab)).toEqual(['#3', '#5']);
  });

  it('says a section with every item done is all done, while hiding', () => {
    const tab = newTab(journal);
    expect(allDoneNotes(tab)).toEqual(['Finished']);
    hideDone(tab).click();
    expect(allDoneNotes(tab)).toEqual([]);
  });

  it('shows an error and no checkbox for an invalid journal', () => {
    const tab = newTab([{ section: 'Next' }]);
    expect(tab.panel.querySelector('.journal-error')).not.toBeNull();
    expect(tab.panel.querySelector('.journal-hide-done')).toBeNull();
  });
});

describe('parseJournal', () => {
  it('reads docs/dev-journal.yml', () => {
    expect(parseJournal(journalData)).toBeDefined();
  });

  it('reads sections of items', () => {
    const journal = [
      { section: 'Next', items: [{ id: 1, title: 'A', notes: 'Why', done: true }] },
      { section: 'Wishes', items: [{ id: 2, title: 'B' }] },
      { section: 'Empty', items: [] },
    ];
    expect(parseJournal(journal)).toEqual(journal);
  });

  it('reads tasks, nested', () => {
    const journal = [
      {
        section: 'Next',
        items: [
          {
            id: 1,
            title: 'A',
            tasks: [
              { id: 2, title: 'A1', done: true },
              { id: 3, title: 'A2', notes: 'How', tasks: [{ id: 4, title: 'A2a' }] },
            ],
          },
        ],
      },
    ];
    expect(parseJournal(journal)).toEqual(journal);
  });

  it.each([
    ['not a list', { section: 'Next', items: [] }],
    ['a section without items', [{ section: 'Next' }]],
    ['an item without an id', [{ section: 'Next', items: [{ title: 'A' }] }]],
    ['a fractional id', [{ section: 'Next', items: [{ id: 1.5, title: 'A' }] }]],
    ['an item without a title', [{ section: 'Next', items: [{ id: 1 }] }]],
    ['notes that are not text', [{ section: 'Next', items: [{ id: 1, title: 'A', notes: ['x'] }] }]],
    ['done that is not a boolean', [{ section: 'Next', items: [{ id: 1, title: 'A', done: 'yes' }] }]],
    ['tasks that are not a list', [{ section: 'Next', items: [{ id: 1, title: 'A', tasks: { id: 2 } }] }]],
    ['a task without a title', [{ section: 'Next', items: [{ id: 1, title: 'A', tasks: [{ id: 2 }] }] }]],
    ['a task reusing its item’s id', [{ section: 'Next', items: [{ id: 1, title: 'A', tasks: [{ id: 1, title: 'B' }] }] }]],
    [
      'a task reusing another item’s id',
      [
        { section: 'Next', items: [{ id: 1, title: 'A', tasks: [{ id: 2, title: 'A1' }] }] },
        { section: 'Wishes', items: [{ id: 2, title: 'B' }] },
      ],
    ],
    [
      'an id used twice',
      [
        { section: 'Next', items: [{ id: 1, title: 'A' }] },
        { section: 'Wishes', items: [{ id: 1, title: 'B' }] },
      ],
    ],
  ])('rejects %s', (_, data) => {
    expect(parseJournal(data)).toBeUndefined();
  });
});
