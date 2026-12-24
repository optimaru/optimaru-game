import { describe, expect, it } from 'vitest';
import { dailySeed } from '@/lib/daily';
import { levelOf } from '@/lib/game';
import { createRng, hash32 } from '@/lib/rng';
import { ExactSolver } from './exact';
import { drawCompany, lossPercent, measureIfWorthPlaying, obviousWeek } from './generate';
import { model } from './model';
import type { WholeWorksAnswer, WholeWorksInstance } from './week';
import { bookWeek } from './week';

const daily = levelOf(model, model.dailyLevel);
const boardOf = (seed: string, id: string): WholeWorksInstance => model.generate(seed, levelOf(model, id));
const ordersOf = (instance: WholeWorksInstance) =>
  instance.orders.map(({ colour, region, boxes, due }) => [colour, region, boxes, due]);

describe('the generator', () => {
  // Written out, not snapshots: a snapshot update must never be able to change a puzzle that people have played.
  it('is pinned: the daily board of 24 December 2026', () => {
    const instance = model.generate(dailySeed(model.id, '2026-12-24'), daily);
    expect(instance).toMatchObject({ days: 5, colours: 4, regions: 4, runsPerDay: 2, tripsPerDay: 2 });
    expect(instance).toMatchObject({ runCost: 5, tripCost: [5, 5, 6, 8], stockCost: 1, lateCost: 3 });
    expect(ordersOf(instance)).toEqual([
      [0, 3, 2, 0],
      [1, 0, 3, 0],
      [2, 1, 1, 0],
      [1, 1, 2, 1],
      [3, 0, 2, 1],
      [1, 3, 3, 2],
      [2, 2, 3, 2],
      [3, 1, 2, 2],
      [2, 0, 3, 3],
      [0, 0, 3, 4],
      [2, 3, 1, 4],
      [3, 2, 2, 4],
    ]);
    expect(measureIfWorthPlaying(instance, daily.company)).toEqual({
      best: 97,
      production: 111,
      delivery: 105,
      obvious: 115,
    });
  });

  it('is pinned: one board of every size', () => {
    const small = boardOf('pin/3x3', '3x3');
    expect(small.tripCost).toEqual([7, 4, 5]);
    expect(ordersOf(small)).toEqual([
      [0, 2, 1, 0],
      [1, 1, 1, 0],
      [2, 0, 1, 1],
      [1, 0, 3, 2],
      [0, 0, 2, 3],
      [2, 2, 2, 3],
      [2, 1, 3, 4],
    ]);
    expect(model.levels.map((level) => level.id)).toEqual(['3x3', '4x4', '5x5']);
    const hashes = model.levels.map((level) => hash32(JSON.stringify(model.generate(`pin/${level.id}`, level))));
    expect(hashes).toEqual([2629329460, 4018596815, 3935524927]);
  });

  for (const level of model.levels) {
    const boards = level.id === '5x5' ? 40 : 100;
    it(`makes companies worth running: ${boards} of ${level.id}`, () => {
      const { company } = level;
      const { departmentLoss, obviousLoss } = company;
      const seen = new Set<string>();
      for (let k = 0; k < boards; k++) {
        const instance = model.generate(`many/${level.id}/${k}`, level);
        const { orders, tripCost } = instance;
        seen.add(JSON.stringify(instance));

        // The shape: one order for a colour and a region, and no two of a row due on one day.
        expect(orders).toHaveLength(company.orders);
        expect(new Set(orders.map((order) => `${order.colour} ${order.region}`)).size).toBe(orders.length);
        expect(new Set(orders.map((order) => `${order.colour} ${order.due}`)).size).toBe(orders.length);
        expect(new Set(orders.map((order) => `${order.region} ${order.due}`)).size).toBe(orders.length);
        for (let row = 0; row < company.colours; row++) {
          expect(orders.filter((order) => order.colour === row).length).toBeGreaterThanOrEqual(2);
          expect(orders.filter((order) => order.region === row).length).toBeGreaterThanOrEqual(2);
        }
        expect(tripCost).toHaveLength(company.regions);
        for (const cost of tripCost) expect(cost >= 4 && cost <= 8 && Number.isInteger(cost)).toBe(true);
        for (const { boxes, due } of orders) {
          expect(boxes >= 1 && boxes <= 3 && due >= 0 && due <= 4).toBe(true);
        }

        // The promise: both departments and the obvious week end behind the best one, and within sight of it.
        const solver = new ExactSolver(instance);
        const production = solver.departments('production')!;
        const delivery = solver.departments('delivery')!;
        const best = solver.best(Math.min(production.total, delivery.total))!;
        for (const { total } of [production, delivery]) {
          expect(lossPercent(total, best.total)).toBeGreaterThanOrEqual(departmentLoss[0]);
          expect(lossPercent(total, best.total)).toBeLessThanOrEqual(departmentLoss[1]);
        }
        const obvious = model.evaluate(instance, obviousWeek(instance));
        expect(obvious).toMatchObject({ complete: true, valid: true });
        expect(lossPercent(obvious.value!, best.total)).toBeGreaterThanOrEqual(obviousLoss[0]);
        expect(lossPercent(obvious.value!, best.total)).toBeLessThanOrEqual(obviousLoss[1]);
        // The exact weeks are weeks of the game, and cost what they say.
        for (const { answer, total } of [production, delivery, best]) {
          expect(model.evaluate(instance, answer)).toMatchObject({ complete: true, valid: true, value: total });
        }
      }
      expect(seen.size).toBe(boards);
    });
  }

  it('draws until the due days work out, and says so when they cannot', () => {
    // Six orders of one colour cannot be due on six different days of five.
    const impossible = { ...daily.company, colours: 1, regions: 6, orders: 6 };
    expect(() => drawCompany(createRng('x'), impossible)).toThrow(RangeError);
  });
});

