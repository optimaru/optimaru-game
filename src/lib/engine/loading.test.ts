// The loading module itself (public/engine/loading.*), run under Node and held against code that shares nothing
// with it: a check of the floor plan cell by cell, the engine's documented placement rule written again from its
// description, and two exact methods (every loading order; every floor plan).
import { describe, expect, it } from 'vitest';
import type { Rng } from '../rng.ts';
import { createRng } from '../rng.ts';
import { createNodeEngine } from './node.ts';
import sample from './samples/loading.ts';
import type { LoadingItem, LoadingPlacement, LoadingProblem, LoadingSolution, SolveResult } from './types.ts';
import { EngineError } from './types.ts';

const engine = createNodeEngine();

/** Far above what any solve here takes, also on a busy machine: only the step limit ends a search. */
const timeLimitMs = 60_000;

type Turning = 'all' | 'none' | 'some';
const turnings: readonly Turning[] = ['all', 'none', 'some'];

const LEFT_OUT: LoadingPlacement = { placed: false, x: 0, y: 0, dx: 0, dy: 0 };

const sum = (numbers: readonly number[]) => numbers.reduce((total, number) => total + number, 0);
const totalValue = (problem: LoadingProblem) => sum(problem.items.map((item) => item.value));
const totalArea = (problem: LoadingProblem) => sum(problem.items.map((item) => item.length * item.width));

/** The sizes along x and y a box may be put down with. */
function waysRound({ length, width, rotatable }: LoadingItem): [number, number][] {
  const given: [number, number] = [length, width];
  return rotatable && length !== width ? [given, [width, length]] : [given];
}

function box(rng: Rng, longest: number, turning: Turning): LoadingItem {
  const length = rng.int(1, longest);
  const width = rng.int(1, longest);
  const value = Math.max(1, Math.round(length * width * rng.float(0.7, 1.4)));
  return { length, width, value, rotatable: turning === 'all' || (turning === 'some' && rng.chance(0.5)) };
}

/** A board of the size a game uses: 10x6 to 12x8 cells, 10 to 20 boxes that cover 1.2 to 1.7 times the floor. */
function gameBoard(rng: Rng, turning: Turning): LoadingProblem {
  const [length, width] = rng.pick([
    [10, 6],
    [10, 8],
    [11, 7],
    [12, 7],
    [12, 8],
  ] as const);
  for (;;) {
    const items = Array.from({ length: rng.int(10, 20) }, () => box(rng, 4, turning));
    const problem = { length, width, items };
    const share = totalArea(problem) / (length * width);
    if (share >= 1.2 && share <= 1.7) return problem;
  }
}

/** A floor cut into `pieces` boxes, so that a plan without an empty cell exists; `turned`: handed over any way round. */
function cutBoard(rng: Rng, length: number, width: number, pieces: number, turned: boolean): LoadingProblem {
  const parts: [number, number][] = [[length, width]];
  while (parts.length < pieces) {
    // The largest piece is cut in two, across its longer side more often than not.
    parts.sort((a, b) => b[0] * b[1] - a[0] * a[1]);
    const [l, w] = parts.shift()!;
    if (rng.chance(l / (l + w)) ? l > 1 : w === 1) {
      const at = rng.int(1, l - 1);
      parts.push([at, w], [l - at, w]);
    } else {
      const at = rng.int(1, w - 1);
      parts.push([l, at], [l, w - at]);
    }
  }
  const items = parts.map(([l, w]) => {
    const [a, b] = turned && rng.chance(0.5) ? [w, l] : [l, w];
    return { length: a, width: b, value: l * w, rotatable: turned };
  });
  return { length, width, items: rng.shuffle(items) };
}

const anyOrder = (rng: Rng, problem: LoadingProblem) => rng.shuffle([...problem.items.keys()]);

/**
 * The value on the floor, after checking the whole answer against the rules: every box is listed once, stands
 * inside the floor in a size it may have, and shares no cell with another.
 */
