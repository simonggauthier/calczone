import type { EvalRequest, EvalWorkerMessage, SheetGlobalInfo } from './messages';

const tabBar = document.getElementById('tab-bar') as HTMLElement;
const tabPanels = document.getElementById('tab-panels') as HTMLElement;

interface Tab {
  element: HTMLElement;
  button: HTMLButtonElement;
  panel: HTMLElement;
  console: SheetConsole;
}

const tabs: Tab[] = [];
let activeTab: Tab | undefined;
let sheetCount = 0;

function activateTab(tab: Tab): void {
  activeTab = tab;
  for (const t of tabs) {
    const active = t === tab;
    t.element.classList.toggle('active', active);
    t.button.setAttribute('aria-selected', String(active));
    t.panel.hidden = !active;
  }
  tab.console.focus();
}

// The last remaining tab can't be closed.
function updateClosable(): void {
  tabBar.classList.toggle('single', tabs.length === 1);
}

function closeTab(tab: Tab): void {
  if (tabs.length === 1) return;
  const index = tabs.indexOf(tab);
  tabs.splice(index, 1);
  tab.element.remove();
  tab.panel.remove();
  tab.console.dispose();
  if (tab === activeTab) activateTab(tabs[Math.min(index, tabs.length - 1)]);
  updateClosable();
}

function openTab(): void {
  sheetCount += 1;
  const defaultTitle = `Sheet ${sheetCount}`;
  const id = `sheet-${sheetCount}`;

  const element = document.createElement('div');
  element.className = 'tab';

  const button = document.createElement('button');
  button.className = 'tab-title';
  button.setAttribute('role', 'tab');
  button.setAttribute('aria-controls', id);

  const close = document.createElement('button');
  close.className = 'tab-close';
  close.textContent = '×';
  close.title = 'Close tab (Ctrl+W)';

  // An empty title (e.g. `title('')` in the sheet) restores the default one.
  function setTitle(title: string): void {
    title ||= defaultTitle;
    button.textContent = title;
    close.setAttribute('aria-label', `Close ${title}`);
  }
  setTitle(defaultTitle);

  element.append(button, close);

  const panel = document.createElement('section');
  panel.className = 'tab-panel';
  panel.id = id;
  panel.setAttribute('role', 'tabpanel');

  const tab: Tab = { element, button, panel, console: createConsole(panel, setTitle) };
  button.addEventListener('click', () => activateTab(tab));
  close.addEventListener('click', () => closeTab(tab));

  tabs.push(tab);
  tabBar.append(element);
  tabPanels.append(panel);
  activateTab(tab);
  updateClosable();
}

// A console where the user enters JS expressions and sees their results. Code runs in a
// Web Worker (see eval-worker.ts), one per sheet, so each sheet has its own globals.
interface SheetConsole {
  focus(): void;
  dispose(): void;
}