describe('evaluate', () => {
  const instance = boardOf('pin/3x3', '3x3');
  const on = (rows: number, ...switches: [number, number][]): number[] => {
    const calendar = new Array<number>(rows * 5).fill(0);
    for (const [row, day] of switches) calendar[row * 5 + day] = 1;
    return calendar;
  };

  it('starts at nothing, with every order still to find its way', () => {
    expect(model.evaluate(instance, model.emptyAnswer(instance))).toEqual({
      complete: false,
      valid: true,
      value: 0,
      broken: [],
      progress: { done: 0, total: 7 },
    });
  });

  it('runs along while the calendars fill up', () => {
    // A run alone costs its 5 and serves nobody.
    const run = { runs: on(3, [0, 0]), trips: on(3) };
    expect(model.evaluate(instance, run)).toMatchObject({ value: 5, complete: false, progress: { done: 0, total: 7 } });
    // With a truck to region 2 on Monday (5) the first order is there in time.
    const both = { runs: on(3, [0, 0]), trips: on(3, [2, 0]) };
    expect(model.evaluate(instance, both)).toMatchObject({
      value: 10,
      complete: false,
      progress: { done: 1, total: 7 },
    });
  });

  it('adds up a whole week, scored here by hand', () => {
    // Colours 0, 1, 2 run on Monday, Monday, Tuesday; trucks go to regions 0, 1, 2 on Wednesday, Friday, Thursday.
    const answer = { runs: on(3, [0, 0], [1, 0], [2, 1]), trips: on(3, [0, 2], [1, 4], [2, 3]) };
    // Runs 15, trips 7 + 4 + 5. The orders in turn (colour, region, boxes, due):
    // 0 2 1 0: three days late, 9. 1 1 1 0: four days late, 12. 2 0 1 1: one day late, 3.
    // 1 0 3 2: two nights, 6. 0 0 2 3: three nights, 6. 2 2 2 3: two nights, 4. 2 1 3 4: three nights, 9.
    const books = bookWeek(instance, answer);
    expect(books).toMatchObject({ runs: 15, trips: 16, stock: 25, late: 24, total: 80, missing: 0 });
    expect(model.evaluate(instance, answer)).toEqual({
      complete: true,
      valid: true,
      value: 80,
      broken: [],
      progress: { done: 7, total: 7 },
    });
  });

  it('names the day that has too much on it', () => {
    const crowded = { runs: on(3, [0, 1], [1, 1], [2, 1]), trips: on(3, [0, 4], [1, 4], [2, 4]) };
    const evaluation = model.evaluate(instance, crowded);
    expect(evaluation).toMatchObject({ complete: true, valid: false, value: null });
    expect(evaluation.broken.map(({ rule }) => rule)).toEqual(['runs-a-day', 'trips-a-day']);
    expect(evaluation.broken.map(({ text }) => text.en)).toEqual([
      'Tuesday: 3 runs, and the line has time for 2',
      'Friday: 3 trips, and there are trucks for 2',
    ]);
    expect(evaluation.broken[0]!.text.ko).toContain('화요일');
    expect(evaluation.broken[1]!.text.ko).toContain('금요일');
  });
});

