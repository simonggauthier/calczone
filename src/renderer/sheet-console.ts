import { Autocomplete } from './autocomplete';
import { ConsoleOutput } from './console-output';
import { highlightedNodes } from './highlight';
import { InputHistory } from './input-history';
import type { ConsoleState } from './session';
import { SheetEvaluator } from './sheet-evaluator';
import defaults from '../shared/defaults.json';

// The message of an error from window.sync, without the IPC prefix Electron adds
// ("Error invoking remote method 'sync:pair': Error: ...").
function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method '[^']*': /, '').replace(/^\w*Error: /, '');
}

// One sheet's console: the output log above an input where the user types entries.
// Connects the parts: entries go to the SheetEvaluator, what it reports goes to the
// ConsoleOutput, and keys in the input go to the Autocomplete, the InputHistory or the evaluator.
export class SheetConsole {
  readonly element = document.createElement('div');
  private readonly prompt = document.createElement('span');
  private readonly input = document.createElement('textarea');
  // The input's text highlighted, under the textarea, whose own text is transparent.
  private readonly inputHighlight = document.createElement('div');
  private readonly output = new ConsoleOutput();
  private readonly history: InputHistory;
  private readonly autocomplete: Autocomplete;
  private readonly evaluator: SheetEvaluator;
  private readonly onChange: () => void;

  // `id` is unique per sheet (used for element ids). `setTitle` renames the sheet's tab;
  // `onChange` is called when anything snapshot() returns may have changed. `saved`: the state
  // to start from, from a saved session.
  constructor(
    id: string,
    actions: { setTitle(title: string): void; onChange(): void },
    saved?: ConsoleState,
  ) {
    this.onChange = actions.onChange;
    this.history = new InputHistory(saved?.history);
    this.element.className = 'console';
    this.prompt.className = 'console-prompt';
    this.prompt.setAttribute('aria-hidden', 'true');
    this.input.className = 'console-input';
    this.input.rows = 1;
    this.input.spellcheck = false;
    this.input.setAttribute('aria-label', 'Expression');
    this.autocomplete = new Autocomplete(this.input, `${id}-suggestions`, () => {
      this.showDraft();
      this.onChange();
    });
    this.inputHighlight.className = 'console-input-highlight';
    this.inputHighlight.setAttribute('aria-hidden', 'true');

    const editor = document.createElement('div');
    editor.className = 'console-editor';
    editor.append(this.inputHighlight, this.input);
    const inputRow = document.createElement('div');
    inputRow.className = 'console-input-row';
    inputRow.append(this.prompt, editor, this.autocomplete.element);
    this.element.append(this.output.element, inputRow);

    this.evaluator = new SheetEvaluator(
      {
        onResult: (label, ok, text) => {
          this.output.appendResult(`l${label}`, ok, text);
          this.onChange();
        },
        onLog: (level, text) => {
          this.output.appendLog(level, text);
          this.onChange();
        },
        onGlobals: (globals) => this.autocomplete.setCompletions(globals),
        onTitle: actions.setTitle,
        onClear: () => this.clear(),
        onExit: () => void window.app.quit(),
        onPair: (secret) => void this.pair(secret),
        onRunningChange: (running) => this.showRunning(running),
        onStateChange: this.onChange,
      },
      saved,
    );
    if (saved) {
      this.output.restore(saved.output);
      this.input.value = saved.draft;
    }
    this.showDraft();

    this.input.addEventListener('input', () => {
      this.showDraft();
      this.onChange();
    });
    this.input.addEventListener('scroll', () => {
      this.inputHighlight.scrollTop = this.input.scrollTop;
    });
    this.input.addEventListener('keydown', (e) => {
      const action = this.keyAction(e);
      if (action) {
        e.preventDefault();
        action();
      }
    });
    // Clicking the console focuses the input, unless the user just selected text to copy.
    this.element.addEventListener('click', () => {
      if (document.getSelection()?.isCollapsed !== false) this.input.focus();
    });

    this.showRunning(false);
  }

