// The site's `Engine`: every task runs in a Web Worker (worker.ts) out of a small pool, so the page never blocks
// and several solves can run at once. What it needs from the browser comes in as a `ClientEnvironment`
// (index.ts), so client.test.ts drives the same code, the same worker and the real modules under Node.
import { messageOf } from './module.ts';
import type { BestEvent, Engine, EngineModuleId, EngineScore, ProblemOf, SolutionOf, SolveOptions } from './types.ts';
import type { SolveHandle, SolveProgress, SolveResult } from './types.ts';
import { EngineError } from './types.ts';
import type { FromWorker, ModuleSource, ToWorker } from './worker.ts';

export interface WorkerEvents {
  message(message: FromWorker): void;
  /** The worker ended by itself: its script did not load, or an error in it was caught by nobody. */
  died(why: string): void;
}

export interface WorkerPort {
  /** Throws when the message holds something that cannot be sent to a worker (a function, say). */
  post(message: ToWorker): void;
  terminate(): void;
}

/** A module's files on their way to the workers. The page compiles the .wasm once for all of them. */
export interface ModuleFiles {
  /** The URL of the .mjs, absolute. */
  glue: string;
  wasm: Promise<WebAssembly.Module>;
}

export interface ClientEnvironment {
  /** Starts a worker that runs worker.ts. */
  startWorker(events: WorkerEvents): WorkerPort;
  /**
   * Fetches a module. `attempt` counts the loads of this module that went wrong before: from 1 on, neither file
   * may come out of a cache. Throws when there is no such module.
   */
  fetchModule(module: EngineModuleId, attempt: number): ModuleFiles;
  /** How many workers there may be at once; tasks beyond them wait their turn. */
  maxWorkers: number;
}

/** How many workers are kept when there is nothing to do. */
const MAX_IDLE = 2;

interface Task {
  module: EngineModuleId;
  /** What the worker is told once the module is there. */
  order(source: ModuleSource): ToWorker;
  /** Hears everything the worker says about the task but its failure. */
  hear(message: FromWorker): void;
  /** The task is over without an answer. */
  fail(problem: EngineError): void;
  /** Whether it was started again after a stale file. Once is enough. */
  restarted?: boolean;
}

/** One worker of the pool. */
interface Crew {
  port: WorkerPort;
  task: Task | null;
  source: ModuleFiles | null;
  /** The order was posted: from here on only the worker's answer, or its end, makes it free again. */
  busy: boolean;
  /** The modules it has loaded. */
  knows: Set<EngineModuleId>;
}

/** Runs tasks in workers, first come, first served. */
class Pool {
  readonly #environment: ClientEnvironment;
  readonly #crews = new Set<Crew>();
  readonly #waiting: Task[] = [];
  readonly #sources = new Map<EngineModuleId, ModuleFiles>();
  readonly #attempts = new Map<EngineModuleId, number>();

  constructor(environment: ClientEnvironment) {
    this.#environment = environment;
  }

  /** Takes a task on. Returns the way to call it off, after which the task hears nothing more. */
  run(task: Task): () => void {
    this.#sourceOf(task.module); // the download need not wait for a worker
    this.#waiting.push(task);
    this.#dispatch();
    return () => this.#abandon(task);
  }

  #sourceOf(module: EngineModuleId): ModuleFiles {
    const known = this.#sources.get(module);
    if (known) return known;
    let source: ModuleFiles;
    try {
      source = this.#environment.fetchModule(module, this.#attempts.get(module) ?? 0);
    } catch (problem) {
      source = { glue: '', wasm: Promise.reject(problem) };
    }
    this.#sources.set(module, source);
    source.wasm.catch(() => this.#forget(module, source));
    return source;
  }

  /** The files did not work: the next task that needs the module fetches them again. */
  #forget(module: EngineModuleId, source: ModuleFiles | null): void {
    if (this.#sources.get(module) !== source) return;
    this.#sources.delete(module);
    this.#attempts.set(module, (this.#attempts.get(module) ?? 0) + 1);
  }