describe('an answer out of storage', () => {
  const instance = boardOf('pin/4x4', '4x4');
  const answer: WholeWorksAnswer = obviousWeek(instance);

  it('comes back as it went in', () => {
    for (const stored of [answer, model.emptyAnswer(instance)]) {
      expect(model.readAnswer(instance, JSON.parse(JSON.stringify(stored)))).toEqual(stored);
    }
    // What is not part of an answer is dropped, and nothing is shared with what was read.
    const read = model.readAnswer(instance, { ...answer, extra: 1 })!;
    expect(read).toEqual(answer);
    expect(read.runs).not.toBe(answer.runs);
  });

  it('is refused when this board could not have made it', () => {
    const { runs, trips } = answer;
    const changed = (at: number, entry: unknown): unknown[] => runs.map((on, i) => (i === at ? entry : on));
    const holes = new Array<number>(20);
    const loop: unknown[] = [];
    loop.push(loop);
    const thrower = {
      get runs(): never {
        throw new Error('caught');
      },
      trips,
    };
    const refused: unknown[] = [
      undefined,
      null,
      0,
      Number.NaN,
      'x',
      true,
      () => answer,
      [],
      [runs, trips],
      {},
      { runs },
      { trips },
      { runs: null, trips },
      { runs: runs.join(''), trips },
      { runs: runs.slice(1), trips },
      { runs: [...runs, 0], trips },
      { runs, trips: trips.slice(1) },
      { runs: changed(3, 2), trips },
      { runs: changed(3, -1), trips },
      { runs: changed(3, 0.5), trips },
      { runs: changed(3, Number.NaN), trips },
      { runs: changed(3, Infinity), trips },
      { runs: changed(3, '1'), trips },
      { runs: changed(3, true), trips },
      { runs: changed(3, null), trips },
      { runs: changed(3, [1]), trips },
      { runs: changed(3, { valueOf: () => 1 }), trips },
      { runs: holes, trips },
      { runs: loop, trips },
      { runs: { length: 20 }, trips },
      { runs: Uint8Array.from(runs), trips },
      { runs: new Proxy(runs, { get: () => 'x' }), trips },
      Object.create(null),
      thrower,
      // A bigger and a smaller board's answer.
      model.emptyAnswer(boardOf('pin/5x5', '5x5')),
      model.emptyAnswer(boardOf('pin/3x3', '3x3')),
    ];
    for (const raw of refused) expect(model.readAnswer(instance, raw)).toBeNull();
  });

  it('is read as plain zeros and ones', () => {
    const read = model.readAnswer(instance, { runs: runsWithMinusZero(), trips: answer.trips })!;
    expect(read.runs.every((on) => Object.is(on, 0) || Object.is(on, 1))).toBe(true);
    function runsWithMinusZero(): number[] {
      return answer.runs.map((on) => (on === 0 ? -0 : on));
    }
  });
});