  // pair(): connects to the default sync server, then says how it went. The secret (an admin
  // token is long-lived) is masked first in the entry and the history, which are saved and synced.
  private async pair(secret: string): Promise<void> {
    this.output.redact(secret, '…');
    this.history.redact(secret, '…');
    this.onChange();
    try {
      await window.sync.pair(defaults.syncServer, defaults.syncUser, secret);
      this.output.appendLog('info', `Connected to ${defaults.syncServer}.`);
    } catch (error) {
      this.output.appendNotice(`Pairing failed: ${errorText(error)}`);
    }
    this.onChange();
  }

  focus(): void {
    this.input.focus();
  }

  dispose(): void {
    this.evaluator.dispose();
  }

  snapshot(): ConsoleState {
    return {
      draft: this.input.value,
      history: this.history.snapshot(),
      output: this.output.snapshot(),
      ...this.evaluator.snapshot(),
    };
  }

  // What a key in the input does, or undefined to let the textarea handle it.
  // While suggestions are shown, Up/Down pick one, Tab accepts it and Esc dismisses them. Enter
  // accepts it too if it completes the word typed; if it's the word itself (`x * a`, with a
  // variable `a` listed before `at`), Enter evaluates. Otherwise Enter evaluates (Shift+Enter
  // inserts a newline), Up/Down walk the history (from the first/last line), Esc stops a running
  // evaluation, Ctrl+L clears the sheet.
  private keyAction(e: KeyboardEvent): (() => void) | undefined {
    const plain = !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey;
    const { value, selectionStart, selectionEnd } = this.input;

    if (this.autocomplete.isOpen) {
      if (plain && e.key === 'ArrowUp') return () => this.autocomplete.move(-1);
      if (plain && e.key === 'ArrowDown') return () => this.autocomplete.move(1);
      if (plain && e.key === 'Tab') return () => this.autocomplete.accept();
      if (plain && e.key === 'Enter' && this.autocomplete.completesWord) return () => this.autocomplete.accept();
      if (e.key === 'Escape') return () => this.autocomplete.hide();
    }
    if (e.key === 'Enter' && !e.shiftKey) return () => this.submit();
    if (e.key === 'ArrowUp' && !value.slice(0, selectionStart).includes('\n')) {
      return () => this.recall(this.history.previous(value));
    }
    if (e.key === 'ArrowDown' && !value.slice(selectionEnd).includes('\n')) {
      return () => this.recall(this.history.next(value));
    }
    if (e.key === 'Escape' && this.evaluator.isRunning) return () => this.stop();
    if (e.key.toLowerCase() === 'l' && e.ctrlKey && !e.shiftKey && !e.altKey) return () => this.clear();
    return undefined;
  }

  private submit(): void {
    this.autocomplete.hide();
    const code = this.input.value;
    if (!code.trim()) return;
    this.history.push(code);
    this.input.value = '';
    this.showDraft();
    this.output.appendEntry(code);
    this.evaluator.run(code);
    this.onChange();
  }

  // Shows a history entry in the input, caret at the end. Undefined: nothing further to show.
  private recall(text: string | undefined): void {
    if (text === undefined) return;
    this.input.value = text;
    this.input.setSelectionRange(text.length, text.length);
    this.autocomplete.hide();
    this.showDraft();
    this.onChange();
  }

  // Shows the input's text, highlighted, under it. The trailing space gives a final empty line
  // (after Shift+Enter) a line box, as the textarea has one.
  private showDraft(): void {
    this.inputHighlight.replaceChildren(...highlightedNodes(this.input.value, 'draft'), ' ');
    this.inputHighlight.scrollTop = this.input.scrollTop;
  }

  // Ctrl+L or clear(): empties the output and deletes the `l<n>` results.
  private clear(): void {
    this.output.clear();
    this.evaluator.clear();
    this.onChange();
  }

  private stop(): void {
    this.evaluator.stop();
    this.output.appendNotice('Evaluation stopped. Results in this sheet were reset.');
    this.onChange();
  }

  private showRunning(running: boolean): void {
    this.element.classList.toggle('running', running);
    this.prompt.textContent = running ? '…' : '›';
    this.prompt.title = running ? 'Running (Esc to stop)' : '';
  }
}
