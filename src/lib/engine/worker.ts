// The Web Worker that runs engine modules for the site. It does one task at a time, as the page sends them, and
// keeps the modules it has loaded. A solve blocks it, so it hears nothing meanwhile: the page ends a solve by
// terminating the worker (client.ts), which has every new best already.
import type { ModuleGlue, ModuleInstance, RawBest } from './module.ts';
import { instantiate, messageOf } from './module.ts';
import type { EngineErrorReason, EngineScore } from './types.ts';
import { EngineError } from './types.ts';

/** A module as the page hands it over. */
export interface ModuleSource {
  /** The URL of its .mjs, absolute. */
  glue: string;
  /** Its .wasm, compiled. */
  wasm: WebAssembly.Module;
}

/** What the page says. Every message but `expect` is a task, and one of the last five of `FromWorker` ends it. */
export type ToWorker =
  /** A task with this .mjs will follow: fetch it now, while the page is still compiling the .wasm. */
  | { type: 'expect'; glue: string }
  | { type: 'load'; source: ModuleSource }
  | { type: 'solve'; source: ModuleSource; problem: unknown; options: unknown }
  | { type: 'score'; source: ModuleSource; problem: unknown; solution: unknown };

/** What the worker says. */
export type FromWorker =
  /** The module is there and the solve begins. */
  | { type: 'begun'; engineVersion: string }
  | { type: 'best'; event: RawBest }
  | { type: 'progress'; steps: number; elapsedMs: number }
  | { type: 'ready' }
  | { type: 'solved'; steps: number; elapsedMs: number; reproducible: boolean }
  | { type: 'scored'; score: EngineScore }
  | { type: 'failed'; message: string; reason: EngineErrorReason }
  /**
   * There is no module to run the task with. `stale`: its .mjs and its .wasm came, but do not work together, so
   * one of them is an old copy out of a cache.
   */
  | { type: 'unloadable'; message: string; stale: boolean };

/** An instance that grew beyond this is let go after its task: its memory never shrinks. */
const KEEP_BYTES = 64 * 1024 * 1024;

const page = self as unknown as {
  postMessage(message: FromWorker): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<ToWorker>) => void): void;
};

const instances = new Map<string, ModuleInstance>();

class Unloadable extends Error {
  readonly stale: boolean;

  constructor(problem: unknown, stale: boolean) {
    super(messageOf(problem));
    this.stale = stale;
  }
}

function importGlue(url: string): Promise<ModuleGlue> {
  return import(/* @vite-ignore */ url) as Promise<ModuleGlue>;
}

async function instanceOf(source: ModuleSource): Promise<ModuleInstance> {
  const known = instances.get(source.glue);
  if (known) return known;
  let glue: ModuleGlue;
  try {
    glue = await importGlue(source.glue);
  } catch (problem) {
    throw new Unloadable(problem, false);
  }
  try {
    const instance = await instantiate(glue, source.wasm);
    instances.set(source.glue, instance);
    return instance;
  } catch (problem) {
    throw new Unloadable(problem, true);
  }
}

function perform(instance: ModuleInstance, task: Exclude<ToWorker, { type: 'expect' }>): FromWorker {
  switch (task.type) {
    case 'load':
      return { type: 'ready' };
    case 'solve': {
      page.postMessage({ type: 'begun', engineVersion: instance.version.engine });
      const solved = instance.solve(task.problem, task.options, {
        onBest(event) {
          page.postMessage({ type: 'best', event });
          return true;
        },
        onProgress(steps, elapsedMs) {
          page.postMessage({ type: 'progress', steps, elapsedMs });
          return true;
        },
      });
      const { steps, elapsedMs, reproducible } = solved;
      return { type: 'solved', steps, elapsedMs, reproducible };
    }
    case 'score':
      return { type: 'scored', score: instance.score(task.problem, task.solution) };
  }
}

async function answer(task: Exclude<ToWorker, { type: 'expect' }>): Promise<FromWorker> {
  let instance: ModuleInstance | undefined;
  try {
    instance = await instanceOf(task.source);
    return perform(instance, task);
  } catch (problem) {
    if (problem instanceof Unloadable) return { type: 'unloadable', message: problem.message, stale: problem.stale };
    const reason = problem instanceof EngineError ? problem.reason : 'unavailable';
    return { type: 'failed', message: messageOf(problem), reason };
  } finally {
    if (instance && (!instance.usable || instance.memoryBytes > KEEP_BYTES)) instances.delete(task.source.glue);
  }
}

page.addEventListener('message', ({ data }) => {
  if (data.type === 'expect') {
    // A failure is reported by the task, which imports the same URL.
    importGlue(data.glue).catch(() => {});
    return;
  }
  void answer(data).then((message) => page.postMessage(message));
});
