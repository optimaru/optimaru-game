// The real engine (public/engine/routing.wasm, in this process) against the checker: the engine's own score of an
// answer is exactly the number the checker gives it, and what the engine returns is an answer the checker accepts.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createNodeEngine } from '@/lib/engine/node';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import { baseline } from './baseline.ts';
import { check, compareOutcomes } from './check.ts';
import type { CheckResult } from './check.ts';
import { findInstance } from './data/catalog.ts';
import type { CatalogEntry } from './data/catalog.ts';
import { expectedEngineScore, fromEngineSolution, toEngineProblem, toEngineSolution } from './engine.ts';
import { parseInstance } from './instance.ts';
import type { Instance } from './instance.ts';
import { buildProblem } from './problem.ts';
import { allRules, rulesForSet, tenthsRules, xtwRules } from './rules.ts';
import { parseSolution } from './solution.ts';
import { entriesOf, hasFiles, missing, readCorpus } from './testing/corpus.ts';
import { randomSample, writeClassic, writeXtw } from './testing/samples.ts';

const wasm = fileURLToPath(new URL('../../public/engine/routing.wasm', import.meta.url));
const built = existsSync(wasm);
if (!built) console.info(`skipped: the engine module is not built (${wasm}). npm run engine:build makes it.`);
const engine = createNodeEngine();

/** Far beyond what any solve here takes, so only the step limit ends it. */
const FAR = 600_000;

/** Moves, swaps, reversals and customers left out: anything a search may pass through, nobody visited twice. */
function damage(routes: readonly (readonly number[])[], rng: Rng, times: number): number[][] {
  const copy = routes.map((route) => [...route]);
  for (let k = 0; k < times; k++) {
    const from = rng.pick(copy);
    if (from.length === 0) continue;
    const at = rng.int(0, from.length - 1);
    switch (rng.int(0, 3)) {
      case 0: {
        const [customer] = from.splice(at, 1);
        const to = rng.pick(copy);
        to.splice(rng.int(0, to.length), 0, customer);
        break;
      }
      case 1: {
        const to = rng.pick(copy);
        if (to.length === 0) break;
        const other = rng.int(0, to.length - 1);
        const customer = from[at];
        from[at] = to[other];
        to[other] = customer;
        break;
      }
      case 2:
        from.splice(at, from.length - at, ...from.slice(at).reverse());
        break;
      default:
        from.splice(at, 1);
    }
  }
  return copy;
}

describe.skipIf(!built)('the engine scores an answer as the checker does', () => {
  it('on random answers to instances of our own, good and broken, under both rules', async () => {
    const rng = createRng('parity');
    let feasible = 0;
    let broken = 0;
    for (let k = 0; k < 60; k++) {
      const n = rng.int(2, 60);
      const sample = randomSample(`parity-${k}`, n, { vehicles: n });
      const instance = parseInstance(writeClassic({ ...sample, capacity: rng.int(40, 200) }));
      for (const rules of allRules) {
        const problem = buildProblem(instance, rules);
        const input = toEngineProblem(problem, { vehicles: n });
        const routes = baseline(problem);
        for (const answer of [routes, damage(routes, rng, 2), damage(routes, rng, n)]) {
          const result = check(instance, rules, answer, { matrix: problem.matrix });
          const score = await engine.score('routing', input.problem, toEngineSolution(input, answer));
          expect(score).toEqual(expectedEngineScore(input, result));
          expect(score.hard === 0 && score.medium === 0).toBe(result.feasible);
          if (result.feasible) feasible += 1;
          else broken += 1;
        }
      }
    }
    expect(feasible).toBeGreaterThan(100);
    expect(broken).toBeGreaterThan(100);
  });
});

