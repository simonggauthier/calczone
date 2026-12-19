import type { SheetGlobalInfo } from '../language/state';

// Suggests sheet names (built-ins, and the functions and variables defined in the sheet) for the
// identifier being typed in a console input, in a list shown above it. The console sends
// Up/Down/Tab/Esc, and Enter when `completesWord`, here while `isOpen`.
export class Autocomplete {
  readonly element = document.createElement('ul');
  private readonly input: HTMLTextAreaElement;
  private readonly onAccept: () => void;
  private completions: SheetGlobalInfo[] = [];
  private matches: SheetGlobalInfo[] = [];
  private selected = 0;

  // `onAccept`: called after a suggestion changed the input's text (no input event fires for it).
  constructor(input: HTMLTextAreaElement, id: string, onAccept: () => void = () => {}) {
    this.input = input;
    this.onAccept = onAccept;
    this.element.className = 'console-suggestions';
    this.element.id = id;
    this.element.setAttribute('role', 'listbox');
    this.element.hidden = true;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', id);
    input.setAttribute('aria-expanded', 'false');

    input.addEventListener('input', () => this.update());
    // Moving the caret away from the word being typed dismisses the suggestions.
    input.addEventListener('keyup', (e) => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) this.hide();
    });
    input.addEventListener('mousedown', () => this.hide());
    input.addEventListener('blur', () => this.hide());
  }

  get isOpen(): boolean {
    return this.matches.length > 0;
  }

  setCompletions(completions: SheetGlobalInfo[]): void {
    this.completions = completions;
  }

  // Shows the names starting with the word at the caret. The word itself, if it's a name, comes
  // first, so Enter on it changes nothing (see completesWord); alone it isn't worth showing.
  update(): void {
    const current = this.wordAtCaret();
    const matches = current ? this.completions.filter(({ name }) => name.startsWith(current.word)) : [];
    const others = matches.filter(({ name }) => name !== current?.word);
    const exact = matches.filter(({ name }) => name === current?.word);
    this.matches = others.length ? [...exact, ...others] : [];
    this.selected = 0;
    this.render();
  }

  // Whether the selected suggestion completes the word being typed, rather than being it: the
  // console's Enter accepts it only then, and evaluates otherwise (`x * a`, with a variable `a`
  // and `at`), as VS Code's "smart" Enter does.
  get completesWord(): boolean {
    return this.isOpen && this.matches[this.selected].name !== this.wordAtCaret()?.word;
  }

  hide(): void {
    if (!this.isOpen) return;
    this.matches = [];
    this.render();
  }

  // Moves the selection by `step`, wrapping around.
  move(step: number): void {
    this.selected = (this.selected + step + this.matches.length) % this.matches.length;
    this.render();
  }

  accept(): void {
    this.acceptAt(this.selected);
  }

  // Replaces the word being typed with the name: a function's with an opening parenthesis, or
  // with both if it takes no parameters; a variable's alone.
  private acceptAt(index: number): void {
    const current = this.wordAtCaret();
    const { name, params } = this.matches[index];
    const text = params === undefined ? name : params.trim() ? `${name}(` : `${name}()`;
    if (current) this.input.setRangeText(text, current.start, this.input.selectionStart, 'end');
    this.hide();
    if (current) this.onAccept();
  }

  // The identifier being typed: ends at the caret, isn't a property (`x.su`) or inside a string
  // literal, and isn't followed by more identifier characters.
  private wordAtCaret(): { start: number; word: string } | undefined {
    const { value, selectionStart, selectionEnd } = this.input;
    if (selectionStart !== selectionEnd) return undefined;
    if (/^[\w$]/.test(value.slice(selectionEnd))) return undefined;
    if (endsInString(value.slice(0, selectionStart))) return undefined;
    const match = /(?<![\w$.])[A-Za-z_$][\w$]*$/.exec(value.slice(0, selectionStart));
    return match ? { start: match.index, word: match[0] } : undefined;
  }

  private render(): void {
    const list = this.element;
    list.replaceChildren(...this.matches.map((completion, i) => this.renderItem(completion, i)));
    list.hidden = !this.isOpen;
    this.input.setAttribute('aria-expanded', String(this.isOpen));
    if (this.isOpen) {
      this.input.setAttribute('aria-activedescendant', `${list.id}-${this.selected}`);
      list.children[this.selected].scrollIntoView({ block: 'nearest' });
    } else {
      this.input.removeAttribute('aria-activedescendant');
    }
  }

  private renderItem(completion: SheetGlobalInfo, index: number): HTMLLIElement {
    const item = document.createElement('li');
    item.id = `${this.element.id}-${index}`;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(index === this.selected));
    item.append(completion.name);
    if (completion.params !== undefined) {
      const params = document.createElement('span');
      params.className = 'console-suggestion-params';
      params.textContent = `(${completion.params})`;
      item.append(params);
    }
    // mousedown, not click, so the input keeps focus.
    item.addEventListener('mousedown', (e) => {
      e.preventDefault();
      this.acceptAt(index);
    });
    return item;
  }
}

// Whether `text` ends inside a string literal: an opening quote is left once the complete
// literals (with their escapes) are removed.
function endsInString(text: string): boolean {
  return text.replace(/"(?:[^"\\]|\\[\s\S])*"/g, '').includes('"');
}
