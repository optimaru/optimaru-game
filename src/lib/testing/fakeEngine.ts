// A stand-in for the engine in unit tests: small, deterministic, in-process. It implements the `Engine`
// contract of src/lib/engine/types.ts so that everything which takes an engine can be driven without
// WebAssembly. It is NOT the engine and is never imported by a page: a number shown to a visitor as the
// engine's always comes from the real module.
//
// A test says how each module answers (or uses `fakeRouting` below, a nearest-neighbour tour improved by
// 2-opt), and may hold solves back to decide when they end, make them fail, or cancel them.
import type {
  BestEvent,
  Engine,
  EngineModuleId,
  EngineScore,
  ProblemOf,
  RoutingProblem,
  RoutingSolution,
  SolutionOf,
  SolveHandle,
  SolveOptions,
  SolveResult,
} from '@/lib/engine/types';
import { EngineError } from '@/lib/engine/types';

/** What a fake solver returns: its new-best answers in order (the last is the result) and its steps. */
export interface FakeSolve<Solution> {
  bests: BestEvent<Solution>[];
  steps: number;
  elapsedMs: number;
  /** True for a solve that the time limit ended: the result is then not reproducible. */
  limitedByTime?: boolean;
}

export type FakeSolver<M extends EngineModuleId> = (
  problem: ProblemOf<M>,
  options: SolveOptions<SolutionOf<M>>
) => FakeSolve<SolutionOf<M>>;

export type FakeScorer<M extends EngineModuleId> = (problem: ProblemOf<M>, solution: SolutionOf<M>) => EngineScore;

export interface FakeEngineOptions {
  /** How each module solves. A module without an entry rejects with an EngineError. */
  solvers?: { [M in EngineModuleId]?: FakeSolver<M> };
  /** How each module scores a given answer. */
  scorers?: { [M in EngineModuleId]?: FakeScorer<M> };
  /** Reported as the engine version. Default "0.0.0-fake". */
  version?: string;
  /** True makes every solve reject, as when the module cannot be loaded. */
  broken?: boolean;
  /** True keeps every solve pending until `release()`. */
  hold?: boolean;
}

export interface FakeCall {
  module: EngineModuleId;
  options: SolveOptions<unknown>;
  cancelled: boolean;
}

export interface FakeEngine {
  engine: Engine;
  /** Every solve that was started, in order. */
  calls: FakeCall[];
  /** Ends the solves that are held back (see `hold`), or only the one that is `calls[index]`. */
  release(index?: number): void;
}

