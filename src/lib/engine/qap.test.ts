// The qap module itself (public/engine/qap.*), run under Node and held against arithmetic and an exhaustive
// search that share nothing with it.
import { describe, expect, it } from 'vitest';
import type { Rng } from '../rng.ts';
import { createRng } from '../rng.ts';
import { fingerprint } from './check.ts';
import { createNodeEngine } from './node.ts';
import sample from './samples/qap.ts';
import type { BestEvent, EngineScore, QapProblem, QapSolution, SolveResult } from './types.ts';
import { EngineError } from './types.ts';

const engine = createNodeEngine();

/** Far above what any solve here takes, also on a busy machine: only the step limit ends a search. */
const timeLimitMs = 60_000;

const identity = (size: number): number[] => Array.from({ length: size }, (_, i) => i);

/** Rooms on a grid, walked along its lines, and teams that have something to do with each other or not. */
function office(rng: Rng, columns: number, rows: number, talks = 0.7): QapProblem {
  const size = columns * rows;
  const distance: number[] = [];
  const flow = new Array<number>(size * size).fill(0);
  for (let a = 0; a < size; a++) {
    for (let b = 0; b < size; b++) {
      distance.push(
        Math.abs((a % columns) - (b % columns)) + Math.abs(Math.floor(a / columns) - Math.floor(b / columns))
      );
      if (a < b && rng.chance(talks)) flow[a * size + b] = flow[b * size + a] = rng.int(1, 9);
    }
  }
  return { size, flow, distance };
}

/** Any two matrices: not symmetric, and with a diagonal. */
function anything(rng: Rng, size: number): QapProblem {
  const matrix = () => Array.from({ length: size * size }, () => (rng.chance(0.2) ? 0 : rng.int(0, 50)));
  return { size, flow: matrix(), distance: matrix() };
}

function anyLayout(rng: Rng, size: number): QapSolution {
  return { location: rng.shuffle(identity(size)) };
}

/** The sum over all ordered pairs (i, j), i = j included: a pair of teams counts twice, once each way. */
function costByHand({ size, flow, distance }: QapProblem, { location }: QapSolution): number {
  let cost = 0;
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size; j++) cost += flow[i * size + j]! * distance[location[i]! * size + location[j]!]!;
  }
  return cost;
}

function scoreByHand(problem: QapProblem, solution: QapSolution): EngineScore {
  return { hard: 0, medium: 0, soft: 0 - costByHand(problem, solution) };
}

/** The cheapest layout, by going through every permutation of the open teams, one after the other. */
function optimum({ size, flow, distance, fixed }: QapProblem): number {
  const location = Array.from({ length: size }, (_, i) => fixed?.[i] ?? -1);
  const taken = location.map((_, a) => location.includes(a));
  const settled = identity(size).filter((i) => location[i] !== -1);
  // The fixed teams come first, each at its place.
  const order = [...settled, ...identity(size).filter((i) => location[i] === -1)];
  let best = Infinity;
  const place = (k: number, cost: number): void => {
    if (k === size) {
      best = Math.min(best, cost);
      return;
    }
    const i = order[k]!;
    for (let a = 0; a < size; a++) {
      if (k < settled.length ? location[i] !== a : taken[a]) continue;
      let added = flow[i * size + i]! * distance[a * size + a]!;
      for (const j of order.slice(0, k)) {
        const b = location[j]!;
        added += flow[i * size + j]! * distance[a * size + b]! + flow[j * size + i]! * distance[b * size + a]!;
      }
      taken[a] = true;
      location[i] = a;
      place(k + 1, cost + added);
      if (k >= settled.length) taken[a] = false;
    }
  };
  place(0, 0);
  return best;
}

/** An unfinished layout: `count` teams, each in a room of its own. */
function unfinished(rng: Rng, size: number, count: number): number[] {
  const { location } = anyLayout(rng, size);
  const placed = rng.shuffle(identity(size)).slice(0, count);
  return location.map((room, i) => (placed.includes(i) ? room : -1));
}

/** What every single swap would add to the cost. */
function swaps(problem: QapProblem, { location }: QapSolution): number[] {
  const cost = costByHand(problem, { location });
  const changes: number[] = [];
  for (let i = 0; i < problem.size; i++) {
    for (let j = i + 1; j < problem.size; j++) {
      const swapped = [...location];
      [swapped[i], swapped[j]] = [swapped[j]!, swapped[i]!];
      changes.push(costByHand(problem, { location: swapped }) - cost);
    }
  }
  return changes;
}

