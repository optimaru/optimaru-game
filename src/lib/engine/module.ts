// A compiled engine module as JavaScript sees it, and the few lines everybody who runs one shares: the worker of
// the site (worker.ts) and the in-process engine of the tests (node.ts). docs/engine.md describes the contract;
// engine/src/common.hpp is its other side.
import type { EngineScore } from './types.ts';
import { EngineError } from './types.ts';

/** What the functions of a module answer when they refuse: no C++ exception crosses into JavaScript. */
interface Refusal {
  error: string;
}

/** A new best, as a module reports it: a BestEvent of the module's solution type. */
export interface RawBest {
  step: number;
  elapsedMs: number;
  score: EngineScore;
  solution: unknown;
}

/** Called during a solve, on its thread. Answering false ends the solve there. They must not throw. */
export interface ModuleHooks {
  onBest?: (event: RawBest) => boolean;
  onProgress?: (steps: number, elapsedMs: number) => boolean;
}

/** What a module's solve() answers. The last best it reported is the answer; it is not repeated here. */
export interface ModuleSolved {
  steps: number;
  elapsedMs: number;
  /** A hook answered false. */
  stopped: boolean;
  /** SolveResult.reproducible. */
  reproducible: boolean;
}

export interface ModuleVersion {
  /** The module's name, "routing". */
  module: string;
  /** The optimaru release, "0.20.0". */
  engine: string;
  commit: string;
  emscripten: string;
  /** The input hash of the build (public/engine/<module>.json): the .mjs exports the same as `buildId`. */
  build: string;
}

interface ModuleExports {
  solve(problem: unknown, options: unknown, hooks: ModuleHooks): ModuleSolved | Refusal;
  score(problem: unknown, solution: unknown): { score: EngineScore } | Refusal;
  version(): ModuleVersion;
}

/** What `import('.../<module>.mjs')` gives. */
export interface ModuleGlue {
  default(options: {
    instantiateWasm(
      imports: WebAssembly.Imports,
      done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void
    ): object;
  }): Promise<ModuleExports>;
  buildId: string;
}

export function messageOf(problem: unknown): string {
  return problem instanceof Error ? problem.message : String(problem);
}

/** One instance of a module: its own memory, one problem at a time. */
export class ModuleInstance {
  readonly version: ModuleVersion;
  /**
   * False once the module has trapped (a bug, or a call stack that ran out): its memory is then in no defined
   * state, so the instance is not called again and its owner takes a new one.
   */
  usable = true;
  readonly #exports: ModuleExports;
  readonly #memory: WebAssembly.Memory | undefined;

  constructor(exports: ModuleExports, memory: WebAssembly.Memory | undefined) {
    this.#exports = exports;
    this.#memory = memory;
    this.version = exports.version();
  }

  /** What the instance holds now. A WebAssembly memory only grows. */
  get memoryBytes(): number {
    return this.#memory?.buffer.byteLength ?? 0;
  }

  /** Solves on this thread. Throws an EngineError when the engine refuses. */
  solve(problem: unknown, options: unknown, hooks: ModuleHooks): ModuleSolved {
    return this.#call(() => this.#exports.solve(problem, options, hooks));
  }

  score(problem: unknown, solution: unknown): EngineScore {
    return this.#call(() => this.#exports.score(problem, solution)).score;
  }

  #call<Answer extends object>(run: () => Answer | Refusal): Answer {
    let answer: Answer | Refusal;
    try {
      answer = run();
    } catch (trap) {
      this.usable = false;
      throw new EngineError(`The engine stopped with a fault: ${messageOf(trap)}`, 'unavailable');
    }
    if ('error' in answer) throw new EngineError(answer.error, 'refused');
    return answer;
  }
}

/** Makes an instance from a module's .mjs and its compiled .wasm. Throws when the two are not of one build. */
export async function instantiate(glue: ModuleGlue, wasm: WebAssembly.Module): Promise<ModuleInstance> {
  let memory: WebAssembly.Memory | undefined;
  const exports = await new Promise<ModuleExports>((resolve, reject) => {
    glue
      .default({
        // The factory never settles when this fails, so the failure takes a way of its own.
        instantiateWasm(imports, done) {
          WebAssembly.instantiate(wasm, imports).then((instance) => {
            memory = Object.values(instance.exports).find((value) => value instanceof WebAssembly.Memory);
            done(instance, wasm);
          }, reject);
          return {};
        },
      })
      .then(resolve, reject);
  });
  const instance = new ModuleInstance(exports, memory);
  if (instance.version.build !== glue.buildId) {
    throw new Error(`the .mjs (${glue.buildId}) and the .wasm (${instance.version.build}) are of different builds`);
  }
  return instance;
}
