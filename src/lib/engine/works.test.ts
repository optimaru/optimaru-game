// The works module itself, run under Node and held against the definition of its problem (bookPlan of
// src/lib/testing/worksBooks.ts) and against trying everything.
import { describe, expect, it } from 'vitest';
import { createNodeEngine } from '@/lib/engine/node';
import type { BestEvent, EngineScore, SolveResult, WorksOrder, WorksProblem, WorksSolution } from '@/lib/engine/types';
import { EngineError } from '@/lib/engine/types';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import { bookPlan } from '@/lib/testing/worksBooks';

type Kind = WorksProblem['kind'];
const kinds: readonly Kind[] = ['calendars', 'orders'];

/** Far above what any solve here takes, also on a busy machine: only the step limit ends a search. */
const timeLimitMs = 60_000;

interface Size {
  days: number;
  rows: number;
  orders: number;
}

/** A problem as wild as the contract allows, up to a size. */
function randomProblem(rng: Rng, kind: Kind, most: Size = { days: 6, rows: 5, orders: 14 }): WorksProblem {
  const days = rng.int(1, most.days);
  const [colours, regions] = [rng.int(1, most.rows), rng.int(1, most.rows)];
  const list = (length: number, lo: number, hi: number): number[] => Array.from({ length }, () => rng.int(lo, hi));
  const timed = kind === 'orders' && rng.chance(0.7);
  const roomy = rng.chance(0.5);
  const orders = Array.from({ length: rng.int(1, most.orders) }, (): WorksOrder => {
    const cost = Array.from({ length: days * days }, () => (rng.chance(0.3) ? -1 : rng.int(0, 60)));
    if (cost.every((entry) => entry < 0)) cost[rng.int(0, cost.length - 1)] = rng.int(0, 60);
    return {
      colour: rng.int(0, colours - 1),
      region: rng.int(0, regions - 1),
      cost,
      ...(kind === 'orders' && rng.chance(0.5) && { leftOutCost: rng.int(0, 90) }),
      ...(timed && rng.chance(0.9) && { makeMinutes: rng.int(0, 70) }),
      ...(timed && rng.chance(0.9) && { dropMinutes: rng.int(0, 70) }),
    };
  });
  return {
    kind,
    days,
    colours,
    regions,
    runCost: list(colours, 0, 30),
    tripCost: list(regions, 0, 30),
    runsPerDay: list(days, roomy ? colours : 0, colours),
    tripsPerDay: list(days, roomy ? regions : 0, regions),
    orders,
    ...(timed && {
      time: {
        runMinutes: list(colours, 0, 40),
        tripMinutes: list(regions, 0, 60),
        lineMinutes: list(days, 0, 150),
        truckMinutes: list(days, 0, 120),
        lineOvertimeCost: rng.int(0, 3),
        truckOvertimeCost: rng.int(0, 3),
        lineOvertimeMax: rng.int(0, 60),
        truckOvertimeMax: rng.int(0, 60),
      },
    }),
  };
}

/** The slots an order may take: make * days + ship. */
const possible = (order: WorksOrder): number[] =>
  Array.from(order.cost).flatMap((cost, slot) => (cost < 0 ? [] : [slot]));

function randomSolution(problem: WorksProblem, rng: Rng): WorksSolution {
  const { days, colours, regions, orders } = problem;
  const chance = rng.pick([0.3, 0.6, 0.9]);
  const calendar = (rows: number): number[] => Array.from({ length: rows * days }, () => (rng.chance(chance) ? 1 : 0));
  const calendars = { runs: calendar(colours), trips: calendar(regions) };
  if (problem.kind === 'calendars') return { ...calendars, make: [], ship: [] };
  // The calendars of a plan of orders are not read: nonsense will do.
  const slots = orders.map((order) => (rng.chance(0.2) ? -1 : rng.pick(possible(order))));
  return { ...calendars, ...daysOf(slots, days) };
}

