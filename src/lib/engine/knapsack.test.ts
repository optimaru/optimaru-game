// The knapsack module itself (public/engine/knapsack.*), run under Node and held against arithmetic and an
// exact method that share nothing with it.
import { describe, expect, it } from 'vitest';
import type { Rng } from '../rng.ts';
import { createRng } from '../rng.ts';
import { fingerprint } from './check.ts';
import { createNodeEngine } from './node.ts';
import sample from './samples/knapsack.ts';
import type { BestEvent, EngineScore, KnapsackProblem, KnapsackSolution, SolveResult } from './types.ts';
import { EngineError } from './types.ts';

const engine = createNodeEngine();

/** Far above what any solve here takes, also on a busy machine: only the step limit ends a search. */
const timeLimitMs = 60_000;

type Kind = 'free' | 'close' | 'plus' | 'equal';

/** Values that have nothing to do with the weights, follow them loosely, are weight plus a constant, or equal them. */
const kinds: readonly Kind[] = ['free', 'close', 'plus', 'equal'];

function bag(rng: Rng, items: number, kind: Kind): KnapsackProblem {
  const weight = Array.from({ length: items }, () => rng.int(2, 30));
  const value = weight.map((w) => {
    if (kind === 'free') return rng.int(0, 60);
    if (kind === 'close') return Math.max(1, 2 * w + rng.int(-6, 6));
    return kind === 'plus' ? 2 * w + 10 : w;
  });
  const total = weight.reduce((sum, w) => sum + w, 0);
  return { weight, value, capacity: Math.floor((total * rng.int(30, 60)) / 100) };
}

function anySelection(rng: Rng, items: number): KnapsackSolution {
  const share = rng.next();
  return { selected: Array.from({ length: items }, () => (rng.chance(share) ? 1 : 0)) };
}

/** The score as types.ts defines it: the value taken, and as a penalty the weight above the capacity. */
function scoreByHand(problem: KnapsackProblem, { selected }: KnapsackSolution): EngineScore {
  let weight = 0;
  let value = 0;
  for (const [i, taken] of selected.entries()) {
    if (taken === 0) continue;
    weight += problem.weight[i]!;
    value += problem.value[i]!;
  }
  return { hard: Math.min(0, problem.capacity - weight), medium: 0, soft: value };
}

/** The most value that fits, by dynamic programming over the capacity; what is fixed stays as it is. */
function optimum(problem: KnapsackProblem): number {
  const best = new Array<number | undefined>(problem.capacity + 1).fill(0);
  for (let i = 0; i < problem.weight.length; i++) {
    const weight = problem.weight[i]!;
    const taken = problem.fixed?.[i] ?? -1;
    if (taken === 0) continue;
    for (let room = problem.capacity; room >= 0; room--) {
      const without = best[room - weight];
      const withIt = without === undefined ? undefined : without + problem.value[i]!;
      const here = taken === 1 ? undefined : best[room];
      best[room] = withIt === undefined || (here !== undefined && here >= withIt) ? here : withIt;
    }
  }
  return best[problem.capacity]!;
}

/** An unfinished packing within the limit: `count` items decided, about a third of them against taking them. */
function unfinished(rng: Rng, problem: KnapsackProblem, count: number): number[] {
  const fixed = Array.from({ length: problem.weight.length }, () => -1);
  let room = problem.capacity;
  for (const i of rng.shuffle([...fixed.keys()]).slice(0, count)) {
    fixed[i] = problem.weight[i]! <= room && rng.chance(0.65) ? 1 : 0;
    if (fixed[i] === 1) room -= problem.weight[i]!;
  }
  return fixed;
}

/** Items by value per weight, each taken while it fits; equal ones in item order. */
function greedy(problem: KnapsackProblem): KnapsackSolution {
  const density = Array.from({ length: problem.weight.length }, (_, i) => problem.value[i]! / problem.weight[i]!);
  const order = [...density.keys()].sort((a, b) => density[b]! - density[a]!);
  const selected = density.map(() => 0);
  let room = problem.capacity;
  for (const i of order) {
    if (problem.weight[i]! > room) continue;
    selected[i] = 1;
    room -= problem.weight[i]!;
  }
  return { selected };
}

/** What must be the same on every run: everything but the times. */
function answerOf(result: SolveResult<KnapsackSolution>) {
  const { solution, score, steps, cancelled, reproducible, engineVersion } = result;
  const bests = result.bests.map((best) => ({ step: best.step, score: best.score, solution: best.solution }));
  return { solution, score, steps, cancelled, reproducible, engineVersion, bests };
}

