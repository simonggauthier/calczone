import { describe, expect, it } from 'vitest';
import journalData from '../../docs/dev-journal.yml';
import { parseJournal } from './journal-tab';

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
