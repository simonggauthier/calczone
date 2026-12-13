// Test helper for UI tests (happy-dom, which has no Worker): a stand-in for the evaluator worker
// that runs the real worker module (worker/eval-worker.ts) in-process, so a test drives a sheet
// end to end, language included. Install it with `vi.stubGlobal('Worker', InProcessWorker)`.
//
// Messages go both ways asynchronously and in order, as with a real worker, and nothing is
// delivered after terminate(). Evaluation runs on the test's thread, so an entry that never ends
// would hang the test: hold() makes entries seem to run until release() instead.

import { vi } from 'vitest';
import type { EvalRequest, EvalWorkerMessage } from './messages';

type Listener = (event: MessageEvent) => void;

// Replaces a global with `value` until the returned function puts it back. The window's
// properties are accessors in happy-dom (and a test may spy on them), so the property itself is
// swapped, not assigned.
function replaceGlobal(name: string, value: unknown): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return () => {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  };
}

// Worker modules are loaded one at a time: each binds the global addEventListener (stubbed
// while it loads) to its own instance.
let loading: Promise<unknown> = Promise.resolve();

export class InProcessWorker {
  private static readonly running = new Set<InProcessWorker>(); // not terminated
  private static gate: { promise: Promise<void>; open(): void } | undefined;

  private readonly listeners: Listener[] = []; // the renderer's
  private queue: Promise<Listener>; // the worker's message listener, once it has handled what was posted
  private terminated = false;

  constructor(url: URL) {
    if (!url.pathname.endsWith('/worker/eval-worker.ts')) throw new Error(`Unexpected worker: ${url}`);
    const load = loading.then(() => this.load());
    loading = load.catch(() => undefined);
    this.queue = load;
    InProcessWorker.running.add(this);
  }

  // Until release(), workers handle nothing posted to them: an entry seems to run (forever).
  static hold(): void {
    if (InProcessWorker.gate) return;
    let open!: () => void;
    const promise = new Promise<void>((resolve) => (open = resolve));
    InProcessWorker.gate = { promise, open };
  }

  static release(): void {
    InProcessWorker.gate?.open();
    InProcessWorker.gate = undefined;
  }

  // Resolves once every worker has handled what was posted to it, and the renderer has received
  // the answers. Not while held: that never happens.
  static async settle(): Promise<void> {
    for (;;) {
      const queues = [...InProcessWorker.running].map((worker) => worker.queue);
      await Promise.all(queues);
      await new Promise((resolve) => setTimeout(resolve, 0)); // deliveries, and what they post
      const now = [...InProcessWorker.running].map((worker) => worker.queue);
      if (now.length === queues.length && now.every((queue, i) => queue === queues[i])) return;
    }
  }

  addEventListener(type: string, listener: Listener): void {
    if (type === 'message') this.listeners.push(listener);
  }

  postMessage(request: EvalRequest): void {
    const gate = InProcessWorker.gate?.promise;
    this.queue = this.queue.then(async (onRequest) => {
      await gate;
      if (!this.terminated) this.inWorker(() => onRequest(new MessageEvent('message', { data: request })));
      return onRequest;
    });
  }

  terminate(): void {
    this.terminated = true;
    InProcessWorker.running.delete(this);
  }

  // A fresh copy of the worker module, with its listeners captured. It posts as it starts.
  private async load(): Promise<Listener> {
    const captured = new Map<string, Listener>();
    const restoreListen = replaceGlobal('addEventListener', (type: string, listener: Listener) => captured.set(type, listener));
    const restorePost = replaceGlobal('postMessage', (message: EvalWorkerMessage) => this.deliver(message));
    try {
      vi.resetModules();
      await import('./worker/eval-worker');
    } finally {
      restorePost();
      restoreListen();
    }
    return captured.get('message')!;
  }

  // Runs `fn` as worker code: its postMessage calls go to this worker's renderer side.
  private inWorker(fn: () => void): void {
    const restore = replaceGlobal('postMessage', (message: EvalWorkerMessage) => this.deliver(message));
    try {
      fn();
    } finally {
      restore();
    }
  }

  private deliver(message: EvalWorkerMessage): void {
    queueMicrotask(() => {
      if (this.terminated) return;
      for (const listener of this.listeners) listener(new MessageEvent('message', { data: message }));
    });
  }
}