function createConsole(panel: HTMLElement, setTitle: (title: string) => void): SheetConsole {
  const root = document.createElement('div');
  root.className = 'console';

  const output = document.createElement('div');
  output.className = 'console-output';
  output.setAttribute('role', 'log');

  const inputRow = document.createElement('div');
  inputRow.className = 'console-input-row';
  const prompt = document.createElement('span');
  prompt.className = 'console-prompt';
  prompt.setAttribute('aria-hidden', 'true');
  const input = document.createElement('textarea');
  input.className = 'console-input';
  input.rows = 1;
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Expression');
  const suggestions = document.createElement('ul');
  suggestions.className = 'console-suggestions';
  suggestions.id = `${panel.id}-suggestions`;
  suggestions.setAttribute('role', 'listbox');
  suggestions.hidden = true;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', suggestions.id);
  input.setAttribute('aria-expanded', 'false');
  inputRow.append(prompt, input, suggestions);

  root.append(output, inputRow);
  panel.append(root);

  let worker: Worker;
  let nextId = 1; // identifies entries to the worker; never reused
  let nextLabel = 1; // entry number shown to the user; results are stored as `l<label>` in the worker
  const running = new Map<number, number>(); // entry id → label
  const dropped = new Set<number>(); // running entries whose result was cleared before it arrived

  const history: string[] = [];
  let historyIndex = 0; // history.length means "the current draft"
  let draft = '';

  let completions: SheetGlobalInfo[] = []; // built-in sheet functions, reported by the worker
  let matches: SheetGlobalInfo[] = [];
  let selected = 0;

  function appendLine(className: string, text: string, label?: string): void {
    const atBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 4;
    const line = document.createElement('div');
    line.className = `console-line ${className}`;
    if (label) {
      const labelElement = document.createElement('span');
      labelElement.className = 'console-label';
      labelElement.textContent = `${label} ← `;
      line.append(labelElement);
    }
    line.append(text);
    output.append(line);
    if (atBottom) output.scrollTop = output.scrollHeight;
  }

  function updateRunning(): void {
    root.classList.toggle('running', running.size > 0);
    prompt.textContent = running.size > 0 ? '…' : '›';
    prompt.title = running.size > 0 ? 'Running (Esc to stop)' : '';
  }

  function startWorker(): void {
    worker = new Worker(new URL('./worker/eval-worker.ts', import.meta.url));
    worker.addEventListener('message', (e: MessageEvent<EvalWorkerMessage>) => {
      const message = e.data;
      if (message.type === 'log') {
        appendLine(`console-log console-${message.level}`, message.text);
      } else if (message.type === 'globals') {
        completions = message.globals;
      } else if (message.type === 'title') {
        setTitle(message.title);
      } else if (message.type === 'clear') {
        clear();
      } else if (message.type === 'exit') {
        void window.app.quit();
      } else {
        const label = running.get(message.id);
        running.delete(message.id);
        updateRunning();
        if (dropped.delete(message.id)) return;
        appendLine(message.ok ? 'console-result' : 'console-error', message.text, `l${label}`);
      }
    });
  }

  function postRequest(request: EvalRequest): void {
    worker.postMessage(request);
  }

  // Ctrl+L or clear(): empties the output, deletes the `l<n>` results and restarts numbering
  // at l1. Entries still running finish, but their results are dropped.
  function clear(): void {
    output.replaceChildren();
    for (const id of running.keys()) dropped.add(id);
    nextLabel = 1;
    postRequest({ type: 'clear' });
  }

  // Terminating is the only way to interrupt a busy worker; its globals are lost with it.
  function stop(): void {
    worker.terminate();
    running.clear();
    dropped.clear();
    updateRunning();
    appendLine('console-error', 'Evaluation stopped. Variables in this sheet were reset.');
    startWorker();
  }

  // The identifier being typed: ends at the caret, isn't a property (`x.su`), and isn't
  // followed by more identifier characters.
  function wordAtCaret(): { start: number; word: string } | undefined {
    if (input.selectionStart !== input.selectionEnd) return undefined;
    if (/^[\w$]/.test(input.value.slice(input.selectionEnd))) return undefined;
    const match = /(?<![\w$.])[A-Za-z_$][\w$]*$/.exec(input.value.slice(0, input.selectionStart));
    return match ? { start: match.index, word: match[0] } : undefined;
  }

  function showSuggestions(): void {
    suggestions.replaceChildren(
      ...matches.map((completion, i) => {
        const item = document.createElement('li');
        item.id = `${suggestions.id}-${i}`;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(i === selected));
        const params = document.createElement('span');
        params.className = 'console-suggestion-params';
        params.textContent = `(${completion.params})`;
        item.append(completion.name, params);
        // mousedown, not click, so the input keeps focus.
        item.addEventListener('mousedown', (e) => {
          e.preventDefault();
          accept(i);
        });
        return item;
      }),
    );
    const open = matches.length > 0;
    suggestions.hidden = !open;
    input.setAttribute('aria-expanded', String(open));
    if (open) {
      input.setAttribute('aria-activedescendant', `${suggestions.id}-${selected}`);
      suggestions.children[selected].scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function updateSuggestions(): void {
    const current = wordAtCaret();
    matches = current
      ? completions.filter(({ name }) => name.startsWith(current.word) && name !== current.word)
      : [];
    selected = 0;
    showSuggestions();
  }

  function hideSuggestions(): void {
    if (matches.length === 0) return;
    matches = [];
    showSuggestions();
  }

  function select(step: number): void {
    selected = (selected + step + matches.length) % matches.length;
    showSuggestions();
  }

  // Replaces the word being typed with the function name and an opening parenthesis, or with
  // both parentheses if the function takes no parameters.
  function accept(index: number): void {
    const current = wordAtCaret();
    const { name, params } = matches[index];
    const text = params.trim() ? `${name}(` : `${name}()`;
    if (current) input.setRangeText(text, current.start, input.selectionStart, 'end');
    hideSuggestions();
  }

  function submit(): void {
    hideSuggestions();
    const code = input.value;
    if (!code.trim()) return;
    if (history.at(-1) !== code) history.push(code);
    historyIndex = history.length;
    draft = '';
    input.value = '';
    appendLine('console-entry', code);
    output.scrollTop = output.scrollHeight;
    const id = nextId++;
    const label = nextLabel++;
    running.set(id, label);
    updateRunning();
    postRequest({ type: 'eval', id, label, code });
  }

  function recall(step: number): void {
    const index = historyIndex + step;
    if (index < 0 || index > history.length) return;
    if (historyIndex === history.length) draft = input.value;
    historyIndex = index;
    input.value = index === history.length ? draft : history[index];
    input.setSelectionRange(input.value.length, input.value.length);
    hideSuggestions();
  }

  // While suggestions are shown, Up/Down pick one, Tab or Enter accepts it and Esc dismisses them.
  // Otherwise Enter evaluates, Shift+Enter inserts a newline, Up/Down walk the history
  // (from the first/last line), Esc stops a running evaluation, Ctrl+L clears the sheet.
  input.addEventListener('keydown', (e) => {
    const plain = !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey;
    if (matches.length > 0 && plain && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      select(e.key === 'ArrowUp' ? -1 : 1);
    } else if (matches.length > 0 && plain && (e.key === 'Tab' || e.key === 'Enter')) {
      e.preventDefault();
      accept(selected);
    } else if (matches.length > 0 && e.key === 'Escape') {
      e.preventDefault();
      hideSuggestions();
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    } else if (e.key === 'ArrowUp' && !input.value.slice(0, input.selectionStart).includes('\n')) {
      e.preventDefault();
      recall(-1);
    } else if (e.key === 'ArrowDown' && !input.value.slice(input.selectionEnd).includes('\n')) {
      e.preventDefault();
      recall(1);
    } else if (e.key === 'Escape' && running.size > 0) {
      e.preventDefault();
      stop();
    } else if (e.key.toLowerCase() === 'l' && e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      clear();
    }
  });

  input.addEventListener('input', updateSuggestions);
  // Moving the caret away from the word being typed dismisses the suggestions.
  input.addEventListener('keyup', (e) => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) hideSuggestions();
  });
  input.addEventListener('mousedown', hideSuggestions);
  input.addEventListener('blur', hideSuggestions);

  // Clicking the console focuses the input, unless the user just selected text to copy.
  root.addEventListener('click', () => {
    if (document.getSelection()?.isCollapsed !== false) input.focus();
  });

  startWorker();
  updateRunning();

  return {
    focus() {
      input.focus();
    },
    dispose() {
      worker.terminate();
    },
  };
}

// Ctrl+Tab activates the next tab, Ctrl+Shift+Tab the previous one, wrapping around.
function cycleTab(step: number): void {
  if (!activeTab) return;
  const index = tabs.indexOf(activeTab);
  activateTab(tabs[(index + step + tabs.length) % tabs.length]);
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Tab') {
    e.preventDefault();
    cycleTab(e.shiftKey ? -1 : 1);
    return;
  }
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 't') {
    e.preventDefault();
    openTab();
  } else if (key === 'w') {
    e.preventDefault();
    if (activeTab) closeTab(activeTab);
  }
});

openTab();