describe('the engine\u2019s problem', () => {
  const instance = boardOf('pin/3x3', '3x3');

  it('carries the prices that evaluate adds up', () => {
    const problem = model.toProblem(instance);
    expect(problem).toMatchObject({
      kind: 'calendars',
      days: 5,
      colours: 3,
      regions: 3,
      runCost: [5, 5, 5],
      tripCost: [7, 4, 5],
      runsPerDay: [2, 2, 2, 2, 2],
      tripsPerDay: [2, 2, 2, 2, 2],
    });
    // The third order: one box of colour 2 for region 0, due on Tuesday. Rows are the day it is made.
    expect(problem.orders[2]).toEqual({
      colour: 2,
      region: 0,
      cost: [
        ...[1, 1, 4, 7, 10],
        ...[-1, 0, 3, 6, 9],
        ...[-1, -1, 3, 6, 9],
        ...[-1, -1, -1, 6, 9],
        ...[-1, -1, -1, -1, 9],
      ],
    });
  });

  it('reads its score back as the cost of the week, and only when the week stands', () => {
    expect(model.valueOf({ hard: 0, medium: 0, soft: -80 }, instance)).toBe(80);
    expect(model.valueOf({ hard: -1, medium: 0, soft: -80 }, instance)).toBeNull();
    expect(model.valueOf({ hard: 0, medium: -2, soft: -80 }, instance)).toBeNull();
    expect(Object.is(model.valueOf({ hard: 0, medium: 0, soft: 0 }, instance), 0)).toBe(true);
  });

  it('gives an answer back as it was', () => {
    const answer = obviousWeek(instance);
    expect(model.fromSolution(instance, model.toSolution(instance, answer))).toEqual(answer);
  });
});

describe('the decisions of an answer', () => {
  const instance = boardOf('pin/3x3', '3x3');
  const decisions = model.decisions!;
  // Colours 0, 1, 2 run on Monday, Monday, Tuesday; trucks go to regions 0, 1, 2 on Wednesday, Friday, Thursday.
  const at = (...switches: [number, number][]): number[] =>
    Array.from({ length: 15 }, (_, i) => (switches.some(([row, day]) => row * 5 + day === i) ? 1 : 0));
  const answer = { runs: at([0, 0], [1, 0], [2, 1]), trips: at([0, 2], [1, 4], [2, 3]) };

  it('are its switches, Monday\u2019s first and on every day the line before the road', () => {
    expect(decisions.count(instance, model.emptyAnswer(instance))).toBe(0);
    expect(decisions.count(instance, answer)).toBe(6);
    expect(decisions.first(instance, answer, 0)).toEqual(model.emptyAnswer(instance));
    expect(decisions.first(instance, answer, 3)).toEqual({ runs: answer.runs, trips: at() });
    expect(decisions.first(instance, answer, 5)).toEqual({ runs: answer.runs, trips: at([0, 2], [2, 3]) });
    expect(decisions.first(instance, answer, 6)).toEqual(answer);
    const sameDay = { runs: at([2, 1]), trips: at([0, 1]) };
    expect(decisions.first(instance, sameDay, 1)).toEqual({ runs: sameDay.runs, trips: at() });
  });

  it('leave something to decide until every day is full', () => {
    expect(decisions.isOpen!(instance, answer)).toBe(true);
    const full = (firstRow: number): number[] =>
      at(...[0, 1, 2, 3, 4].map((day) => [firstRow, day] as [number, number]));
    const both = full(0).map((on, i) => on + full(1)[i]!);
    expect(decisions.isOpen!(instance, { runs: both, trips: both })).toBe(false);
    expect(decisions.isOpen!(instance, { runs: both, trips: full(2) })).toBe(true);
  });

  it('stay in the engine\u2019s problem', () => {
    const plain = model.toProblem(instance);
    expect(plain).not.toHaveProperty('keptRuns');
    expect(model.toProblem(instance, model.emptyAnswer(instance))).toEqual(plain);
    expect(model.toProblem(instance, answer)).toEqual({ ...plain, keptRuns: answer.runs, keptTrips: answer.trips });
    expect(model.toProblem(instance, { runs: at([1, 3]), trips: at() })).toEqual({ ...plain, keptRuns: at([1, 3]) });
  });
});

describe('the number as the site shows it', () => {
  it('is a plain whole number', () => {
    expect(model.format(97, 'en')).toBe('97');
    expect(model.format(1234, 'ko')).toBe('1,234');
  });
});