export function createFakeEngine(options: FakeEngineOptions = {}): FakeEngine {
  const version = options.version ?? '0.0.0-fake';
  const calls: FakeCall[] = [];
  /** The solves held back, by their place in `calls`. */
  const held = new Map<number, () => void>();

  const engine: Engine = {
    preload: () =>
      options.broken ? Promise.reject(new EngineError('The fake engine is broken.', 'unavailable')) : Promise.resolve(),

    solve<M extends EngineModuleId>(
      module: M,
      problem: ProblemOf<M>,
      solveOptions: SolveOptions<SolutionOf<M>>,
      onBest?: (event: BestEvent<SolutionOf<M>>) => void
    ): SolveHandle<SolutionOf<M>> {
      const call: FakeCall = { module, options: solveOptions, cancelled: false };
      calls.push(call);
      let finish: (() => void) | null = null;
      const result = new Promise<SolveResult<SolutionOf<M>>>((resolve, reject) => {
        const run = (): void => {
          finish = null;
          if (options.broken) return reject(new EngineError('The fake engine is broken.', 'unavailable'));
          const solver = options.solvers?.[module] as FakeSolver<M> | undefined;
          if (!solver) return reject(new EngineError(`The fake engine has no solver for "${module}".`));
          let solved: FakeSolve<SolutionOf<M>>;
          try {
            solved = solver(problem, solveOptions);
          } catch (problem) {
            return reject(problem instanceof Error ? problem : new EngineError(String(problem)));
          }
          // A cancelled solve ends with the best it had: here, its first.
          const bests = call.cancelled ? solved.bests.slice(0, 1) : solved.bests;
          const last = bests[bests.length - 1];
          if (!last) return reject(new EngineError('The fake solver returned no answer.'));
          if (!call.cancelled) for (const best of bests) onBest?.(best);
          resolve({
            solution: last.solution,
            score: last.score,
            bests,
            steps: call.cancelled ? last.step : solved.steps,
            elapsedMs: call.cancelled ? last.elapsedMs : solved.elapsedMs,
            cancelled: call.cancelled,
            reproducible: !call.cancelled && !solved.limitedByTime,
            engineVersion: version,
          });
        };
        if (options.hold) {
          finish = run;
          held.set(calls.indexOf(call), () => finish?.());
        } else {
          // Like the real one, never synchronously: the caller gets its handle first.
          queueMicrotask(run);
        }
      });
      return {
        result,
        cancel() {
          if (call.cancelled) return;
          call.cancelled = true;
          // A held solve ends at once when cancelled, as a real one does.
          finish?.();
        },
      };
    },

    score<M extends EngineModuleId>(module: M, problem: ProblemOf<M>, solution: SolutionOf<M>): Promise<EngineScore> {
      if (options.broken) return Promise.reject(new EngineError('The fake engine is broken.', 'unavailable'));
      const scorer = options.scorers?.[module] as FakeScorer<M> | undefined;
      if (!scorer) return Promise.reject(new EngineError(`The fake engine has no scorer for "${module}".`));
      try {
        return Promise.resolve(scorer(problem, solution));
      } catch (problem) {
        return Promise.reject(problem instanceof Error ? problem : new EngineError(String(problem)));
      }
    },
  };

  return {
    engine,
    calls,
    release(index) {
      for (const [at, finish] of [...held]) {
        if (index !== undefined && index !== at) continue;
        held.delete(at);
        finish();
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------------------
// A fake routing solver: one route, no capacity, no time windows (a plain loop through every customer), and the
// beginning of it `fixed` where the problem says so.

function routeLength(problem: RoutingProblem, route: readonly number[]): number {
  const n = problem.nodeCount;
  let total = 0;
  let from = 0;
  for (const node of route) {
    total += problem.matrix[from * n + node] ?? 0;
    from = node;
  }
  return route.length === 0 ? 0 : total + (problem.matrix[from * n] ?? 0);
}

/** The customers the first vehicle has been given already. */
function fixedOf(problem: RoutingProblem): readonly number[] {
  return Array.from(problem.fixed?.[0] ?? []);
}

/** Scores routes the way the real routing module does for a problem without capacity or time windows. */
export const fakeRoutingScore: FakeScorer<'routing'> = (problem, solution) => {
  const seen = new Set<number>();
  let soft = 0;
  for (const route of solution.routes) {
    for (const node of route) {
      if (!Number.isInteger(node) || node < 1 || node >= problem.nodeCount) {
        throw new EngineError(`Customer ${node} does not exist.`);
      }
      if (seen.has(node)) throw new EngineError(`Customer ${node} is visited twice.`);
      seen.add(node);
    }
    soft -= routeLength(problem, route);
  }
  if (!fixedOf(problem).every((node, i) => solution.routes[0]?.[i] === node)) {
    throw new EngineError('The routes do not begin with the customers of `fixed`.');
  }
  return { hard: 0, medium: -(problem.nodeCount - 1 - seen.size), soft };
};

/**
 * Nearest neighbour from the depot, then 2-opt moves. One step is one move looked at, so a small step limit
 * ends with a worse loop than a large one: enough to play a rematch in a test. Everything goes on the
 * first vehicle.
 */
export const fakeRouting: FakeSolver<'routing'> = (problem, options) => {
  const n = problem.nodeCount;
  const d = (a: number, b: number): number => problem.matrix[a * n + b] ?? 0;
  const stepLimit = options.stepLimit && options.stepLimit > 0 ? options.stepLimit : Infinity;

  // Nothing before this leg may change.
  const fixed = fixedOf(problem);
  let route: number[];
  if (options.start && options.start.routes[0] && options.start.routes[0].length === n - 1) {
    route = [...options.start.routes[0]];
  } else {
    route = [...fixed];
    const left = new Set<number>();
    for (let node = 1; node < n; node++) if (!route.includes(node)) left.add(node);
    let at = route.at(-1) ?? 0;
    while (left.size > 0) {
      let next = -1;
      for (const node of left) if (next === -1 || d(at, node) < d(at, next)) next = node;
      left.delete(next);
      route.push(next);
      at = next;
    }
  }

  const bests: BestEvent<RoutingSolution>[] = [];
  let steps = 0;
  const record = (): void => {
    const solution: RoutingSolution = {
      routes: [[...route], ...Array.from({ length: Math.max(0, problem.vehicles - 1) }, (): number[] => [])],
      unassigned: [],
    };
    bests.push({ step: steps, elapsedMs: steps / 1000, score: fakeRoutingScore(problem, solution), solution });
  };
  record();

  // tour[k] for k = 0..n: the depot, the customers in order, the depot again.
  const at = (k: number): number => (k === 0 || k === n ? 0 : (route[k - 1] as number));
  let improved = options.timeLimitMs > 0;
  while (improved && steps < stepLimit) {
    improved = false;
    for (let a = fixed.length; a < n - 1 && steps < stepLimit; a++) {
      for (let b = a + 2; b < n && steps < stepLimit; b++) {
        if (a === 0 && b === n - 1) continue;
        steps += 1;
        const gain = d(at(a), at(a + 1)) + d(at(b), at(b + 1)) - d(at(a), at(b)) - d(at(a + 1), at(b + 1));
        if (gain > 0) {
          // Reverse the stretch between the two legs.
          for (let i = a, j = b - 1; i < j; i++, j--) {
            const tmp = route[i] as number;
            route[i] = route[j] as number;
            route[j] = tmp;
          }
          record();
          improved = true;
        }
      }
    }
  }
  return { bests, steps, elapsedMs: steps / 1000 };
};
