// Test helper for UI tests (happy-dom, which has no Worker): a stand-in for the evaluator worker
// that runs the real worker module (worker/eval-worker.ts) in-process, so a test drives a sheet
// end to end, language included. Install it with `vi.stubGlobal('Worker', InProcessWorker)`.
//
// Messages go both ways asynchronously and in order, as with a real worker, and nothing is
// delivered after terminate(). Evaluation runs on the test's thread: an entry that never ends
// hangs the test, so Esc can't be tested with it.

import { vi } from 'vitest';
import type { EvalRequest, EvalWorkerMessage } from './messages';

type Listener = (event: MessageEvent) => void;

// Worker modules are loaded one at a time: each binds the global addEventListener (stubbed
// while it loads) to its own instance.
let loading: Promise<unknown> = Promise.resolve();

export class InProcessWorker {
  private readonly listeners: Listener[] = []; // the renderer's
  private readonly ready: Promise<{ onRequest: Listener }>;
  private terminated = false;

  constructor(url: URL) {
    if (!url.pathname.endsWith('/worker/eval-worker.ts')) throw new Error(`Unexpected worker: ${url}`);
    const load = loading.then(() => this.load());
    loading = load.catch(() => undefined);
    this.ready = load;
  }

  addEventListener(type: string, listener: Listener): void {
    if (type === 'message') this.listeners.push(listener);
  }

  postMessage(request: EvalRequest): void {
    void this.ready.then(({ onRequest }) => {
      if (!this.terminated) this.inWorker(() => onRequest(new MessageEvent('message', { data: request })));
    });
  }

  terminate(): void {
    this.terminated = true;
  }

  // A fresh copy of the worker module, with its listeners captured. It posts as it starts.
  private async load(): Promise<{ onRequest: Listener }> {
    const captured = new Map<string, Listener>();
    const { addEventListener, postMessage } = globalThis;
    globalThis.addEventListener = ((type: string, listener: Listener) => captured.set(type, listener)) as typeof addEventListener;
    globalThis.postMessage = ((message: EvalWorkerMessage) => this.deliver(message)) as typeof postMessage;
    try {
      vi.resetModules();
      await import('./worker/eval-worker');
    } finally {
      Object.assign(globalThis, { addEventListener, postMessage });
    }
    return { onRequest: captured.get('message')! };
  }

  // Runs `fn` as worker code: its postMessage calls go to this worker's renderer side.
  private inWorker(fn: () => void): void {
    const { postMessage } = globalThis;
    globalThis.postMessage = ((message: EvalWorkerMessage) => this.deliver(message)) as typeof postMessage;
    try {
      fn();
    } finally {
      globalThis.postMessage = postMessage;
    }
  }

  private deliver(message: EvalWorkerMessage): void {
    queueMicrotask(() => {
      if (this.terminated) return;
      for (const listener of this.listeners) listener(new MessageEvent('message', { data: message }));
    });
  }
}
