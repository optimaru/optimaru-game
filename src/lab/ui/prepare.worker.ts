// Prepares one instance off the page's thread (prepare.ts starts it, and ends it after its answer).
import type { Recipe } from './prepare';
import { prepareMessage } from './prepare';

self.addEventListener('message', (event: MessageEvent<Recipe>) => {
  const answer = prepareMessage(event.data);
  const matrix = answer.ok ? answer.ready.problem?.matrix.buffer : undefined;
  const scope = self as unknown as { postMessage(message: unknown, transfer: Transferable[]): void };
  scope.postMessage(answer, matrix ? [matrix as ArrayBuffer] : []);
});
