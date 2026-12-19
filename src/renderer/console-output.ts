import { highlightedNodes } from './highlight';
import type { LogLevel } from './messages';
import type { OutputLine } from './session';

// A sheet's output log: the entries, their results, and console output from the worker.
// Stays scrolled to the bottom unless the user scrolled up. Keeps the lines as data too, for
// saving the session.
export class ConsoleOutput {
  readonly element = document.createElement('div');
  private lines: OutputLine[] = [];

  constructor() {
    this.element.className = 'console-output';
    this.element.setAttribute('role', 'log');
  }

  // An entry the user submitted. Always scrolls to it.
  appendEntry(code: string): void {
    this.append({ kind: 'entry', text: code });
    this.element.scrollTop = this.element.scrollHeight;
  }

  // An entry's outcome, shown as `l3 ← …`; in error style if it threw.
  appendResult(label: string, ok: boolean, text: string): void {
    this.append({ kind: 'result', label, ok, text });
  }

  appendLog(level: LogLevel, text: string): void {
    this.append({ kind: 'log', level, text });
  }

  // A message from the console itself, in error style (e.g. "Evaluation stopped").
  appendNotice(text: string): void {
    this.append({ kind: 'notice', text });
  }

  clear(): void {
    this.lines = [];
    this.element.replaceChildren();
  }

  // Replaces `secret` with `mask` in the entries shown (pair()'s secret).
  redact(secret: string, mask: string): void {
    this.lines = this.lines.map((line) => (line.kind === 'entry' && line.text.includes(secret) ? { ...line, text: line.text.replaceAll(secret, mask) } : line));
    const scrollTop = this.element.scrollTop;
    this.element.replaceChildren(...this.lines.map(render));
    this.element.scrollTop = scrollTop;
  }

  snapshot(): OutputLine[] {
    return [...this.lines];
  }

  // Shows saved lines in place of the current ones, scrolled to the bottom.
  restore(lines: OutputLine[]): void {
    this.lines = [...lines];
    this.element.replaceChildren(...lines.map(render));
    this.element.scrollTop = this.element.scrollHeight;
  }

  private append(line: OutputLine): void {
    const output = this.element;
    const atBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 4;
    this.lines.push(line);
    output.append(render(line));
    if (atBottom) output.scrollTop = output.scrollHeight;
  }
}

function render(line: OutputLine): HTMLElement {
  const element = document.createElement('div');
  element.className = `console-line ${lineClass(line)}`;
  if (line.kind === 'result') {
    const labelElement = document.createElement('span');
    labelElement.className = 'console-label';
    labelElement.textContent = `${line.label} ← `;
    element.append(labelElement);
  }
  // Entries and results are highlighted; errors, logs and notices aren't code.
  if (line.kind === 'entry') element.append(...highlightedNodes(line.text, 'entry'));
  else if (line.kind === 'result' && line.ok) element.append(...highlightedNodes(line.text, 'value'));
  else element.append(line.text);
  return element;
}

function lineClass(line: OutputLine): string {
  switch (line.kind) {
    case 'entry':
      return 'console-entry';
    case 'result':
      return line.ok ? 'console-result' : 'console-error';
    case 'log':
      return `console-log console-${line.level}`;
    case 'notice':
      return 'console-error';
  }
}