function valueLoaded(problem: LoadingProblem, { order, placements }: LoadingSolution): number {
  expect([...order].sort((a, b) => a - b)).toEqual([...problem.items.keys()]);
  expect(placements).toHaveLength(problem.items.length);
  const cells = new Set<number>();
  let value = 0;
  for (const [i, item] of problem.items.entries()) {
    const place = placements[i]!;
    if (!place.placed) {
      expect(place).toEqual(LEFT_OUT);
      continue;
    }
    const { x, y, dx, dy } = place;
    expect(waysRound(item)).toContainEqual([dx, dy]);
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
    expect(x + dx).toBeLessThanOrEqual(problem.length);
    expect(y + dy).toBeLessThanOrEqual(problem.width);
    for (let a = x; a < x + dx; a++) for (let b = y; b < y + dy; b++) cells.add(a * problem.width + b);
    value += item.value;
  }
  const area = sum(placements.map((place) => place.dx * place.dy));
  expect(cells.size, 'cells covered once').toBe(area);
  return value;
}

/** The score as types.ts defines it: minus the value left out, and nothing else can go wrong. */
const scoreOf = (problem: LoadingProblem, loaded: number) => ({
  hard: 0,
  medium: 0,
  soft: loaded - totalValue(problem) || 0,
});

/**
 * Where a loading order puts every box, by the rule the engine documents for its decoder. A box goes to the first
 * free corner, by x and then y, where it fits. If it fits there both ways round, it takes the way that divides
 * the room up to the next box or wall into whole boxes along more axes, else the one shorter along x. Once down,
 * it adds its two far corners, each as it is and slid back to the next box or wall.
 */
function decode(problem: LoadingProblem, order: readonly number[]): LoadingPlacement[] {
  const placements = problem.items.map(() => LEFT_OUT);
  const down: { x: number; y: number; dx: number; dy: number }[] = [];
  let corners = [{ x: 0, y: 0 }];
  const holds = (at: number, from: number, size: number) => from <= at && at < from + size;
  for (const index of order) {
    let place: { x: number; y: number; dx: number; dy: number } | undefined;
    for (const { x, y } of corners) {
      const roomX =
        Math.min(problem.length, ...down.filter((b) => holds(y, b.y, b.dy) && b.x >= x).map((b) => b.x)) - x;
      const roomY = Math.min(problem.width, ...down.filter((b) => holds(x, b.x, b.dx) && b.y >= y).map((b) => b.y)) - y;
      let most = -1;
      for (const [dx, dy] of waysRound(problem.items[index]!).sort((a, b) => a[0] - b[0])) {
        if (x + dx > problem.length || y + dy > problem.width) continue;
        if (down.some((b) => x < b.x + b.dx && b.x < x + dx && y < b.y + b.dy && b.y < y + dy)) continue;
        const divided = Number(roomX % dx === 0) + Number(roomY % dy === 0);
        if (divided <= most) continue;
        most = divided;
        place = { x, y, dx, dy };
      }
      if (place) break;
    }
    if (!place) continue;
    const { x, y, dx, dy } = place;
    down.push(place);
    placements[index] = { placed: true, ...place };
    const [farX, farY] = [x + dx, y + dy];
    const backY = down.filter((b) => holds(farX, b.x, b.dx) && b.y + b.dy <= y).map((b) => b.y + b.dy);
    const backX = down.filter((b) => holds(farY, b.y, b.dy) && b.x + b.dx <= x).map((b) => b.x + b.dx);
    corners.push(
      { x: farX, y },
      { x: farX, y: Math.max(0, ...backY) },
      { x, y: farY },
      { x: Math.max(0, ...backX), y: farY }
    );
    corners = corners
      .filter((c) => c.x < problem.length && c.y < problem.width)
      .filter((c) => !down.some((b) => holds(c.x, b.x, b.dx) && holds(c.y, b.y, b.dy)))
      .sort((a, b) => a.x - b.x || a.y - b.y);
  }
  return placements;
}

