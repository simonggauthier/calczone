import type { LogLevel } from './messages';

// A sheet's output log: the entries, their results, and console output from the worker.
// Stays scrolled to the bottom unless the user scrolled up.
export class ConsoleOutput {
  readonly element = document.createElement('div');

  constructor() {
    this.element.className = 'console-output';
    this.element.setAttribute('role', 'log');
  }

  // An entry the user submitted. Always scrolls to it.
  appendEntry(code: string): void {
    this.append('console-entry', code);
    this.element.scrollTop = this.element.scrollHeight;
  }

  // An entry's outcome, shown as `l3 ← …`; in error style if it threw.
  appendResult(label: string, ok: boolean, text: string): void {
    this.append(ok ? 'console-result' : 'console-error', text, label);
  }

  appendLog(level: LogLevel, text: string): void {
    this.append(`console-log console-${level}`, text);
  }

  // A message from the console itself, in error style (e.g. "Evaluation stopped").
  appendNotice(text: string): void {
    this.append('console-error', text);
  }

  clear(): void {
    this.element.replaceChildren();
  }

  private append(className: string, text: string, label?: string): void {
    const output = this.element;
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
}
