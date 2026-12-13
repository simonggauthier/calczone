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
  const title = `Sheet ${sheetCount}`;
  const id = `sheet-${sheetCount}`;

  const element = document.createElement('div');
  element.className = 'tab';

  const button = document.createElement('button');
  button.className = 'tab-title';
  button.textContent = title;
  button.setAttribute('role', 'tab');
  button.setAttribute('aria-controls', id);

  const close = document.createElement('button');
  close.className = 'tab-close';
  close.textContent = '×';
  close.title = 'Close tab (Ctrl+W)';
  close.setAttribute('aria-label', `Close ${title}`);

  element.append(button, close);

  const panel = document.createElement('section');
  panel.className = 'tab-panel';
  panel.id = id;
  panel.setAttribute('role', 'tabpanel');

  const tab: Tab = { element, button, panel, console: createConsole(panel) };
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

function createConsole(panel: HTMLElement): SheetConsole {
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
  inputRow.append(prompt, input);

  root.append(output, inputRow);
  panel.append(root);

  let worker: Worker;
  let nextId = 1; // entry number; results are stored as `l<id>` in the worker
  const running = new Set<number>();

  const history: string[] = [];
  let historyIndex = 0; // history.length means "the current draft"
  let draft = '';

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
    worker = new Worker('eval-worker.js');
    worker.addEventListener('message', (e: MessageEvent<EvalWorkerMessage>) => {
      const message = e.data;
      if (message.type === 'log') {
        appendLine(`console-log console-${message.level}`, message.text);
      } else if (message.type === 'exit') {
        void window.app.quit();
      } else {
        running.delete(message.id);
        updateRunning();
        if (message.ok) appendLine('console-result', message.text, `l${message.id}`);
        else appendLine('console-error', message.text);
      }
    });
  }

  // Terminating is the only way to interrupt a busy worker; its globals are lost with it.
  function stop(): void {
    worker.terminate();
    running.clear();
    updateRunning();
    appendLine('console-error', 'Evaluation stopped. Variables in this sheet were reset.');
    startWorker();
  }

  function submit(): void {
    const code = input.value;
    if (!code.trim()) return;
    if (history.at(-1) !== code) history.push(code);
    historyIndex = history.length;
    draft = '';
    input.value = '';
    appendLine('console-entry', code);
    output.scrollTop = output.scrollHeight;
    const request: EvalRequest = { id: nextId++, code };
    running.add(request.id);
    updateRunning();
    worker.postMessage(request);
  }

  function recall(step: number): void {
    const index = historyIndex + step;
    if (index < 0 || index > history.length) return;
    if (historyIndex === history.length) draft = input.value;
    historyIndex = index;
    input.value = index === history.length ? draft : history[index];
    input.setSelectionRange(input.value.length, input.value.length);
  }

  // Enter evaluates, Shift+Enter inserts a newline, Up/Down walk the history
  // (from the first/last line), Esc stops a running evaluation, Ctrl+L clears the output.
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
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
      output.replaceChildren();
    }
  });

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