const decodedValue = (problem: LoadingProblem, order: readonly number[]) =>
  sum(decode(problem, order).map((place, i) => (place.placed ? problem.items[i]!.value : 0)));

/** The most value any loading order leads to: all of them are tried. */
function bestOrder(problem: LoadingProblem): number {
  let best = 0;
  const extend = (order: number[]): void => {
    if (order.length === problem.items.length) best = Math.max(best, decodedValue(problem, order));
    for (const i of problem.items.keys()) if (!order.includes(i)) extend([...order, i]);
  };
  extend([]);
  return best;
}

/**
 * The most value any floor plan holds, whoever makes it. Cell by cell: the first cell not decided yet stays empty,
 * or is the near corner of an unused box, one way round or the other. For up to 30 cells.
 */
function bestPlan({ length, width, items }: LoadingProblem): number {
  const known = new Map<number, number>();
  const most = (decided: number, used: number): number => {
    let cell = 0;
    while (cell < length * width && decided & (1 << cell)) cell += 1;
    if (cell === length * width) return 0;
    const key = decided * 2 ** items.length + used;
    let best = known.get(key);
    if (best !== undefined) return best;
    best = most(decided | (1 << cell), used);
    for (const [i, item] of items.entries()) {
      if (used & (1 << i)) continue;
      for (const [dx, dy] of waysRound(item)) {
        if (Math.floor(cell / width) + dx > length || (cell % width) + dy > width) continue;
        let covered = 0;
        for (let a = 0; a < dx; a++) for (let b = 0; b < dy; b++) covered |= 1 << (cell + a * width + b);
        if (decided & covered) continue;
        best = Math.max(best, item.value + most(decided | covered, used | (1 << i)));
      }
    }
    known.set(key, best);
    return best;
  };
  return most(0, 0);
}

/** The most value whose boxes have no more cells than the floor, whatever their shapes: no plan can hold more. */
function areaBound({ length, width, items }: LoadingProblem): number {
  const best = new Array<number>(length * width + 1).fill(0);
  for (const item of items) {
    const area = item.length * item.width;
    for (let room = length * width; room >= area; room--) {
      best[room] = Math.max(best[room]!, best[room - area]! + item.value);
    }
  }
  return best.at(-1)!;
}

/** What must be the same on every run: everything but the times. */
function answerOf(result: SolveResult<LoadingSolution>) {
  const { solution, score, steps, cancelled, reproducible, engineVersion } = result;
  const bests = result.bests.map((best) => ({ step: best.step, score: best.score, solution: best.solution }));
  return { solution, score, steps, cancelled, reproducible, engineVersion, bests };
}

const turnable = (length: number, width: number, value = length * width): LoadingItem => ({
  length,
  width,
  value,
  rotatable: true,
});

/** Four boxes around a single cell: the smallest floor where the order alone does not lead to every plan. */
const pinwheel: LoadingProblem = {
  length: 5,
  width: 5,
  items: [turnable(3, 2), turnable(3, 2), turnable(3, 2), turnable(3, 2), turnable(1, 1)],
};

/** Four boxes that fit on the floor together, and none to turn: the placing rule alone keeps every order from it. */
const tucked: LoadingProblem = {
  length: 5,
  width: 3,
  items: [turnable(2, 2), turnable(3, 1), turnable(3, 1), turnable(1, 2)].map((item) => ({
    ...item,
    rotatable: false,
  })),
};

