import { LANGUAGE_VERSION } from '../language/version';
import type { InterpreterState, SheetGlobalInfo } from '../language/state';
import type { EvalRequest, EvalWorkerMessage, LogLevel } from './messages';

// What the worker reports back, for the sheet's console to show.
export interface SheetEvaluatorHandlers {
  // An entry finished: `ok` is false if it threw. `label` is the n of its `l<n>`.
  onResult(label: number, ok: boolean, text: string): void;
  onLog(level: LogLevel, text: string): void;
  // The sheet's names (built-ins, its functions and variables): on worker start and whenever they
  // may change.
  onGlobals(globals: SheetGlobalInfo[]): void;
  onTitle(title: string): void;
  // The sheet called clear().
  onClear(): void;
  onExit(): void;
  // The sheet called pair(secret).
  onPair(secret: string): void;
  onRunningChange(running: boolean): void;
  // The worker's state changed (see snapshot()).
  onStateChange(): void;
}

// What a sheet's evaluation keeps between entries, for saving the session.
export interface EvaluatorState {
  nextLabel: number;
  interpreter: InterpreterState;
}

// Runs a sheet's entries in its own Web Worker (worker/eval-worker.ts), so each sheet has its
// own globals and a runaway loop can't freeze the UI.
//
// Each entry gets an `id`, never reused, that matches it to its result message, and a `label`:
// the n of the `l<n>` its result is stored in. clear() restarts labels at 1, so results of
// entries still running at that point are dropped (the worker doesn't store them either).
//
// The worker sends its state after every change, so snapshot() can answer at once, even while
// an entry is running.
export class SheetEvaluator {
  private readonly handlers: SheetEvaluatorHandlers;
  private worker: Worker;
  private nextId = 1;
  private nextLabel = 1;
  private readonly running = new Map<number, number>(); // entry id → label
  private readonly dropped = new Set<number>(); // running entries cleared before their result
  private interpreterState: InterpreterState = { language: LANGUAGE_VERSION, results: [] };

  // `saved`: state from a saved session to start from.
  constructor(handlers: SheetEvaluatorHandlers, saved?: EvaluatorState) {
    this.handlers = handlers;
    this.worker = this.createWorker();
    if (saved) {
      this.nextLabel = saved.nextLabel;
      this.interpreterState = saved.interpreter;
      this.post({ type: 'restore', state: saved.interpreter });
    }
  }

  get isRunning(): boolean {
    return this.running.size > 0;
  }

  snapshot(): EvaluatorState {
    return { nextLabel: this.nextLabel, interpreter: this.interpreterState };
  }

  run(code: string): void {
    const id = this.nextId++;
    const label = this.nextLabel++;
    this.running.set(id, label);
    this.handlers.onRunningChange(true);
    this.post({ type: 'eval', id, label, code });
  }

  // Deletes the `l<n>` results and restarts labels at 1.
  clear(): void {
    for (const id of this.running.keys()) this.dropped.add(id);
    this.nextLabel = 1;
    this.post({ type: 'clear' });
  }

  // Terminating is the only way to interrupt a busy worker; the sheet's results are lost with
  // it, but its functions and variables are given to the new one. Labels keep counting.
  stop(): void {
    this.worker.terminate();
    this.running.clear();
    this.dropped.clear();
    // They keep the language version they're written in; the new worker migrates them.
    this.interpreterState = { ...this.interpreterState, results: [] };
    this.handlers.onRunningChange(false);
    this.handlers.onStateChange();
    this.worker = this.createWorker();
    this.post({ type: 'restore', state: this.interpreterState });
  }

  dispose(): void {
    this.worker.terminate();
  }

  private createWorker(): Worker {
    // Vite bundles the worker from this exact `new Worker(new URL(...))` form.
    const worker = new Worker(new URL('./worker/eval-worker.ts', import.meta.url));
    // Ignore anything a stopped worker had already sent.
    worker.addEventListener('message', (e: MessageEvent<EvalWorkerMessage>) => {
      if (worker === this.worker) this.handleMessage(e.data);
    });
    return worker;
  }

  private handleMessage(message: EvalWorkerMessage): void {
    switch (message.type) {
      case 'result':
        this.handleResult(message.id, message.ok, message.text);
        break;
      case 'state':
        this.interpreterState = message.state;
        this.handlers.onStateChange();
        break;
      case 'log':
        this.handlers.onLog(message.level, message.text);
        break;
      case 'globals':
        this.handlers.onGlobals(message.globals);
        break;
      case 'title':
        this.handlers.onTitle(message.title);
        break;
      case 'clear':
        this.handlers.onClear();
        break;
      case 'exit':
        this.handlers.onExit();
        break;
      case 'pair':
        this.handlers.onPair(message.secret);
        break;
    }
  }

  private handleResult(id: number, ok: boolean, text: string): void {
    const label = this.running.get(id);
    this.running.delete(id);
    this.handlers.onRunningChange(this.isRunning);
    if (this.dropped.delete(id) || label === undefined) return;
    this.handlers.onResult(label, ok, text);
  }

  private post(request: EvalRequest): void {
    this.worker.postMessage(request);
  }
}
