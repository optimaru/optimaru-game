// What /engine-check/ runs: every module that has a sample, and the parts of the client that only a browser can
// prove. The end-to-end test runs `checkModule` under Node as well and compares the fingerprints, so a browser
// that computed another answer than Node fails the test.
import { hash32 } from '../rng.ts';
import type { Engine, EngineModuleId, EngineSample, EngineScore, SolutionOf, SolveResult } from './types.ts';
import { EngineError } from './types.ts';

/** The modules' samples: samples/<module>.ts. Adding the file is all it takes. */
export type SampleFiles = Record<string, () => Promise<unknown>>;

export interface ModuleCheck {
  engineVersion: string;
  score: EngineScore;
  steps: number;
  bests: number;
  /** Until the module was ready to solve, and the solve as the engine timed it. */
  loadMs: number;
  solveMs: number;
  /** See `fingerprint`. */
  fingerprint: string;
}

/**
 * A short hash of everything in an answer that has to be the same on every device: the steps, and every new
 * best with its step, score and solution. The times are left out.
 */
export function fingerprint(result: SolveResult<unknown>): string {
  const bests = result.bests.map(({ step, score, solution }) => [step, score.hard, score.medium, score.soft, solution]);
  return hash32(JSON.stringify([result.steps, bests]))
    .toString(16)
    .padStart(8, '0');
}

function expect(holds: boolean, what: string): void {
  if (!holds) throw new Error(what);
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Loads a module, solves its sample and lets the engine score the answer again. Throws when something is off. */
export async function checkModule<M extends EngineModuleId>(
  engine: Engine,
  module: M,
  sample: EngineSample<M>
): Promise<ModuleCheck> {
  const start = performance.now();
  await engine.preload(module);
  const loadMs = performance.now() - start;
  let heard = 0;
  const result = await engine.solve(module, sample.problem, sample.options, () => (heard += 1)).result;
  expect(heard === result.bests.length, `onBest was called ${heard} times for ${result.bests.length} new bests`);
  expect(result.reproducible === true, `the time limit ended the solve after ${result.steps} steps`);
  const score = await engine.score(module, sample.problem, result.solution);
  expect(same(score, result.score), `score() gives ${JSON.stringify(score)} for ${JSON.stringify(result.score)}`);
  return {
    engineVersion: result.engineVersion,
    score: result.score,
    steps: result.steps,
    bests: result.bests.length,
    loadMs,
    solveMs: result.elapsedMs,
    fingerprint: fingerprint(result),
  };
}

async function reasonOf(result: Promise<unknown>): Promise<string> {
  try {
    await result;
    return 'no error';
  } catch (problem) {
    return problem instanceof EngineError ? problem.reason : `another error: ${String(problem)}`;
  }
}

/** The promises of the client (client.ts), one check each, tried on one module. A check throws, or tells what it saw. */
export function clientChecks<M extends EngineModuleId>(
  engine: Engine,
  module: M,
  sample: EngineSample<M>
): { name: string; run: () => Promise<string> }[] {
  const { problem, options } = sample;
  const seed = options.seed ?? 0;
  const endless = { timeLimitMs: 60_000, seed };
  return [
    {
      name: 'solves run side by side',
      async run() {
        const seeds = [seed, seed + 1, seed + 2];
        const solve = (own: number) => engine.solve(module, problem, { ...options, seed: own }).result;
        const together = await Promise.all(seeds.map(solve));
        for (const [i, own] of seeds.entries()) {
          expect(fingerprint(await solve(own)) === fingerprint(together[i]), `seed ${own} gave two different answers`);
        }
        return `${seeds.length} at once, each with the answer it gives alone`;
      },
    },
    {
      name: 'progress is reported during a solve',
      async run() {
        const seen: number[] = [];
        const limit = { ...endless, timeLimitMs: 600 };
        const result = await engine.solve(module, problem, limit, undefined, ({ steps }) => seen.push(steps)).result;
        expect(seen.length >= 2, `${seen.length} reports in ${limit.timeLimitMs} ms`);
        expect(
          seen.every((steps, i) => i === 0 || steps > seen[i - 1]),
          `the steps went back: ${seen.join(', ')}`
        );
        expect(result.steps >= seen[seen.length - 1], 'the result has fewer steps than the last report');
        expect(result.reproducible === false, 'a solve that ran out of time calls itself reproducible');
        return `${seen.length} reports, ${result.steps} steps in ${Math.round(result.elapsedMs)} ms`;
      },
    },
    {
      name: 'cancel() ends a solve with its best so far',
      async run() {
        const start = performance.now();
        const result = await new Promise<SolveResult<SolutionOf<M>>>((resolve, reject) => {
          const handle = engine.solve(module, problem, endless, undefined, () => handle.cancel());
          handle.result.then(resolve, reject);
        });
        const took = performance.now() - start;
        expect(result.cancelled && result.bests.length > 0, 'the solve was not cancelled');
        expect(
          same(result.solution, result.bests[result.bests.length - 1].solution),
          'the answer is not the last best'
        );
        expect(took < 5000, `it took ${Math.round(took)} ms`);
        return `after ${result.steps} steps, ${Math.round(took)} ms in all`;
      },
    },
    {
      name: 'cancel() before the first answer',
      async run() {
        const handle = engine.solve(module, problem, endless);
        handle.cancel();
        const reason = await reasonOf(handle.result);
        expect(reason === 'cancelled', reason);
        return 'the promise rejects as "cancelled"';
      },
    },
    {
      name: 'a refused problem leaves the engine working',
      async run() {
        const reason = await reasonOf(engine.solve(module, {} as typeof problem, options).result);
        expect(reason === 'refused', reason);
        const result = await engine.solve(module, problem, options).result;
        expect(result.bests.length > 0, 'no answer afterwards');
        return 'the promise rejects as "refused", and the next solve answers';
      },
    },
  ];
}