  #dispatch(): void {
    for (let task = this.#waiting[0]; task; task = this.#waiting[0]) {
      let crew = this.#idle(task.module);
      if (!crew) {
        if (this.#crews.size >= this.#environment.maxWorkers) return;
        try {
          crew = this.#hire();
        } catch (problem) {
          this.#waiting.shift();
          task.fail(new EngineError(`The engine's worker could not be started: ${messageOf(problem)}`, 'unavailable'));
          continue;
        }
      }
      this.#waiting.shift();
      this.#assign(crew, task);
    }
  }

  /** A worker with nothing to do, one that has the module already if there is one. */
  #idle(module: EngineModuleId): Crew | undefined {
    const idle = [...this.#crews].filter((crew) => crew.task === null);
    return idle.find((crew) => crew.knows.has(module)) ?? idle[0];
  }

  #hire(): Crew {
    const port = this.#environment.startWorker({
      message: (message) => this.#hear(crew, message),
      died: (why) => {
        if (!this.#crews.has(crew)) return;
        const { task } = crew;
        this.#dismiss(crew);
        task?.fail(new EngineError(`The engine's worker stopped: ${why}`, 'unavailable'));
        this.#dispatch();
      },
    });
    const crew: Crew = { port, task: null, source: null, busy: false, knows: new Set() };
    this.#crews.add(crew);
    return crew;
  }

  #assign(crew: Crew, task: Task): void {
    const source = this.#sourceOf(task.module);
    crew.task = task;
    crew.source = source;
    if (source.glue !== '') crew.port.post({ type: 'expect', glue: source.glue });
    source.wasm.then(
      (wasm) => {
        if (crew.task !== task) return;
        try {
          crew.port.post(task.order({ glue: source.glue, wasm }));
          crew.busy = true;
        } catch (problem) {
          this.#release(crew);
          task.fail(new EngineError(`The engine cannot be sent this input: ${messageOf(problem)}`, 'refused'));
        }
      },
      (problem: unknown) => {
        if (crew.task !== task) return;
        this.#release(crew);
        task.fail(notLoaded(task.module, messageOf(problem)));
      }
    );
  }

  #hear(crew: Crew, message: FromWorker): void {
    const { task, source } = crew;
    if (!task) return; // called off a moment ago
    switch (message.type) {
      case 'begun':
        crew.knows.add(task.module);
        task.hear(message);
        return;
      case 'best':
      case 'progress':
        task.hear(message);
        return;
      case 'ready':
      case 'scored':
      case 'solved':
        crew.knows.add(task.module);
        this.#release(crew);
        task.hear(message);
        return;
      case 'failed':
        this.#release(crew);
        task.fail(new EngineError(message.message, message.reason));
        return;
      case 'unloadable':
        // A worker remembers a script that failed to load, so it goes, and so do the files.
        this.#dismiss(crew);
        this.#forget(task.module, source);
        if (message.stale && !task.restarted) {
          task.restarted = true;
          this.#waiting.unshift(task);
        } else {
          task.fail(notLoaded(task.module, message.message));
        }
        this.#dispatch();
    }
  }

  /** The worker's task is over and the worker is well. */
  #release(crew: Crew): void {
    crew.task = null;
    crew.source = null;
    crew.busy = false;
    this.#dispatch();
    if (crew.task === null && [...this.#crews].filter((other) => other.task === null).length > MAX_IDLE) {
      this.#dismiss(crew);
    }
  }

  #dismiss(crew: Crew): void {
    crew.task = null;
    this.#crews.delete(crew);
    crew.port.terminate();
  }

  #abandon(task: Task): void {
    const at = this.#waiting.indexOf(task);
    if (at >= 0) {
      this.#waiting.splice(at, 1);
      return;
    }
    for (const crew of this.#crews) {
      if (crew.task !== task) continue;
      if (crew.busy) {
        // It is inside the engine and hears nothing: ending it is the only way to stop it.
        this.#dismiss(crew);
        this.#dispatch();
      } else {
        this.#release(crew);
      }
      return;
    }
  }
}

