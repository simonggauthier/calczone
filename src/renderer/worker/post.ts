import type { EvalWorkerMessage } from '../messages';

// Sends a message to this sheet's evaluator in the renderer.
export function post(message: EvalWorkerMessage): void {
  postMessage(message);
}