const daysOf = (slots: readonly number[], days: number): { make: number[]; ship: number[] } => ({
  make: slots.map((slot) => (slot < 0 ? -1 : Math.floor(slot / days))),
  ship: slots.map((slot) => (slot < 0 ? -1 : slot % days)),
});

/** Above 0 when `a` is the better score. */
const compare = (a: EngineScore, b: EngineScore): number => a.hard - b.hard || a.medium - b.medium || a.soft - b.soft;

/** Some switches that are kept on, no more on a day than there is room for. */
function randomKept(rng: Rng, rows: number, room: ArrayLike<number>): number[] {
  const days = room.length;
  const kept = new Array<number>(rows * days).fill(0);
  for (let day = 0; day < days; day++) {
    const some = rng.shuffle(Array.from({ length: rows }, (_, row) => row)).slice(0, rng.int(0, room[day]!));
    for (const row of some) kept[row * days + day] = 1;
  }
  return kept;
}

/** Whether every switch that is kept is on. */
const holds = (calendar: readonly number[], kept: ArrayLike<number> | undefined): boolean =>
  Array.from(kept ?? []).every((on, i) => on <= calendar[i]!);

/** The best score there is, by trying every solution of a small problem. */
function bestOfAll(problem: WorksProblem): EngineScore {
  const { days, colours, regions, orders, fixedRuns, fixedTrips, keptRuns, keptTrips } = problem;
  let best: EngineScore = { hard: -Infinity, medium: 0, soft: 0 };
  const look = (solution: WorksSolution): void => {
    const { score } = bookPlan(problem, solution);
    if (compare(score, best) > 0) best = score;
  };
  if (problem.kind === 'calendars') {
    const every = (rows: number, fixed?: ArrayLike<number>, kept?: ArrayLike<number>): number[][] =>
      fixed
        ? [Array.from(fixed)]
        : Array.from({ length: 2 ** (rows * days) }, (_, code) =>
            Array.from({ length: rows * days }, (_unused, i) => Math.floor(code / 2 ** i) % 2)
          ).filter((calendar) => holds(calendar, kept));
    const allTrips = every(regions, fixedTrips, keptTrips);
    for (const runs of every(colours, fixedRuns, keptRuns))
      for (const trips of allTrips) look({ runs, trips, make: [], ship: [] });
    return best;
  }
  const slots: number[] = [];
  const choose = (i: number): void => {
    if (i === orders.length) {
      look({ runs: [], trips: [], ...daysOf(slots, days) });
      return;
    }
    for (const slot of [-1, ...possible(orders[i]!)]) {
      slots[i] = slot;
      choose(i + 1);
    }
  };
  choose(0);
  return best;
}

/** What must be the same on every run: everything but the times. */
const answerOf = ({ solution, score, steps, reproducible, bests }: SolveResult<WorksSolution>) => ({
  solution,
  score,
  steps,
  reproducible,
  bests: bests.map((best) => ({ step: best.step, score: best.score, solution: best.solution })),
});

/** The smallest problem worth the name: two colours, two regions, two days, two orders. */
const small: WorksProblem = {
  kind: 'calendars',
  days: 2,
  colours: 2,
  regions: 2,
  runCost: [5, 5],
  tripCost: [4, 7],
  runsPerDay: [1, 1],
  tripsPerDay: [1, 1],
  orders: [
    { colour: 0, region: 0, cost: [0, 6, -1, 6] },
    { colour: 1, region: 1, cost: [3, 3, -1, 0] },
  ],
};
const smallPlan: WorksProblem = { ...small, kind: 'orders' };