function expectBestsToClimb(bests: readonly BestEvent<KnapsackSolution>[], problem: KnapsackProblem): void {
  expect(bests[0]?.step).toBe(0);
  for (const [k, best] of bests.entries()) {
    expect(best.score).toEqual(scoreByHand(problem, best.solution));
    if (k === 0) continue;
    const before = bests[k - 1]!;
    expect(best.step).toBeGreaterThan(before.step);
    expect(best.elapsedMs).toBeGreaterThanOrEqual(before.elapsedMs);
    const gain = best.score.hard - before.score.hard || best.score.soft - before.score.soft;
    expect(gain).toBeGreaterThan(0);
  }
}

describe('the knapsack module', () => {
  it('gives the same answer for the same seed and step limit, on a used and on a new instance', async () => {
    const problem = bag(createRng('knapsack/repeat'), 25, 'close');
    const options = { timeLimitMs, stepLimit: 20_000, seed: 7 };
    const first = await engine.solve('knapsack', problem, options).result;
    const second = await engine.solve('knapsack', problem, options).result;
    const third = await createNodeEngine().solve('knapsack', problem, options).result;
    const other = await engine.solve('knapsack', problem, { ...options, seed: 8 }).result;
    expect(first.steps).toBe(20_000);
    expect(first.reproducible).toBe(true);
    expect(answerOf(second)).toEqual(answerOf(first));
    expect(answerOf(third)).toEqual(answerOf(first));
    // Another seed takes another way, so the comparison above means something.
    expect(answerOf(other)).not.toEqual(answerOf(first));
  });

  it('scores any selection as this file does', async () => {
    const rng = createRng('knapsack/score');
    let over = 0;
    for (let round = 0; round < 400; round++) {
      const problem = bag(rng, rng.int(1, 40), rng.pick(kinds));
      const solution = anySelection(rng, problem.weight.length);
      const byHand = scoreByHand(problem, solution);
      expect(await engine.score('knapsack', problem, solution)).toEqual(byHand);
      if (byHand.hard < 0) over += 1;
    }
    // Both sides of the limit were tried.
    expect(over).toBeGreaterThan(50);
    expect(over).toBeLessThan(350);
  });

  it('takes the most value that fits on boards of 12 to 25 items', async () => {
    const rng = createRng('knapsack/optimum');
    for (const items of [12, 14, 16, 20, 25]) {
      for (const kind of kinds) {
        for (let round = 0; round < 2; round++) {
          const problem = bag(rng, items, kind);
          const result = await engine.solve('knapsack', problem, { timeLimitMs, stepLimit: 50_000 }).result;
          expect(result.score).toEqual({ hard: 0, medium: 0, soft: optimum(problem) });
          expect(result.score).toEqual(scoreByHand(problem, result.solution));
          expect(result.score).toEqual(await engine.score('knapsack', problem, result.solution));
        }
      }
    }
  });

  it('reports bests that climb to the result', async () => {
    const rng = createRng('knapsack/bests');
    let longest = 0;
    for (let round = 0; round < 20; round++) {
      const problem = bag(rng, 20, rng.pick(kinds));
      const heard: BestEvent<KnapsackSolution>[] = [];
      // From nothing, and from everything at once, which is far over the limit.
      const everything = { selected: new Array<number>(20).fill(1) };
      const options = { timeLimitMs, stepLimit: 5_000, seed: round, ...(round % 2 === 1 && { start: everything }) };
      const result = await engine.solve('knapsack', problem, options, (best) => heard.push(best)).result;
      expect(heard).toEqual(result.bests);
      expectBestsToClimb(result.bests, problem);
      if (round % 2 === 1) expect(result.bests[0]!.solution).toEqual(everything);
      expect(result.bests.at(-1)).toMatchObject({ score: result.score, solution: result.solution });
      expect(result.score.hard).toBe(0);
      longest = Math.max(longest, result.bests.length);
    }
    expect(longest).toBeGreaterThan(3);
  });

  it('returns a start unchanged when it has no time, over the limit or not', async () => {
    const rng = createRng('knapsack/start');
    for (let round = 0; round < 50; round++) {
      const problem = bag(rng, rng.int(12, 25), rng.pick(kinds));
      const start = anySelection(rng, problem.weight.length);
      const result = await engine.solve('knapsack', problem, { timeLimitMs: 0, start }).result;
      expect(result.solution).toEqual(start);
      expect(result.score).toEqual(scoreByHand(problem, start));
      expect(result).toMatchObject({ steps: 0, reproducible: true, cancelled: false });
      expect(result.bests).toHaveLength(1);
    }
  });

  it('searches on from a start', async () => {
    const rng = createRng('knapsack/warm');
    for (let round = 0; round < 10; round++) {
      const problem = bag(rng, 16, rng.pick(kinds));
      const start = anySelection(rng, 16);
      const result = await engine.solve('knapsack', problem, { timeLimitMs, stepLimit: 50_000, start }).result;
      expect(result.bests[0]).toMatchObject({ step: 0, solution: start });
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: optimum(problem) });
    }
  });

  it('packs greedily by value per weight before its first step', async () => {
    const rng = createRng('knapsack/greedy');
    for (let round = 0; round < 50; round++) {
      const problem = bag(rng, rng.int(12, 25), rng.pick(kinds));
      const result = await engine.solve('knapsack', problem, { timeLimitMs: 0 }).result;
      expect(result.solution).toEqual(greedy(problem));
    }
  });

  describe('with items that are fixed', () => {
    it('finds the best way to go on from an unfinished packing', async () => {
      const rng = createRng('knapsack/fixed');
      for (let round = 0; round < 60; round++) {
        const items = rng.int(8, 20);
        const board = bag(rng, items, rng.pick(kinds));
        // All of them, all but one, and any number.
        const fixed = unfinished(rng, board, round < 12 ? items - (round % 2) : rng.int(0, items));
        const problem = { ...board, fixed };
        const result = await engine.solve('knapsack', problem, { timeLimitMs, stepLimit: 10_000 }).result;
        expect(result.score).toEqual({ hard: 0, medium: 0, soft: optimum(problem) });
        expectBestsToClimb(result.bests, board);
        for (const { solution } of result.bests) {
          for (const [i, taken] of fixed.entries()) if (taken !== -1) expect(solution.selected[i]).toBe(taken);
        }
        expect(await engine.score('knapsack', problem, result.solution)).toEqual(result.score);
      }
    });

    const problem: KnapsackProblem = { weight: [6, 4, 5], value: [9, 7, 8], capacity: 10 };

    it('takes no step when everything is fixed, and the usual ones when nothing is', async () => {
      const settled = await engine.solve('knapsack', { ...problem, fixed: [0, 1, 0] }, { timeLimitMs, stepLimit: 200 })
        .result;
      expect(settled).toMatchObject({ solution: { selected: [0, 1, 0] }, steps: 0, reproducible: true });
      expect(settled.score).toEqual({ hard: 0, medium: 0, soft: 7 });
      expect(settled.bests).toHaveLength(1);

      const nothing = Array.from(sample.problem.weight, () => -1);
      const open = await engine.solve('knapsack', { ...sample.problem, fixed: nothing }, sample.options).result;
      const usual = await engine.solve('knapsack', sample.problem, sample.options).result;
      expect(fingerprint(open)).toBe(fingerprint(usual));
    });

    it('takes a start and scores an answer only when they keep what is fixed', async () => {
      const board = { ...problem, fixed: [1, -1, 0] };
      const start = { selected: [1, 1, 0] };
      const result = await engine.solve('knapsack', board, { timeLimitMs: 0, start }).result;
      expect(result.solution).toEqual(start);
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: 16 });
      const others: [number[], string][] = [
        [[0, 1, 0], 'selected[0] is 0: it must be 1, as problem.fixed[0] says'],
        [[1, 0, 1], 'selected[2] is 1: it must be 0, as problem.fixed[2] says'],
      ];
      for (const [selected, message] of others) {
        const other = { selected };
        await expect(engine.score('knapsack', board, other)).rejects.toThrow(message);
        await expect(engine.solve('knapsack', board, { timeLimitMs, start: other }).result).rejects.toThrow(message);
      }
    });
  });

  it('copes with the smallest and the oddest bags', async () => {
    const options = { timeLimitMs, stepLimit: 200 };
    const taken = async (problem: KnapsackProblem) =>
      (await engine.solve('knapsack', problem, options).result).solution;
    expect(await taken({ weight: [3], value: [4], capacity: 3 })).toEqual({ selected: [1] });
    expect(await taken({ weight: [3], value: [4], capacity: 2 })).toEqual({ selected: [0] });
    expect(await taken({ weight: [3, 1], value: [4, 1], capacity: 0 })).toEqual({ selected: [0, 0] });
    // Typed arrays do as well as arrays, and a total of 2^53 - 1 is still exact.
    const typed = { weight: Int32Array.of(6, 4, 5), value: Float64Array.of(9, 7, 8), capacity: 10 };
    expect(await taken(typed)).toEqual({ selected: [1, 1, 0] });
    const huge = { weight: [1, 1], value: [Number.MAX_SAFE_INTEGER - 1, 1], capacity: 2 };
    expect(await engine.score('knapsack', huge, { selected: [1, 1] })).toEqual({
      hard: 0,
      medium: 0,
      soft: Number.MAX_SAFE_INTEGER,
    });
  });

  it('refuses what it cannot work with, says why, and works on', async () => {
    const problem: KnapsackProblem = { weight: [6, 4, 5], value: [9, 7, 8], capacity: 10 };
    const options = { timeLimitMs: 1000, stepLimit: 100 };
    const max = Number.MAX_SAFE_INTEGER;
    const badProblems: [unknown, string][] = [
      [undefined, 'problem is missing'],
      [{ weight: [], value: [], capacity: 10 }, 'problem.weight has 0 entries'],
      [{ ...problem, weight: [6, 0, 5] }, 'problem.weight[1] is 0'],
      [{ ...problem, weight: [6, 4.5, 5] }, 'problem.weight[1] is 4.5'],
      [{ ...problem, weight: [6, '4', 5] }, 'problem.weight[1] is the string "4"'],
      [{ ...problem, weight: 'six' }, 'problem.weight is the string "six"'],
      [{ ...problem, value: [9, 7] }, 'problem.value has 2 entries: it must have 3'],
      [{ ...problem, value: [9, 7, -8] }, 'problem.value[2] is -8'],
      [{ ...problem, value: [9, NaN, 8] }, 'problem.value[1] is NaN'],
      [{ ...problem, capacity: -1 }, 'problem.capacity is -1'],
      [{ weight: [1], value: [1] }, 'problem.capacity is missing'],
      [{ ...problem, volume: 3 }, 'problem has a field "volume"'],
      [{ ...problem, fixed: [1, 0] }, 'problem.fixed has 2 entries: it must have 3 (one per item, as in weight)'],
      [{ ...problem, fixed: [1, 0, 2] }, 'problem.fixed[2] is 2: it must be a whole number from -1 to 1'],
      [{ ...problem, fixed: [1, null, 0] }, 'problem.fixed[1] is null'],
      [{ ...problem, fixed: null }, 'problem.fixed is null'],
      [
        { ...problem, fixed: [1, -1, 1] },
        'problem.fixed takes items that weigh 11 together, more than problem.capacity',
      ],
      [{ weight: [max, 1], value: [1, 1], capacity: 1 }, 'problem.weight adds up to more than'],
      [{ weight: [1, 1], value: [max, 1], capacity: 1 }, 'problem.value adds up to more than'],
    ];
    for (const [bad, message] of badProblems) {
      const solving = engine.solve('knapsack', bad as KnapsackProblem, options).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
      await expect(solving, message).rejects.toMatchObject({ reason: 'refused' });
    }
    const badSolutions: [unknown, string][] = [
      [{ selected: [1, 0] }, 'selected has 2 entries: it must have 3 (one per item)'],
      [{ selected: [1, 0, 2] }, 'selected[2] is 2'],
      [{ selected: [1, 0, -1] }, 'selected[2] is -1'],
      [{ selected: [true, false, false] }, 'selected[0] is true'],
      [{}, 'selected is missing'],
      [[1, 0, 0], 'is an array: it must be an object'],
    ];
    for (const [bad, message] of badSolutions) {
      const solution = bad as KnapsackSolution;
      await expect(engine.score('knapsack', problem, solution), message).rejects.toThrow(message);
      const solving = engine.solve('knapsack', problem, { ...options, start: solution }).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
    }
    expect((await engine.solve('knapsack', problem, options).result).score.soft).toBe(16);
  });

  it('solves its sample', async () => {
    const result = await engine.solve('knapsack', sample.problem, sample.options).result;
    expect(result.reproducible).toBe(true);
    expect(result.score).toEqual({ hard: 0, medium: 0, soft: optimum(sample.problem) });
    // Worth a search: the greedy packing falls short.
    expect(result.bests[0]!.score.soft).toBeLessThan(result.score.soft);
  });
});