/** The same office with the teams in another order: team k of the result is team order[k] of `problem`. */
function renumbered({ size, flow, distance }: QapProblem, order: readonly number[]): QapProblem {
  return { size, flow: order.flatMap((i) => order.map((j) => flow[i * size + j]!)), distance };
}

/** What must be the same on every run: everything but the times. */
function answerOf(result: SolveResult<QapSolution>) {
  const { solution, score, steps, cancelled, reproducible, engineVersion } = result;
  const bests = result.bests.map((best) => ({ step: best.step, score: best.score, solution: best.solution }));
  return { solution, score, steps, cancelled, reproducible, engineVersion, bests };
}

function expectLayout({ location }: QapSolution, size: number): void {
  expect([...location].sort((a, b) => a - b)).toEqual(identity(size));
}

function expectBestsToClimb(bests: readonly BestEvent<QapSolution>[], problem: QapProblem): void {
  expect(bests[0]?.step).toBe(0);
  for (const [k, best] of bests.entries()) {
    expectLayout(best.solution, problem.size);
    expect(best.score).toEqual(scoreByHand(problem, best.solution));
    if (k === 0) continue;
    const before = bests[k - 1]!;
    expect(best.step).toBeGreaterThan(before.step);
    expect(best.elapsedMs).toBeGreaterThanOrEqual(before.elapsedMs);
    expect(best.score.soft).toBeGreaterThan(before.score.soft);
  }
}

