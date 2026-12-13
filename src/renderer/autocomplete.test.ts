// @vitest-environment happy-dom
// Autocomplete on its own: a textarea and the names a sheet's worker would send.

import { beforeEach, describe, expect, it } from 'vitest';
import { Autocomplete } from './autocomplete';
import { ConsoleDriver } from './test-ui';

let autocomplete: Autocomplete;
let driver: ConsoleDriver;

beforeEach(() => {
  document.body.innerHTML = '<div class="console"><textarea class="console-input"></textarea></div>';
  const root = document.body.firstElementChild!;
  const input = root.querySelector('textarea')!;
  autocomplete = new Autocomplete(input, 'sheet-1-suggestions');
  root.append(autocomplete.element);
  autocomplete.setCompletions([
    { name: 'sum', params: '...values' },
    { name: 'sq', params: 'x: number' },
    { name: 'clear', params: '' },
    { name: 'span' },
  ]);
  input.focus();
  driver = new ConsoleDriver(root);
});

describe('Autocomplete', () => {
  it('suggests the names starting with the word at the caret, the first selected', () => {
    driver.type('1 + s');
    expect(driver.suggestions()).toEqual(['*sum(...values)', 'sq(x: number)', 'span']);
    expect(autocomplete.isOpen).toBe(true);
    expect(driver.input.getAttribute('aria-expanded')).toBe('true');
    expect(driver.input.getAttribute('aria-activedescendant')).toBe('sheet-1-suggestions-0');

    driver.type('u');
    expect(driver.suggestions()).toEqual(['*sum(...values)']);
  });

  it("doesn't suggest a name already typed in full", () => {
    driver.type('sq');
    expect(driver.suggestions()).toEqual([]);
    driver.type('u');
    expect(driver.suggestions()).toEqual([]);
    expect(autocomplete.isOpen).toBe(false);
    expect(driver.input.getAttribute('aria-expanded')).toBe('false');
  });

  it('lists the word itself first if it is a name, and others start with it', () => {
    autocomplete.setCompletions([
      { name: 'avg', params: '...values' },
      { name: 'a' },
      { name: 'at', params: 'list, index' },
    ]);
    driver.type('3 * a');
    expect(driver.suggestions()).toEqual(['*a', 'avg(...values)', 'at(list, index)']);
    expect(autocomplete.completesWord).toBe(false);
    autocomplete.move(1);
    expect(autocomplete.completesWord).toBe(true);
    autocomplete.accept();
    expect(driver.input.value).toBe('3 * avg(');
    expect(autocomplete.completesWord).toBe(false); // hidden
  });

  it('completes the word typed with any other suggestion', () => {
    driver.type('s');
    expect(autocomplete.completesWord).toBe(true);
    autocomplete.move(2);
    expect(autocomplete.completesWord).toBe(true);
  });

  it('suggests nothing inside a string, after a dot or inside a word', () => {
    driver.type('"s');
    expect(driver.suggestions()).toEqual([]);
    driver.type('" + s');
    expect(driver.suggestions()).toHaveLength(3);

    driver.input.value = '';
    driver.type('x.s');
    expect(driver.suggestions()).toEqual([]);

    driver.input.value = 'sm';
    driver.input.setSelectionRange(1, 1);
    driver.input.dispatchEvent(new Event('input'));
    expect(driver.suggestions()).toEqual([]);
  });

  it('moves the selection, wrapping around', () => {
    driver.type('s');
    autocomplete.move(-1);
    expect(driver.suggestions()).toEqual(['sum(...values)', 'sq(x: number)', '*span']);
    expect(driver.input.getAttribute('aria-activedescendant')).toBe('sheet-1-suggestions-2');
    autocomplete.move(1);
    autocomplete.move(1);
    expect(driver.suggestions()).toEqual(['sum(...values)', '*sq(x: number)', 'span']);
  });

  it('inserts a function with "(", one without params with "()", a variable alone', () => {
    driver.type('1 + su');
    autocomplete.accept();
    expect(driver.input.value).toBe('1 + sum(');
    expect(driver.input.selectionStart).toBe(8);
    expect(driver.suggestions()).toEqual([]);

    driver.input.value = '';
    driver.type('cl');
    autocomplete.accept();
    expect(driver.input.value).toBe('clear()');

    driver.input.value = '';
    driver.type('sp');
    autocomplete.accept();
    expect(driver.input.value).toBe('span');
  });

  it('inserts the suggestion clicked', () => {
    driver.type('s');
    const item = autocomplete.element.children[1];
    const mousedown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    item.dispatchEvent(mousedown);
    expect(mousedown.defaultPrevented).toBe(true); // the input keeps focus
    expect(driver.input.value).toBe('sq(');
  });

  it('hides when the caret moves away, on a click in the input, or on blur', () => {
    driver.type('s');
    driver.press('ArrowLeft');
    expect(driver.suggestions()).toEqual([]);

    driver.type('s');
    driver.input.dispatchEvent(new MouseEvent('mousedown'));
    expect(driver.suggestions()).toEqual([]);

    driver.type('s');
    driver.input.blur();
    expect(driver.suggestions()).toEqual([]);
    expect(driver.input.hasAttribute('aria-activedescendant')).toBe(false);
  });

  it('suggests what setCompletions gave it last', () => {
    autocomplete.setCompletions([{ name: 'total' }]);
    driver.type('s');
    expect(driver.suggestions()).toEqual([]);
    driver.type(' + t');
    expect(driver.suggestions()).toEqual(['*total']);
  });
});