describe('the works module', () => {
  const engine = createNodeEngine();

  it.each(kinds)('scores any solution by the definition: %s', async (kind) => {
    const rng = createRng(`works/score/${kind}`);
    let whole = 0;
    for (let k = 0; k < 150; k++) {
      const problem = randomProblem(rng, kind);
      for (let a = 0; a < 4; a++) {
        const solution = randomSolution(problem, rng);
        const { score } = bookPlan(problem, solution);
        expect(await engine.score('works', problem, solution)).toEqual(score);
        whole += score.hard === 0 && score.medium === 0 ? 1 : 0;
      }
    }
    // Both sides of the rules were tried.
    expect(whole).toBeGreaterThan(20);
    expect(whole).toBeLessThan(500);
  });

  it.each(kinds)('finds what trying everything finds: %s', async (kind) => {
    const rng = createRng(`works/best/${kind}`);
    for (let k = 0; k < 24; k++) {
      const size = kind === 'orders' ? { days: 3, rows: 3, orders: 4 } : { days: 3, rows: 2, orders: 6 };
      const problem = randomProblem(rng, kind, size);
      if (kind === 'calendars' && k % 4 === 0) {
        // One side is settled, by a calendar that keeps the limits.
        problem.fixedRuns = Array.from({ length: problem.colours * problem.days }, (_, i) =>
          i < problem.days && problem.runsPerDay[i] !== 0 ? 1 : 0
        );
      }
      const { score, solution } = await engine.solve('works', problem, { timeLimitMs, stepLimit: 20_000, seed: k })
        .result;
      expect(score, JSON.stringify(problem)).toEqual(bestOfAll(problem));
      expect(bookPlan(problem, solution).score).toEqual(score);
      if (problem.fixedRuns) expect(solution.runs).toEqual(problem.fixedRuns);
    }
  });

  it('plans the rest around the switches that are kept, as well as trying everything does', async () => {
    const rng = createRng('works/kept');
    let stuck = 0;
    for (let k = 0; k < 40; k++) {
      const problem = randomProblem(rng, 'calendars', { days: 3, rows: 2, orders: 6 });
      const { colours, regions, runsPerDay, tripsPerDay } = problem;
      // Either side, or both; or one side kept in part and the other settled as a whole.
      if (k % 4 !== 1) problem.keptRuns = randomKept(rng, colours, runsPerDay);
      if (k % 4 === 0) problem.fixedTrips = randomKept(rng, regions, tripsPerDay);
      else if (k % 4 !== 2) problem.keptTrips = randomKept(rng, regions, tripsPerDay);
      const { score, solution, bests } = await engine.solve('works', problem, {
        timeLimitMs,
        stepLimit: 20_000,
        seed: k,
      }).result;
      expect(score, JSON.stringify(problem)).toEqual(bestOfAll(problem));
      // The kept switches are on in every week the solve goes through, and paid for whether they serve anybody or not.
      for (const week of [solution, ...bests.map((best) => best.solution)]) {
        expect(holds(week.runs, problem.keptRuns) && holds(week.trips, problem.keptTrips)).toBe(true);
      }
      expect(bookPlan(problem, solution).score).toEqual(score);
      expect(await engine.score('works', problem, solution)).toEqual(score);
      if (score.medium < 0) stuck += 1;
    }
    // Some of these leave an order without a way, whatever is added: the answer says so.
    expect(stuck).toBeGreaterThan(0);
    expect(stuck).toBeLessThan(30);
  });

  it('searches step by step as ever when nothing is kept', async () => {
    const rng = createRng('works/nothing kept');
    for (let k = 0; k < 6; k++) {
      const problem = randomProblem(rng, 'calendars', { days: 6, rows: 5, orders: 40 });
      const options = { timeLimitMs, stepLimit: 5000, seed: k };
      const nothing = {
        keptRuns: new Array<number>(problem.colours * problem.days).fill(0),
        keptTrips: new Array<number>(problem.regions * problem.days).fill(0),
      };
      const plain = answerOf(await engine.solve('works', problem, options).result);
      expect(answerOf(await engine.solve('works', { ...problem, ...nothing }, options).result)).toEqual(plain);
    }
  });

  it.each(kinds)('gives the same answer for the same seed and step limit: %s', async (kind) => {
    const problem = randomProblem(createRng(`works/repeat/${kind}`), kind, { days: 6, rows: 5, orders: 40 });
    const options = { timeLimitMs, stepLimit: 20_000, seed: 7 };
    const first = await engine.solve('works', problem, options).result;
    expect(first).toMatchObject({ steps: 20_000, reproducible: true });
    expect(answerOf(await engine.solve('works', problem, options).result)).toEqual(answerOf(first));
    expect(answerOf(await createNodeEngine().solve('works', problem, options).result)).toEqual(answerOf(first));
    // Another seed takes another way, so the comparison above means something.
    expect(answerOf(await engine.solve('works', problem, { ...options, seed: 8 }).result)).not.toEqual(answerOf(first));
  });

  it.each(kinds)('reports bests that climb to the result, each with its true score: %s', async (kind) => {
    const rng = createRng(`works/bests/${kind}`);
    let longest = 0;
    for (let k = 0; k < 20; k++) {
      const problem = randomProblem(rng, kind);
      const heard: BestEvent<WorksSolution>[] = [];
      const start = randomSolution(problem, rng);
      const options = { timeLimitMs, stepLimit: 3000, seed: k, ...(k % 2 === 1 && { start }) };
      const result = await engine.solve('works', problem, options, (best) => heard.push(best)).result;
      expect(heard).toEqual(result.bests);
      expect(result.bests[0]!.step).toBe(0);
      result.bests.forEach((best, i) => {
        expect(best.score).toEqual(bookPlan(problem, best.solution).score);
        const before = result.bests[i - 1];
        if (!before) return;
        expect(compare(best.score, before.score)).toBeGreaterThan(0);
        expect(best.step).toBeGreaterThan(before.step);
      });
      expect(result.bests.at(-1)).toMatchObject({ score: result.score, solution: result.solution });
      longest = Math.max(longest, result.bests.length);
    }
    expect(longest).toBeGreaterThan(5);
  });

  it('switches on what its orders need and nothing else: orders', async () => {
    const rng = createRng('works/calendars');
    for (let k = 0; k < 20; k++) {
      const problem = randomProblem(rng, 'orders');
      const { solution } = await engine.solve('works', problem, { timeLimitMs, stepLimit: 1000 }).result;
      const needed = (rows: number, row: (order: WorksOrder) => number, days: readonly number[]): number[] => {
        const calendar = new Array<number>(rows * problem.days).fill(0);
        problem.orders.forEach((order, i) => {
          if (days[i] !== -1) calendar[row(order) * problem.days + days[i]!] = 1;
        });
        return calendar;
      };
      expect(solution.runs).toEqual(needed(problem.colours, (order) => order.colour, solution.make));
      expect(solution.trips).toEqual(needed(problem.regions, (order) => order.region, solution.ship));
    }
  });

  it('returns a start unchanged when it has no time, rules broken or not', async () => {
    const rng = createRng('works/start');
    for (let k = 0; k < 40; k++) {
      const problem = randomProblem(rng, kinds[k % 2]!);
      const start = randomSolution(problem, rng);
      const result = await engine.solve('works', problem, { timeLimitMs: 0, start }).result;
      const { runs, trips } = bookPlan(problem, start);
      expect({ make: result.solution.make, ship: result.solution.ship }).toEqual({
        make: start.make,
        ship: start.ship,
      });
      if (problem.kind === 'calendars') expect(result.solution).toEqual(start);
      expect(result.score).toEqual(bookPlan(problem, start).score);
      expect(bookPlan(problem, result.solution)).toMatchObject({ runs, trips });
      expect(result).toMatchObject({ steps: 0, reproducible: true, cancelled: false });
      expect(result.bests).toHaveLength(1);
    }
  });

  it('never ends worse than its start', async () => {
    const rng = createRng('works/warm');
    for (let k = 0; k < 20; k++) {
      const problem = randomProblem(rng, kinds[k % 2]!);
      const long = await engine.solve('works', problem, { timeLimitMs, stepLimit: 5000, seed: k }).result;
      const again = await engine.solve('works', problem, { timeLimitMs, stepLimit: 50, seed: k, start: long.solution })
        .result;
      expect(again.bests[0]).toMatchObject({ step: 0, score: long.score });
      expect(compare(again.score, long.score)).toBeGreaterThanOrEqual(0);
    }
  });

  it('begins with a plain week: a run for every colour, a truck for every region', async () => {
    const { solution, score } = await engine.solve('works', small, { timeLimitMs: 0 }).result;
    // Colours from the first day on, regions from the last day back, one a day.
    expect(solution).toEqual({ runs: [1, 0, 0, 1], trips: [0, 1, 1, 0], make: [], ship: [] });
    // Order 0 is made on day 0 and leaves on day 1; order 1 is made on day 1, after its truck has left.
    expect(score).toEqual({ hard: 0, medium: -1, soft: -(10 + 11 + 6) });
    // A row that keeps a day begins with it, and the others go where there is room left.
    const kept = { ...small, keptRuns: [0, 0, 1, 0], keptTrips: [0, 0, 0, 1] };
    const around = await engine.solve('works', kept, { timeLimitMs: 0 }).result;
    expect(around.solution).toEqual({ runs: [0, 1, 1, 0], trips: [1, 0, 0, 1], make: [], ship: [] });
  });

  it('stops when it is told to, and is ready for the next solve', async () => {
    const problem = randomProblem(createRng('works/stop'), 'calendars', { days: 5, rows: 5, orders: 40 });
    const stop = new Error('enough');
    let calls = 0;
    const solving = engine.solve('works', problem, { timeLimitMs, stepLimit: 1_000_000 }, () => {
      calls += 1;
      if (calls === 3) throw stop;
    }).result;
    await expect(solving).rejects.toBe(stop);
    expect(calls).toBe(3);
    // Without a step limit the clock ends the solve.
    const timed = await engine.solve('works', problem, { timeLimitMs: 30 }).result;
    expect(timed.reproducible).toBe(false);
    expect(timed.steps).toBeGreaterThan(0);
    expect(timed.score).toEqual(bookPlan(problem, timed.solution).score);
  });

  it('takes typed arrays, the largest week and the largest numbers', async () => {
    const typed = { ...small, runCost: Int32Array.of(5, 5), keptTrips: Uint8Array.of(0, 0, 0, 1) };
    expect((await engine.solve('works', typed, { timeLimitMs, stepLimit: 20_000 }).result).score).toEqual(
      bestOfAll(typed)
    );
    const rng = createRng('works/large');
    const top = 1_000_000;
    const rows = Array.from({ length: 8 }, (_, row) => row);
    const all = (length: number, entry: number): number[] => new Array<number>(length).fill(entry);
    const large: WorksProblem = {
      kind: 'orders',
      days: 7,
      colours: 8,
      regions: 8,
      runCost: all(8, top),
      tripCost: all(8, top),
      runsPerDay: all(7, 0),
      tripsPerDay: all(7, 0),
      orders: Array.from({ length: 200 }, () => ({
        colour: rng.pick(rows),
        region: rng.pick(rows),
        cost: all(49, top),
        makeMinutes: 100_000,
        dropMinutes: 100_000,
      })),
      time: {
        runMinutes: all(8, 100_000),
        tripMinutes: all(8, 100_000),
        lineMinutes: all(7, 0),
        truckMinutes: all(7, 0),
        lineOvertimeCost: top,
        truckOvertimeCost: top,
        lineOvertimeMax: 0,
        truckOvertimeMax: 0,
      },
    };
    const solution = randomSolution(large, rng);
    expect(await engine.score('works', large, solution)).toEqual(bookPlan(large, solution).score);
    const calendars: WorksProblem = {
      ...large,
      kind: 'calendars',
      time: undefined as never,
      orders: large.orders.map(({ colour, region, cost }) => ({ colour, region, cost })),
    };
    delete calendars.time;
    const week = randomSolution(calendars, rng);
    expect(await engine.score('works', calendars, week)).toEqual(bookPlan(calendars, week).score);
    expect((await engine.solve('works', calendars, { timeLimitMs, stepLimit: 300 }).result).steps).toBe(300);
  });

  it('refuses what it cannot work with, says why, and works on', async () => {
    const options = { timeLimitMs, stepLimit: 20_000 };
    const [order, other] = small.orders as [WorksOrder, WorksOrder];
    const time = {
      runMinutes: [1, 1],
      tripMinutes: [1, 1],
      lineMinutes: [9, 9],
      truckMinutes: [9, 9],
      lineOvertimeCost: 1,
      truckOvertimeCost: 1,
      lineOvertimeMax: 5,
      truckOvertimeMax: 5,
    };
    const badProblems: [unknown, string][] = [
      [undefined, 'problem is missing'],
      [{ ...small, kind: undefined }, 'problem.kind is missing: it must be "calendars" or "orders"'],
      [{ ...small, kind: 'both' }, 'problem.kind is the string "both"'],
      [{ ...small, days: 0 }, 'problem.days is 0: it must be a whole number from 1 to 7'],
      [{ ...small, days: 8 }, 'problem.days is 8'],
      [{ ...small, colours: 9 }, 'problem.colours is 9: it must be a whole number from 1 to 8'],
      [{ ...small, regions: 1.5 }, 'problem.regions is 1.5'],
      [{ ...small, runCost: [5] }, 'problem.runCost has 1 entries: it must have 2 (one per colour)'],
      [{ ...small, tripCost: [4, -7] }, 'problem.tripCost[1] is -7'],
      [{ ...small, runsPerDay: [1, 1, 1] }, 'problem.runsPerDay has 3 entries: it must have 2 (one per day)'],
      [{ ...small, tripsPerDay: [1, NaN] }, 'problem.tripsPerDay[1] is NaN'],
      [{ ...small, orders: [] }, 'problem.orders has 0 entries: there must be 1 to 200 orders'],
      [{ ...small, orders: new Array(201).fill(order) }, 'problem.orders has 201 entries'],
      [{ ...small, orders: [order, null] }, 'problem.orders[1] is null: it must be an object'],
      [{ ...small, orders: [{ ...order, colour: 2 }] }, 'problem.orders[0].colour is 2'],
      [{ ...small, orders: [{ ...order, region: -1 }] }, 'problem.orders[0].region is -1'],
      [{ ...small, orders: [{ ...order, cost: [0] }] }, 'problem.orders[0].cost has 1 entries: it must have 4'],
      [{ ...small, orders: [{ ...order, cost: [0, 1, -2, 3] }] }, 'problem.orders[0].cost[2] is -2'],
      [{ ...small, orders: [order, { ...other, cost: [-1, -1, -1, -1] }] }, 'problem.orders[1].cost is -1 everywhere'],
      // What only plans of orders know.
      [{ ...small, time }, 'problem has a field "time"'],
      [{ ...small, orders: [{ ...order, leftOutCost: 3 }] }, 'problem.orders[0] has a field "leftOutCost"'],
      [{ ...smallPlan, orders: [{ ...order, makeMinutes: 3 }] }, 'problem.orders[0] has a field "makeMinutes"'],
      [{ ...smallPlan, time: { ...time, lineMinutes: [9] } }, 'problem.time.lineMinutes has 1 entries'],
      [{ ...smallPlan, time: { ...time, truckOvertimeMax: undefined } }, 'problem.time.truckOvertimeMax is missing'],
      [{ ...smallPlan, time: { ...time, breaks: 1 } }, 'problem.time has a field "breaks"'],
      [{ ...smallPlan, time, orders: [{ ...order, dropMinutes: -3 }] }, 'problem.orders[0].dropMinutes is -3'],
      // What is settled.
      [{ ...smallPlan, fixedRuns: [1, 0, 0, 1] }, 'problem has a field "fixedRuns"'],
      [{ ...small, fixedRuns: [1, 0, 0] }, 'problem.fixedRuns has 3 entries: it must have 4 (colours x days)'],
      [{ ...small, fixedTrips: [1, 0, 0, 2] }, 'problem.fixedTrips[3] is 2'],
      [{ ...small, fixedTrips: [1, 0, 1, 0] }, 'problem.fixedTrips has 2 entries of 1 on day 0'],
      [{ ...small, fixedRuns: [1, 0, 0, 1], fixedTrips: [1, 0, 0, 1] }, 'problem.fixedRuns and problem.fixedTrips'],
      // What stays.
      [{ ...smallPlan, keptRuns: [1, 0, 0, 1] }, 'problem has a field "keptRuns"'],
      [{ ...small, keptRuns: [1, 0, 0] }, 'problem.keptRuns has 3 entries: it must have 4 (colours x days)'],
      [{ ...small, keptTrips: [1, 0, 0, -1] }, 'problem.keptTrips[3] is -1'],
      [
        { ...small, keptTrips: [0, 1, 0, 1] },
        'problem.keptTrips has 2 entries of 1 on day 1, and problem.tripsPerDay[1] is 1',
      ],
      [
        { ...small, fixedRuns: [1, 0, 0, 1], keptRuns: [1, 0, 0, 0] },
        'problem.fixedRuns and problem.keptRuns are both given',
      ],
      [{ ...small, weeks: 5 }, 'problem has a field "weeks"'],
    ];
    for (const [bad, message] of badProblems) {
      const solving = engine.solve('works', bad as WorksProblem, options).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
      await expect(solving, message).rejects.toMatchObject({ reason: 'refused' });
    }
    const week = { runs: [1, 0, 0, 1], trips: [1, 0, 0, 1], make: [], ship: [] };
    const plan = { runs: [0, 0, 0, 0], trips: [0, 0, 0, 0], make: [0, -1], ship: [1, -1] };
    const badSolutions: [WorksProblem, unknown, string][] = [
      [small, [week], 'is an array: it must be an object'],
      [small, { ...week, runs: [1, 0] }, '.runs has 2 entries: it must have 4 (colours x days)'],
      [small, { ...week, trips: [1, 0, 0, true] }, '.trips[3] is true'],
      [small, { ...week, make: [0, 1] }, '.make has 2 entries: it must have 0'],
      [small, { runs: week.runs, trips: week.trips }, '.make is missing'],
      [{ ...small, fixedRuns: [0, 1, 1, 0] }, week, '.runs is not problem.fixedRuns'],
      [{ ...small, keptTrips: [0, 0, 1, 0] }, week, '.trips[2] is 0, and problem.keptTrips[2] is 1: what is kept'],
      [smallPlan, { ...plan, make: [0] }, '.make has 1 entries: it must have 2 (one per order)'],
      [smallPlan, { ...plan, ship: [2, -1] }, '.ship[0] is 2: it must be a whole number from -1 to 1'],
      [smallPlan, { ...plan, ship: [-1, -1] }, 'both are -1 for an order that is left out, or none is'],
      [smallPlan, { ...plan, make: [1, -1], ship: [0, -1] }, 'problem.orders[0].cost[2] says that this pair of days'],
      [smallPlan, { ...plan, trips: [0] }, '.trips has 1 entries'],
    ];
    for (const [problem, bad, message] of badSolutions) {
      const solution = bad as WorksSolution;
      await expect(engine.score('works', problem, solution), message).rejects.toThrow(message);
      const solving = engine.solve('works', problem, { ...options, start: solution }).result;
      await expect(solving, message).rejects.toThrow(message);
      await expect(solving, message).rejects.toBeInstanceOf(EngineError);
    }
    expect((await engine.solve('works', small, options).result).score).toEqual(bestOfAll(small));
    expect((await engine.solve('works', smallPlan, options).result).score).toEqual(bestOfAll(smallPlan));
  });
});