describe.skipIf(!built)('what the engine returns', () => {
  it('is feasible by the checker, scored as the checker counts, and no worse than the start', async () => {
    for (const [seed, n] of [
      ['solve-a', 12],
      ['solve-b', 40],
      ['solve-c', 90],
    ] as const) {
      const text = randomSample(seed, n, { vehicles: n });
      for (const rules of allRules) {
        const instance = parseInstance(rules === xtwRules ? writeXtw(text) : writeClassic(text));
        const problem = buildProblem(instance, rules);
        const input = toEngineProblem(problem);
        const first = baseline(problem);
        const before = check(instance, rules, first);
        for (const start of [undefined, toEngineSolution(input, first)]) {
          const solved = await engine.solve('routing', input.problem, {
            timeLimitMs: FAR,
            stepLimit: 1500,
            seed: 1,
            ...(start === undefined ? {} : { start }),
          }).result;
          const answer = fromEngineSolution(input, solved.solution);
          const after = check(instance, rules, answer.routes);
          expect(after.violations).toEqual([]);
          expect(answer).toMatchObject({ unassigned: [], fleetTooSmall: false });
          expect(solved.score).toEqual(expectedEngineScore(input, after));
          expect(compareOutcomes(rules, after, before).verdict).not.toBe('worse');
        }
      }
    }
  });

  it('is at least the start even when there is no time to search', async () => {
    const instance = parseInstance(writeXtw(randomSample('no-time', 50)));
    const problem = buildProblem(instance, xtwRules);
    const input = toEngineProblem(problem);
    const first = baseline(problem);
    const start = toEngineSolution(input, first);
    const solved = await engine.solve('routing', input.problem, { timeLimitMs: 0, start }).result;
    expect(fromEngineSolution(input, solved.solution).routes).toEqual(first);
  });

  it('leaves customers out when the fleet is too small, and the mapping says so', async () => {
    // Three customers of demand 60 for vehicles of 100: one route each.
    const depot = { x: 50, y: 50, demand: 0, ready: 0, due: 1000, service: 0 };
    const nodes = [depot, ...[10, 50, 90].map((x) => ({ ...depot, x, y: 10, demand: 60, service: 1 }))];
    const instance = parseInstance(writeXtw({ name: 'LAB-fleet', capacity: 100, vehicles: null, nodes }));
    const problem = buildProblem(instance, xtwRules);
    const solve = async (vehicles?: number) => {
      const input = toEngineProblem(problem, { vehicles });
      const solved = await engine.solve('routing', input.problem, { timeLimitMs: FAR, stepLimit: 200 }).result;
      return fromEngineSolution(input, solved.solution);
    };
    const short = await solve(2);
    expect(short).toMatchObject({ fleetTooSmall: true });
    expect(short.unassigned.length).toBe(1);
    expect(check(instance, xtwRules, short.routes).violations.map((violation) => violation.code)).toEqual([
      'customer-missing',
    ]);
    expect(await solve()).toMatchObject({ fleetTooSmall: false, unassigned: [] });
  });
});

const everything = entriesOf();
const files = hasFiles(everything, 'instance', 'solution');

describe.skipIf(!built || missing(files, 'the engine on the published instances'))('on the published instances', () => {
  const load = (entry: CatalogEntry): Instance => parseInstance(readCorpus(entry, 'instance'));

  it(
    'the engine gives all 456 best-known solutions, and damaged ones, the checker’s number',
    { timeout: 900_000 },
    async () => {
      const rng = createRng('parity-published');
      const differ: string[] = [];
      let same = 0;
      let broken = 0;
      for (const entry of everything) {
        const instance = load(entry);
        const rules = rulesForSet(entry.set);
        const problem = buildProblem(instance, rules);
        const input = toEngineProblem(problem);
        const best = parseSolution(readCorpus(entry, 'solution')).routes;
        for (const routes of [best, damage(best, rng, 1), damage(best, rng, 12)]) {
          const result: CheckResult = check(instance, rules, routes, { matrix: problem.matrix });
          const score = await engine.score('routing', input.problem, toEngineSolution(input, routes));
          const expected = expectedEngineScore(input, result);
          if (JSON.stringify(score) === JSON.stringify(expected)) same += 1;
          else differ.push(`${entry.name}: engine ${JSON.stringify(score)}, checker ${JSON.stringify(expected)}`);
          if (!result.feasible) broken += 1;
        }
      }
      expect(differ).toEqual([]);
      expect(same).toBe(3 * 456);
      expect(broken).toBeGreaterThan(456);
      console.info(`engine score = checker on ${same} answers to published instances, ${broken} of them broken`);
    }
  );

  it('a second of the engine gives a feasible answer, not worse than its start', { timeout: 300_000 }, async () => {
    for (const name of ['C101', 'R211', 'RC2_10_10', 'XTW-n101', 'XTW-n573', 'XTW-n1001']) {
      const entry = findInstance(name) as CatalogEntry;
      const instance = load(entry);
      const rules = rulesForSet(entry.set);
      const problem = buildProblem(instance, rules);
      const input = toEngineProblem(problem);
      const first = baseline(problem);
      const solved = await engine.solve('routing', input.problem, {
        timeLimitMs: 1000,
        seed: 0,
        start: toEngineSolution(input, first),
      }).result;
      const answer = fromEngineSolution(input, solved.solution);
      const after = check(instance, rules, answer.routes);
      expect(after.violations).toEqual([]);
      expect(solved.score).toEqual(expectedEngineScore(input, after));
      expect(rules.compare(after, check(instance, rules, first))).toBeLessThanOrEqual(0);
    }
    expect(tenthsRules.unit).toBe(10);
  });
});
