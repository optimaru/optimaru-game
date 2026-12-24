// The engine under Node: the same modules the site runs in Web Workers (public/engine/), called in this process.
// For unit tests and scripts. A solve blocks the thread until it ends, so nothing else runs meanwhile, timers
// included; `cancel()` therefore works from inside `onBest` and `onProgress` only (or before the solve began).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ModuleGlue, ModuleInstance } from './module.ts';
import { instantiate, messageOf } from './module.ts';
import type { BestEvent, Engine, EngineModuleId, ProblemOf, SolutionOf, SolveOptions, SolveResult } from './types.ts';
import { EngineError } from './types.ts';

export interface NodeEngineOptions {
  /** The folder that holds the modules. Default: public/engine/ of this repository. */
  directory?: string;
}

/** An `Engine` that runs in this process. Each one has its own instance of every module it is asked for. */
export function createNodeEngine(options: NodeEngineOptions = {}): Engine {
  const directory = options.directory ?? fileURLToPath(new URL('../../../public/engine/', import.meta.url));
  const instances = new Map<EngineModuleId, Promise<ModuleInstance>>();

  async function load(module: EngineModuleId): Promise<ModuleInstance> {
    const file = path.join(directory, module);
    try {
      const [glue, wasm] = await Promise.all([
        import(/* @vite-ignore */ pathToFileURL(`${file}.mjs`).href) as Promise<ModuleGlue>,
        readFile(`${file}.wasm`).then((bytes) => WebAssembly.compile(bytes)),
      ]);
      return await instantiate(glue, wasm);
    } catch (problem) {
      throw new EngineError(`The engine module "${module}" could not be loaded: ${messageOf(problem)}`, 'unavailable');
    }
  }

  /** The module's instance; a new one after a failed load or a trap. */
  async function instanceOf(module: EngineModuleId): Promise<ModuleInstance> {
    const known = instances.get(module);
    if (known) {
      const instance = await known;
      if (instance.usable) return instance;
      if (instances.get(module) !== known) return instanceOf(module);
    }
    const loading = load(module);
    instances.set(module, loading);
    loading.catch(() => {
      if (instances.get(module) === loading) instances.delete(module);
    });
    return loading;
  }

  return {
    async preload(module) {
      await instanceOf(module);
    },

    solve<M extends EngineModuleId>(
      module: M,
      problem: ProblemOf<M>,
      solveOptions: SolveOptions<SolutionOf<M>>,
      onBest?: (event: BestEvent<SolutionOf<M>>) => void,
      onProgress?: (progress: { steps: number; elapsedMs: number }) => void
    ) {
      let cancelled = false;

      const run = async (): Promise<SolveResult<SolutionOf<M>>> => {
        const instance = await instanceOf(module);
        if (cancelled) throw new EngineError('The solve was cancelled before it began.', 'cancelled');
        const bests: BestEvent<SolutionOf<M>>[] = [];
        // A callback that throws ends the solve, and its error is the caller's to see.
        let thrown: { problem: unknown } | undefined;
        const goesOn = (callback: () => void): boolean => {
          if (cancelled || thrown) return false;
          try {
            callback();
          } catch (problem) {
            thrown = { problem };
          }
          return !cancelled && !thrown;
        };
        const solved = instance.solve(problem, solveOptions, {
          onBest(event) {
            const best = event as BestEvent<SolutionOf<M>>;
            bests.push(best);
            return goesOn(() => onBest?.(best));
          },
          onProgress: (steps, elapsedMs) => goesOn(() => onProgress?.({ steps, elapsedMs })),
        });
        if (thrown) throw thrown.problem;
        const last = bests.at(-1);
        if (!last) throw new EngineError('The engine ended without an answer.', 'unavailable');
        return {
          solution: last.solution,
          score: last.score,
          bests,
          steps: solved.steps,
          elapsedMs: solved.elapsedMs,
          cancelled,
          reproducible: solved.reproducible,
          engineVersion: instance.version.engine,
        };
      };

      return {
        result: run(),
        cancel() {
          cancelled = true;
        },
      };
    },

    async score(module, problem, solution) {
      return (await instanceOf(module)).score(problem, solution);
    },
  };
}
