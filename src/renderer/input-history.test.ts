import { describe, expect, it } from 'vitest';
import { InputHistory } from './input-history';

describe('InputHistory', () => {
  it('walks up to the oldest entry and back down to the draft', () => {
    const history = new InputHistory(['a', 'b']);
    expect(history.previous('draft')).toBe('b');
    expect(history.previous('b')).toBe('a');
    expect(history.previous('a')).toBeUndefined();
    expect(history.next('a')).toBe('b');
    expect(history.next('b')).toBe('draft');
    expect(history.next('draft')).toBeUndefined();
  });

  it("doesn't keep edits to a past entry", () => {
    const history = new InputHistory(['a']);
    history.previous('draft');
    expect(history.next('a, edited')).toBe('draft');
    expect(history.previous('draft')).toBe('a');
  });

  it('skips an entry repeating the last one, and starts again from the draft', () => {
    const history = new InputHistory(['a']);
    history.previous('');
    history.push('a');
    history.push('b');
    expect(history.snapshot()).toEqual(['a', 'b']);
    expect(history.previous('')).toBe('b');
  });

  it('starts empty', () => {
    const history = new InputHistory();
    expect(history.previous('x')).toBeUndefined();
    expect(history.next('x')).toBeUndefined();
    expect(history.snapshot()).toEqual([]);
  });

  it('snapshots a copy', () => {
    const entries = ['a'];
    const history = new InputHistory(entries);
    history.snapshot().push('b');
    entries.push('c');
    expect(history.snapshot()).toEqual(['a']);
  });
});