describe('the qap module', () => {
  it('gives the same answer for the same seed and step limit, on a used and on a new instance', async () => {
    const problem = office(createRng('qap/repeat'), 4, 3);
    const options = { timeLimitMs, stepLimit: 20_000, seed: 7 };
    const first = await engine.solve('qap', problem, options).result;
    const second = await engine.solve('qap', problem, options).result;
    const third = await createNodeEngine().solve('qap', problem, options).result;
    const other = await engine.solve('qap', problem, { ...options, seed: 8 }).result;
    expect(first.steps).toBe(20_000);
    expect(first.reproducible).toBe(true);
    expect(answerOf(second)).toEqual(answerOf(first));
    expect(answerOf(third)).toEqual(answerOf(first));
    // Another seed takes another way, so the comparison above means something.
    expect(answerOf(other)).not.toEqual(answerOf(first));
  });

  it('counts a pair of facilities twice, once in each direction', async () => {
    const distance = [0, 4, 4, 0];
    const layout = { location: [0, 1] };
    // 3 each way over a distance of 4: 2 x 12.
    expect((await engine.score('qap', { size: 2, flow: [0, 3, 3, 0], distance }, layout)).soft).toBe(-24);
    // One half of the matrix left empty counts the pair once.
    expect((await engine.score('qap', { size: 2, flow: [0, 3, 0, 0], distance }, layout)).soft).toBe(-12);
    // flow[i][j] goes with distance[location[i]][location[j]], not the other way round...
    const oneWay = { size: 2, flow: [0, 3, 2, 0], distance: [0, 4, 5, 0] };
    expect((await engine.score('qap', oneWay, layout)).soft).toBe(-(3 * 4 + 2 * 5));
    expect((await engine.score('qap', oneWay, { location: [1, 0] })).soft).toBe(-(3 * 5 + 2 * 4));
    // ... and the diagonals belong to the sum.
    const diagonal = { size: 2, flow: [7, 0, 0, 1], distance: [2, 0, 0, 3] };
    expect((await engine.score('qap', diagonal, layout)).soft).toBe(-(7 * 2 + 1 * 3));
    expect((await engine.score('qap', diagonal, { location: [1, 0] })).soft).toBe(-(7 * 3 + 1 * 2));
  });

  it('scores any layout as this file does, also with one-way flows and diagonals', async () => {
    const rng = createRng('qap/score');
    for (let round = 0; round < 400; round++) {
      const problem = round % 2 === 0 ? anything(rng, rng.int(1, 14)) : office(rng, rng.int(2, 4), rng.int(2, 4));
      const solution = anyLayout(rng, problem.size);
      expect(await engine.score('qap', problem, solution)).toEqual(scoreByHand(problem, solution));
    }
  });

  it('finds the cheapest layout of 6 to 9 rooms', async () => {
    const rng = createRng('qap/optimum');
    const grids = [[3, 2, 8], [4, 2, 8], [3, 3, 8]] as const; // prettier-ignore
    for (const [columns, rows, rounds] of grids) {
      for (let round = 0; round < rounds; round++) {
        const problem = office(rng, columns, rows, round % 2 === 0 ? 0.9 : 0.5);
        const result = await engine.solve('qap', problem, { timeLimitMs, stepLimit: 50_000 }).result;
        expectLayout(result.solution, problem.size);
        expect(result.score).toEqual({ hard: 0, medium: 0, soft: -optimum(problem) });
        expect(result.score).toEqual(scoreByHand(problem, result.solution));
        expect(result.score).toEqual(await engine.score('qap', problem, result.solution));
      }
    }
  });

  it('finds the cheapest layout with one-way flows and diagonals', async () => {
    const rng = createRng('qap/one-way');
    for (let round = 0; round < 10; round++) {
      const problem = anything(rng, 7);
      const result = await engine.solve('qap', problem, { timeLimitMs, stepLimit: 50_000 }).result;
      expect(result.score.soft).toBe(-optimum(problem));
    }
  });

  it('reports bests that climb to the result', async () => {
    const rng = createRng('qap/bests');
    let longest = 0;
    for (let round = 0; round < 20; round++) {
      const problem = office(rng, 4, 3);
      const heard: BestEvent<QapSolution>[] = [];
      const start = round % 2 === 0 ? {} : { start: anyLayout(rng, 12) };
      const options = { timeLimitMs, stepLimit: 5_000, seed: round, ...start };
      const result = await engine.solve('qap', problem, options, (best) => heard.push(best)).result;
      expect(heard).toEqual(result.bests);
      expectBestsToClimb(result.bests, problem);
      expect(result.bests.at(-1)).toMatchObject({ score: result.score, solution: result.solution });
      longest = Math.max(longest, result.bests.length);
    }
    expect(longest).toBeGreaterThan(8);
  });

  it('returns a start unchanged when it has no time', async () => {
    const rng = createRng('qap/start');
    for (let round = 0; round < 50; round++) {
      const problem = anything(rng, rng.int(6, 12));
      const start = anyLayout(rng, problem.size);
      const result = await engine.solve('qap', problem, { timeLimitMs: 0, start }).result;
      expect(result.solution).toEqual(start);
      expect(result.score).toEqual(scoreByHand(problem, start));
      expect(result).toMatchObject({ steps: 0, reproducible: true, cancelled: false });
      expect(result.bests).toHaveLength(1);
    }
  });

  it('begins with facility i at location i, and searches on from a start', async () => {
    const rng = createRng('qap/begin');
    const problem = office(rng, 3, 3);
    const nothing = await engine.solve('qap', problem, { timeLimitMs: 0 }).result;
    expect(nothing.solution).toEqual({ location: identity(9) });
    const start = anyLayout(rng, 9);
    const warm = await engine.solve('qap', problem, { timeLimitMs, stepLimit: 5_000, start }).result;
    expect(warm.bests[0]).toMatchObject({ step: 0, solution: start });
    expect(warm.score.soft).toBeGreaterThan(warm.bests[0]!.score.soft);
  });

  // What a game must know: the search swaps two facilities and never passes through a layout that costs more
  // than the one it began with. Where it begins decides whether it can get anywhere (engine/src/qap.cpp).
  it('stays where it begins when every swap costs more, unless the facilities are renumbered', async () => {
    const rng = createRng('qap/stuck');
    let found = 0;
    while (found < 3) {
      const problem = office(rng, 3, 2);
      const best = optimum(problem);
      const start = anyLayout(rng, 6);
      if (costByHand(problem, start) === best || swaps(problem, start).some((change) => change <= 0)) continue;
      found += 1;

      // Given as the start.
      const options = { timeLimitMs, stepLimit: 50_000 };
      const given = await engine.solve('qap', problem, { ...options, start }).result;
      expect(given.solution).toEqual(start);
      expect(given.bests).toHaveLength(1);

      // The same trap without a start: number the teams so that team i at location i is that layout.
      const order = identity(6).map((room) => start.location.indexOf(room));
      const trapped = renumbered(problem, order);
      expect(costByHand(trapped, { location: identity(6) })).toBe(costByHand(problem, start));
      const stuck = await engine.solve('qap', trapped, options).result;
      expect(stuck.solution).toEqual({ location: identity(6) });
      expect(stuck.score.soft).toBeLessThan(-best);

      // The way out is a numbering that begins badly: the costliest of a few.
      const orders = Array.from({ length: 20 }, () => rng.shuffle(identity(6)));
      const costOf = (candidate: number[]) => costByHand(renumbered(problem, candidate), { location: identity(6) });
      const worst = orders.reduce((a, b) => (costOf(b) > costOf(a) ? b : a));
      const free = await engine.solve('qap', renumbered(problem, worst), options).result;
      expect(free.score.soft).toBe(-best);
    }
  });

  describe('with facilities that are fixed', () => {
    it('finds the cheapest places for the others', async () => {
      const rng = createRng('qap/fixed');
      for (let round = 0; round < 60; round++) {
        const size = rng.int(4, 9);
        const board = round % 2 === 0 ? anything(rng, size) : office(rng, 2, Math.ceil(size / 2));
        // All of them, all but one, all but two, and any number that leaves at most seven.
        const rooms = board.size;
        const fixed = unfinished(rng, rooms, round < 15 ? rooms - (round % 3) : rng.int(Math.max(1, rooms - 7), rooms));
        const problem = { ...board, fixed };
        const result = await engine.solve('qap', problem, { timeLimitMs, stepLimit: 20_000 }).result;
        expect(result.score).toEqual({ hard: 0, medium: 0, soft: 0 - optimum(problem) });
        expectBestsToClimb(result.bests, board);
        for (const { solution } of result.bests) {
          for (const [i, room] of fixed.entries()) if (room !== -1) expect(solution.location[i]).toBe(room);
        }
        expect(await engine.score('qap', problem, result.solution)).toEqual(result.score);
      }
    });

    // However the teams are numbered, the search has a way out (see 'stays where it begins' above): the module gives the
    // open ones numbers of its own.
    it('is not caught where the open facilities would begin in the order of their numbers', async () => {
      const rng = createRng('qap/fixed/stuck');
      for (let found = 0; found < 5;) {
        const board = office(rng, 3, 3);
        const fixed = unfinished(rng, 9, rng.int(3, 5));
        const problem = { ...board, fixed };
        const free = identity(9).filter((room) => !fixed.includes(room));
        const inOrder = { location: fixed.map((room) => (room === -1 ? free.shift()! : room)) };
        const open = identity(9).filter((i) => fixed[i] === -1);
        const isStuck = open.every((i) =>
          open.every((j) => {
            const swapped = [...inOrder.location];
            [swapped[i], swapped[j]] = [swapped[j]!, swapped[i]!];
            return i === j || costByHand(board, { location: swapped }) > costByHand(board, inOrder);
          })
        );
        if (!isStuck || costByHand(board, inOrder) === optimum(problem)) continue;
        found += 1;
        const result = await engine.solve('qap', problem, { timeLimitMs, stepLimit: 20_000 }).result;
        expect(result.score.soft).toBe(0 - optimum(problem));
      }
    });

    const row: QapProblem = { size: 3, flow: [0, 5, 1, 5, 0, 2, 1, 2, 0], distance: [0, 1, 2, 1, 0, 1, 2, 1, 0] };

    it('takes no step when at most one is open, and the usual ones when nothing is fixed', async () => {
      const options = { timeLimitMs, stepLimit: 200 };
      for (const fixed of [
        [2, 0, 1],
        [2, -1, 1],
      ]) {
        const settled = await engine.solve('qap', { ...row, fixed }, options).result;
        expect(settled).toMatchObject({ solution: { location: [2, 0, 1] }, steps: 0, reproducible: true });
        expect(settled.score).toEqual(scoreByHand(row, { location: [2, 0, 1] }));
        expect(settled.bests).toHaveLength(1);
      }
      const nothing = new Array<number>(sample.problem.size).fill(-1);
      const open = await engine.solve('qap', { ...sample.problem, fixed: nothing }, sample.options).result;
      const usual = await engine.solve('qap', sample.problem, sample.options).result;
      expect(fingerprint(open)).toBe(fingerprint(usual));
    });

    it('takes a start and scores an answer only when they keep what is fixed', async () => {
      const problem = { ...row, fixed: [2, -1, -1] };
      const start = { location: [2, 1, 0] };
      const result = await engine.solve('qap', problem, { timeLimitMs: 0, start }).result;
      expect(result.solution).toEqual(start);
      expect(result.score).toEqual(scoreByHand(row, start));
      const other = { location: [1, 2, 0] };
      const message = 'location[0] is 1: it must be 2, as problem.fixed[0] says';
      await expect(engine.score('qap', problem, other)).rejects.toThrow(message);
      await expect(engine.solve('qap', problem, { timeLimitMs, start: other }).result).rejects.toThrow(message);
    });
  });

  it('copes with the smallest and the oddest problems', async () => {
    const options = { timeLimitMs, stepLimit: 200 };
    const cost = async (problem: QapProblem) => -(await engine.solve('qap', problem, options).result).score.soft;
    expect(await cost({ size: 1, flow: [2], distance: [3] })).toBe(6);
    expect(await cost({ size: 2, flow: [0, 3, 2, 0], distance: [0, 5, 4, 0] })).toBe(22);
    // Typed arrays do as well as arrays, and a cost of 2^53 - 1 is still exact.
    expect(await cost({ size: 2, flow: Int32Array.of(0, 3, 2, 0), distance: Float64Array.of(0, 5, 4, 0) })).toBe(22);
    const huge = { size: 2, flow: [0, Number.MAX_SAFE_INTEGER, 0, 0], distance: [0, 1, 1, 0] };
    expect(await cost(huge)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('refuses what it cannot work with, says why, and works on', async () => {
    const problem: QapProblem = { size: 3, flow: [0, 5, 1, 5, 0, 2, 1, 2, 0], distance: [0, 1, 2, 1, 0, 1, 2, 1, 0] };
    const options = { timeLimitMs: 1000, stepLimit: 100 };
    const big = 2 ** 30;
    const badProblems: [unknown, string][] = [
      ['nine rooms', 'problem is the string "nine rooms"'],
      [{ ...problem, size: 0 }, 'problem.size is 0'],
      [{ ...problem, size: '3' }, 'problem.size is the string "3"'],
      [{ ...problem, size: 2 }, 'problem.flow has 9 entries: it must have 4 (size x size)'],
      [{ ...problem, distance: [0, 1, 1, 0] }, 'problem.distance has 4 entries: it must have 9 (size x size)'],
      [{ ...problem, distance: [[0, 1, 2], [1, 0, 1], [2, 1, 0]] }, 'problem.distance has 3 entries'], // prettier-ignore
      [{ ...problem, flow: [0, -5, 1, 5, 0, 2, 1, 2, 0] }, 'problem.flow[1] is -5'],
      [{ ...problem, distance: [0, 1.5, 2, 1, 0, 1, 2, 1, 0] }, 'problem.distance[1] is 1.5'],
      [{ size: 3, flow: problem.flow }, 'problem.distance is missing'],
      [{ size: 2, flow: [0, big, 0, 0], distance: [0, big, 0, 0] }, 'a layout could cost more than'],
      [{ ...problem, walls: [] }, 'problem has a field "walls"'],
      [{ ...problem, fixed: [0, 1] }, 'problem.fixed has 2 entries: it must have 3 (one per facility)'],
      [{ ...problem, fixed: [0, 3, -1] }, 'problem.fixed[1] is 3: it must be a whole number from -1 to 2'],
      [{ ...problem, fixed: [0, 1.5, -1] }, 'problem.fixed[1] is 1.5'],
      [{ ...problem, fixed: [1, -1, 1] }, 'problem.fixed puts facilities 0 and 2 both at location 1'],
      [{ ...problem, fixed: {} }, 'problem.fixed is an object'],
    ];
    for (const [bad, message] of badProblems) {
      const solving = engine.solve('qap', bad as QapProblem, options).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
      await expect(solving, message).rejects.toMatchObject({ reason: 'refused' });
    }
    const badSolutions: [unknown, string][] = [
      [{ location: [0, 1] }, 'location has 2 entries: it must have 3 (one per facility)'],
      [{ location: [0, 1, 3] }, 'location[2] is 3'],
      [{ location: [0, 1, -1] }, 'location[2] is -1'],
      [{ location: [0, 2, 0] }, 'location puts facilities 0 and 2 both at location 0'],
      [{ room: [0, 1, 2] }, 'location is missing'],
      [null, 'is null: it must be an object'],
    ];
    for (const [bad, message] of badSolutions) {
      const solution = bad as QapSolution;
      await expect(engine.score('qap', problem, solution), message).rejects.toThrow(message);
      const solving = engine.solve('qap', problem, { ...options, start: solution }).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
    }
    expect((await engine.solve('qap', problem, options).result).score.soft).toBe(-optimum(problem));
  });

  it('solves its sample', async () => {
    const result = await engine.solve('qap', sample.problem, sample.options).result;
    expect(result.reproducible).toBe(true);
    expect(result.score).toEqual({ hard: 0, medium: 0, soft: -optimum(sample.problem) });
  });
});