function notLoaded(module: EngineModuleId, why: string): EngineError {
  return new EngineError(`The engine module "${module}" could not be loaded: ${why}`, 'unavailable');
}

export function createClientEngine(environment: ClientEnvironment): Engine {
  const pool = new Pool(environment);

  return {
    preload(module) {
      return new Promise<void>((resolve, reject) => {
        pool.run({
          module,
          order: (source) => ({ type: 'load', source }),
          hear: () => resolve(),
          fail: reject,
        });
      });
    },

    solve<M extends EngineModuleId>(
      module: M,
      problem: ProblemOf<M>,
      options: SolveOptions<SolutionOf<M>>,
      onBest?: (event: BestEvent<SolutionOf<M>>) => void,
      onProgress?: (progress: SolveProgress) => void
    ): SolveHandle<SolutionOf<M>> {
      const bests: BestEvent<SolutionOf<M>>[] = [];
      let engineVersion = '';
      let steps = 0;
      let elapsedMs = 0;
      let settled = false;
      let resolve: (result: SolveResult<SolutionOf<M>>) => void;
      let reject: (problem: unknown) => void;
      const result = new Promise<SolveResult<SolutionOf<M>>>((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
      });

      const refuse = (problem: unknown): void => {
        if (settled) return;
        settled = true;
        reject(problem);
      };
      /** Ends the solve with the last best as its answer. */
      const finish = (cancelled: boolean, reproducible: boolean): void => {
        if (settled) return;
        settled = true;
        const last = bests.at(-1);
        if (last) {
          const { solution, score } = last;
          resolve({ solution, score, bests, steps, elapsedMs, cancelled, reproducible, engineVersion });
        } else if (cancelled) {
          reject(new EngineError('The solve was cancelled before the engine had an answer.', 'cancelled'));
          // Whoever cancels may have stopped listening: this is no error for the console.
          result.catch(() => {});
        } else {
          reject(new EngineError('The engine ended without an answer.', 'unavailable'));
        }
      };
      /** Runs a callback of the caller. When it throws, the solve ends and the caller gets its own error back. */
      const tell = (callback: () => void): void => {
        try {
          callback();
        } catch (problem) {
          abandon();
          refuse(problem);
        }
      };

      const abandon = pool.run({
        module,
        order: (source) => ({ type: 'solve', source, problem, options }),
        hear(message) {
          switch (message.type) {
            case 'begun':
              engineVersion = message.engineVersion;
              break;
            case 'best': {
              const best = message.event as BestEvent<SolutionOf<M>>;
              bests.push(best);
              steps = best.step;
              elapsedMs = best.elapsedMs;
              if (onBest) tell(() => onBest(best));
              break;
            }
            case 'progress':
              ({ steps, elapsedMs } = message);
              if (onProgress) tell(() => onProgress({ steps: message.steps, elapsedMs: message.elapsedMs }));
              break;
            case 'solved':
              ({ steps, elapsedMs } = message);
              finish(false, message.reproducible);
          }
        },
        fail: refuse,
      });

      return {
        result,
        cancel() {
          if (settled) return;
          abandon();
          finish(true, false);
        },
      };
    },

    score<M extends EngineModuleId>(module: M, problem: ProblemOf<M>, solution: SolutionOf<M>): Promise<EngineScore> {
      return new Promise<EngineScore>((resolve, reject) => {
        pool.run({
          module,
          order: (source) => ({ type: 'score', source, problem, solution }),
          hear: (message) => {
            if (message.type === 'scored') resolve(message.score);
          },
          fail: reject,
        });
      });
    },
  };
}