describe('the loading module', () => {
  it('gives the same answer for the same seed and step limit, on a used and on a new instance', async () => {
    const problem = gameBoard(createRng('loading/repeat'), 'some');
    const options = { timeLimitMs, stepLimit: 5_000, seed: 7 };
    const first = await engine.solve('loading', problem, options).result;
    const second = await engine.solve('loading', problem, options).result;
    const third = await createNodeEngine().solve('loading', problem, options).result;
    expect(first.reproducible).toBe(true);
    expect(answerOf(second)).toEqual(answerOf(first));
    expect(answerOf(third)).toEqual(answerOf(first));
    // Another seed is another search.
    const other = await engine.solve('loading', problem, { ...options, seed: 8 }).result;
    expect(answerOf(other)).not.toEqual(answerOf(first));
  });

  it('puts the boxes of any loading order where its documented rule says, and scores them so', async () => {
    const rng = createRng('loading/orders');
    const loaded = new Set<number>();
    for (let round = 0; round < 60; round++) {
      const problem = gameBoard(rng, rng.pick(turnings));
      for (let k = 0; k < 10; k++) {
        const order = anyOrder(rng, problem);
        const byHand = { order, placements: decode(problem, order) };
        const value = valueLoaded(problem, byHand);
        // The order alone is read: no placements, or wrong ones, change nothing.
        const placements = k % 2 === 0 ? [] : problem.items.map(() => LEFT_OUT);
        expect(await engine.score('loading', problem, { order, placements })).toEqual(scoreOf(problem, value));
        // Without time for a step, a complete start comes back as it is, with its places filled in.
        const result = await engine.solve('loading', problem, { timeLimitMs: 0, start: { order, placements } }).result;
        expect(result.solution).toEqual(byHand);
        expect(result.score).toEqual(scoreOf(problem, value));
        expect(result).toMatchObject({ steps: 0, reproducible: true, cancelled: false });
        expect(result.bests).toHaveLength(1);
        loaded.add(value);
      }
    }
    expect(loaded.size).toBeGreaterThan(20);
  });

  it('finds the best floor plan of small boards, among all orders and among all plans', async () => {
    const rng = createRng('loading/optimum');
    for (let round = 0; round < 45; round++) {
      const turning = turnings[round % turnings.length]!;
      const items = Array.from({ length: rng.int(4, 6) }, () => box(rng, 4, turning));
      const problem = { length: rng.int(4, 6), width: rng.int(3, 5), items };
      const optimum = bestPlan(problem);
      expect(bestOrder(problem)).toBe(optimum);
      const result = await engine.solve('loading', problem, { timeLimitMs, stepLimit: 2_000, seed: round }).result;
      expect(valueLoaded(problem, result.solution)).toBe(optimum);
      expect(result.score).toEqual(scoreOf(problem, optimum));
    }
  });

  it('cannot reach a plan that no loading order leads to: a hand can beat it', async () => {
    const options = { timeLimitMs, stepLimit: 5_000 };
    for (const [problem, plan, order] of [
      [pinwheel, 25, 19],
      [tucked, 12, 10],
    ] as const) {
      expect(bestPlan(problem)).toBe(plan);
      expect(bestOrder(problem)).toBe(order);
      const result = await engine.solve('loading', problem, options).result;
      expect(valueLoaded(problem, result.solution)).toBe(order);
    }
    // On the pinwheel it is the turning, which follows a rule and is not searched: with every box handed over the
    // right way round the engine fills the floor.
    const [across, along] = [turnable(3, 2), turnable(2, 3)].map((item) => ({ ...item, rotatable: false }));
    const turnedByHand = { ...pinwheel, items: [across!, along!, across!, along!, turnable(1, 1)] };
    const filled = await engine.solve('loading', turnedByHand, options).result;
    expect(valueLoaded(turnedByHand, filled.solution)).toBe(25);
  });

  it('loads a floor that was cut into pieces completely, and stops there', async () => {
    const rng = createRng('loading/cut');
    let searched = 0;
    for (let round = 0; round < 60; round++) {
      const [length, width] = rng.pick([
        [10, 6],
        [11, 7],
        [12, 8],
      ] as const);
      const problem = cutBoard(rng, length, width, rng.int(8, 20), round % 2 === 0);
      const result = await engine.solve('loading', problem, { timeLimitMs, stepLimit: 20_000 }).result;
      expect(valueLoaded(problem, result.solution)).toBe(length * width);
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: 0 });
      expect(result.steps).toBeLessThan(20_000);
      expect(result.reproducible).toBe(true);
      if (result.steps > 0) searched += 1;
    }
    expect(searched).toBeGreaterThan(20);
  });

  it('never claims more than the floor can hold on boards of game size, and mostly proves to have it all', async () => {
    const rng = createRng('loading/games');
    let proven = 0;
    for (let round = 0; round < 24; round++) {
      const problem = gameBoard(rng, turnings[round % turnings.length]!);
      const result = await engine.solve('loading', problem, { timeLimitMs, stepLimit: 5_000 }).result;
      const value = valueLoaded(problem, result.solution);
      const most = areaBound(problem);
      expect(value).toBeLessThanOrEqual(most);
      expect(result.score).toEqual(scoreOf(problem, value));
      expect(await engine.score('loading', problem, result.solution)).toEqual(result.score);
      if (value === most) proven += 1;
    }
    expect(proven).toBeGreaterThanOrEqual(18);
  });

  it('reports bests that climb to the result, each a whole answer', async () => {
    const rng = createRng('loading/bests');
    let longest = 0;
    for (let round = 0; round < 15; round++) {
      const problem = gameBoard(rng, rng.pick(turnings));
      const heard: unknown[] = [];
      const options = { timeLimitMs, stepLimit: 3_000, seed: round };
      const result = await engine.solve('loading', problem, options, (best) => heard.push(best)).result;
      expect(heard).toEqual(result.bests);
      expect(result.bests[0]!.step).toBe(0);
      for (const [k, best] of result.bests.entries()) {
        expect(best.score).toEqual(scoreOf(problem, valueLoaded(problem, best.solution)));
        expect(best.solution.placements).toEqual(decode(problem, best.solution.order));
        if (k === 0) continue;
        expect(best.score.soft).toBeGreaterThan(result.bests[k - 1]!.score.soft);
        expect(best.step).toBeGreaterThan(result.bests[k - 1]!.step);
        expect(best.elapsedMs).toBeGreaterThanOrEqual(result.bests[k - 1]!.elapsedMs);
      }
      expect(result.bests.at(-1)).toMatchObject({ score: result.score, solution: result.solution });
      longest = Math.max(longest, result.bests.length);
    }
    expect(longest).toBeGreaterThan(4);
  });

  it('searches on from a start, and loads what a start leaves out after it', async () => {
    const rng = createRng('loading/warm');
    for (let round = 0; round < 10; round++) {
      const problem = gameBoard(rng, rng.pick(turnings));
      const order = anyOrder(rng, problem);
      const options = { timeLimitMs, stepLimit: 2_000, start: { order, placements: [] } };
      const result = await engine.solve('loading', problem, options).result;
      expect(result.bests[0]).toMatchObject({ step: 0, solution: { order } });
      expect(result.score.soft).toBeGreaterThan(scoreOf(problem, decodedValue(problem, order)).soft);

      const some = { order: order.slice(0, 4), placements: [] };
      const completed = await engine.solve('loading', problem, { timeLimitMs: 0, start: some }).result;
      expect(completed.solution.order.slice(0, 4)).toEqual(some.order);
      expect(completed.score).toEqual(scoreOf(problem, valueLoaded(problem, completed.solution)));
    }
  });

  it('ends at its time limit when it has no step limit', async () => {
    // A busy machine can set the process aside until the time is up: a longer limit then shows the search.
    let steps = 0;
    for (let limit = 30; steps === 0 && limit < 5_000; limit *= 2) {
      const result = await engine.solve('loading', pinwheel, { timeLimitMs: limit }).result;
      expect(result.elapsedMs).toBeGreaterThanOrEqual(limit);
      expect(result.reproducible).toBe(false);
      expect(valueLoaded(pinwheel, result.solution)).toBe(19);
      steps = result.steps;
    }
    expect(steps).toBeGreaterThan(0);
  });

  it('copes with the smallest and the oddest boards', async () => {
    const options = { timeLimitMs, stepLimit: 200 };
    const solve = async (problem: LoadingProblem) => (await engine.solve('loading', problem, options).result).solution;
    expect(await solve({ length: 1, width: 1, items: [turnable(1, 1)] })).toEqual({
      order: [0],
      placements: [{ placed: true, x: 0, y: 0, dx: 1, dy: 1 }],
    });
    // Larger than the floor: it stays out, whatever the order.
    expect(await solve({ length: 3, width: 2, items: [turnable(4, 1)] })).toEqual({
      order: [0],
      placements: [LEFT_OUT],
    });
    // Fits only when turned, which it may or may not be.
    const long = turnable(1, 3);
    const turned = await solve({ length: 3, width: 1, items: [long] });
    expect(turned.placements).toEqual([{ placed: true, x: 0, y: 0, dx: 3, dy: 1 }]);
    const stiff = await solve({ length: 3, width: 1, items: [{ ...long, rotatable: false }] });
    expect(stiff.placements).toEqual([LEFT_OUT]);
    // The largest sizes and values the engine takes, in a real unit instead of cells.
    const huge = turnable(1_000_000, 600_000, 1_000_000);
    const floor = { length: 1_000_000, width: 1_000_000, items: [huge, { ...huge, value: 999_999 }] };
    expect((await solve(floor)).placements.map((place) => place.placed)).toEqual([true, false]);
    expect(await engine.score('loading', floor, { order: [1, 0], placements: [] })).toEqual({
      hard: 0,
      medium: 0,
      soft: -1_000_000,
    });
  });

  it('refuses what it cannot work with, says why, and works on', async () => {
    const options = { timeLimitMs: 1000, stepLimit: 100 };
    const item = turnable(3, 2);
    const withItem = (change: object) => ({ ...pinwheel, items: [item, { ...item, ...change }] });
    const badProblems: [unknown, string][] = [
      [undefined, 'problem is missing'],
      [{ ...pinwheel, length: 0 }, 'problem.length is 0: it must be a whole number from 1 to 1000000'],
      [{ ...pinwheel, width: 4.5 }, 'problem.width is 4.5'],
      [{ ...pinwheel, width: 1_000_001 }, 'problem.width is 1000001'],
      [{ ...pinwheel, height: 2 }, 'problem has a field "height"'],
      [{ length: 5, width: 5 }, 'problem.items is missing'],
      [{ ...pinwheel, items: [] }, 'problem.items is empty'],
      [{ ...pinwheel, items: Array.from({ length: 2001 }, () => item) }, 'problem.items has 2001 entries'],
      [{ ...pinwheel, items: [item, 7] }, 'problem.items[1] is 7: it must be an object'],
      [withItem({ length: -1 }), 'problem.items[1].length is -1'],
      [withItem({ width: '2' }), 'problem.items[1].width is the string "2"'],
      [withItem({ value: 0 }), 'problem.items[1].value is 0: it must be a whole number from 1 to 1000000'],
      [withItem({ value: 1_000_001 }), 'problem.items[1].value is 1000001'],
      [withItem({ value: Number.NaN }), 'problem.items[1].value is NaN'],
      [withItem({ rotatable: undefined }), 'problem.items[1].rotatable is missing: it must be true or false'],
      [withItem({ rotatable: 1 }), 'problem.items[1].rotatable is 1'],
      [withItem({ weight: 3 }), 'problem.items[1] has a field "weight"'],
    ];
    for (const [bad, message] of badProblems) {
      const solving = engine.solve('loading', bad as LoadingProblem, options).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
      await expect(solving, message).rejects.toMatchObject({ reason: 'refused' });
    }
    const badSolutions: [unknown, string][] = [
      [[0, 1, 2, 3, 4], 'is an array: it must be an object'],
      [{ placements: [] }, 'order is missing: it must be an array of whole numbers'],
      [{ order: [0, 1, 2, 3, 5] }, 'order[4] is 5: it must be a whole number from 0 to 4'],
      [{ order: [0, 1, 2, 3, -1] }, 'order[4] is -1'],
      [{ order: [0, 1, 2, 1, 4] }, 'order[3] is item 1, which order[1] loads already'],
      [{ order: [0, 1, 2, 3, 4], positions: [] }, 'has a field "positions"'],
    ];
    for (const [bad, message] of badSolutions) {
      const solution = bad as LoadingSolution;
      await expect(engine.score('loading', pinwheel, solution), message).rejects.toThrow(message);
      const solving = engine.solve('loading', pinwheel, { ...options, start: solution }).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
    }
    // The engine counts a box it is not told about nowhere, so an order to score must name them all.
    const incomplete = engine.score('loading', pinwheel, { order: [0, 1, 2, 4], placements: [] });
    await expect(incomplete).rejects.toThrow('solution.order does not list item 3 (it has 4 of the 5 items)');
    expect((await engine.solve('loading', pinwheel, options).result).score.soft).toBe(-6);
  });

  describe('with items that are fixed', () => {
    const at = (x: number, y: number, dx: number, dy: number): LoadingPlacement => ({ placed: true, x, y, dx, dy });
    const problem: LoadingProblem = {
      length: 4,
      width: 3,
      items: [
        { length: 2, width: 1, value: 2, rotatable: false },
        { length: 2, width: 3, value: 6, rotatable: true },
        { length: 1, width: 3, value: 3, rotatable: true },
      ],
    };

    it('loads around them and scores the floor plan', async () => {
      // The first item in the middle of the closed end: only the last one still fits, twice as far out as it could be.
      const board = { ...problem, fixed: [at(0, 1, 2, 1), null, null] };
      const { solution, score } = await engine.solve('loading', board, { timeLimitMs, stepLimit: 500 }).result;
      expect(solution.placements[0]).toEqual(at(0, 1, 2, 1));
      expect(solution.placements[1]!.placed).toBe(true);
      expect(score).toEqual({ hard: 0, medium: 0, soft: -3 });
      expect(await engine.score('loading', board, solution)).toEqual(score);
    });

    it('is the usual solve when nothing is fixed', async () => {
      const options = { timeLimitMs, stepLimit: 300, seed: 3 };
      const open = { ...sample.problem, fixed: sample.problem.items.map(() => null) };
      const [a, b] = [
        await engine.solve('loading', sample.problem, options).result,
        await engine.solve('loading', open, options).result,
      ];
      expect(b.solution).toEqual(a.solution);
      expect(b.steps).toBe(a.steps);
    });

    it('refuses places that cannot be', async () => {
      const refused: [(LoadingPlacement | null)[], string][] = [
        [[null, null], 'fixed has 2 entries: it must have 3'],
        [[at(0, 0, 1, 2), null, null], 'fixed[0] is 1 x 2: item 0 is 2 x 1 and may not be turned'],
        [[at(3, 0, 2, 1), null, null], 'reaches x = 5'],
        [[at(0, 0, 2, 1), at(1, 0, 2, 3), null], 'share a part of the floor'],
      ];
      for (const [fixed, message] of refused) {
        const solving = engine.solve('loading', { ...problem, fixed }, { timeLimitMs, stepLimit: 10 }).result;
        await expect(solving, message).rejects.toThrow(message);
      }
    });
  });

  it('solves its sample', async () => {
    const result = await engine.solve('loading', sample.problem, sample.options).result;
    expect(result.reproducible).toBe(true);
    // No plan can hold more, by area alone: this is the optimum.
    expect(valueLoaded(sample.problem, result.solution)).toBe(areaBound(sample.problem));
    // Worth a search: the construction falls short.
    expect(result.bests[0]!.score.soft).toBeLessThan(result.score.soft);
  });
});
