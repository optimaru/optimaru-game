import { describe, expect, it } from 'vitest';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import type { First } from './exact';
import { ExactSolver } from './exact';
import type { Order, WholeWorksAnswer, WholeWorksInstance } from './week';
import { bookWeek } from './week';

// The exact method against plain enumeration: every pair of calendars of a small company, scored by a few lines that
// share nothing with exact.ts or week.ts.

interface Shape {
  days: number;
  colours: number;
  regions: number;
}

/** A small company of any shape: several orders between a colour and a region, rows without orders, odd prices. */
function smallCompany(rng: Rng, { days, colours, regions }: Shape): WholeWorksInstance {
  const orders: Order[] = Array.from({ length: rng.int(2, 7) }, () => ({
    colour: rng.int(0, colours - 1),
    region: rng.int(0, regions - 1),
    boxes: rng.int(1, 4),
    due: rng.int(0, days - 1),
  }));
  return {
    days,
    colours,
    regions,
    runsPerDay: rng.int(1, 2),
    tripsPerDay: rng.int(1, 2),
    runCost: rng.int(1, 9),
    tripCost: Array.from({ length: regions }, () => rng.int(1, 9)),
    stockCost: rng.int(1, 3),
    lateCost: rng.int(1, 5),
    orders,
  };
}

/** Every calendar of so many rows that keeps the daily limit, as lists of masks. */
function calendars(rows: number, days: number, limit: number): number[][] {
  const all: number[][] = [];
  for (let code = 0; code < 2 ** (rows * days); code++) {
    const masks = Array.from({ length: rows }, (_, row) => Math.floor(code / 2 ** (row * days)) % 2 ** days);
    let fits = true;
    for (let day = 0; day < days; day++) {
      fits &&= masks.filter((mask) => Math.floor(mask / 2 ** day) % 2 === 1).length <= limit;
    }
    if (fits) all.push(masks);
  }
  return all;
}

const has = (mask: number, day: number): boolean => Math.floor(mask / 2 ** day) % 2 === 1;
const count = (mask: number, days: number): number => [...Array(days).keys()].filter((day) => has(mask, day)).length;

/** What an order costs, by trying every pair; Infinity when there is none. */
function slowOrder(instance: WholeWorksInstance, order: Order, runs: number, trips: number): number {
  let least = Infinity;
  for (let made = 0; made < instance.days; made++) {
    for (let left = 0; left < instance.days; left++) {
      if (!has(runs, made) || !has(trips, left) || left < made) continue;
      const early = made < order.due ? order.due - made : 0;
      const late = left > order.due ? left - order.due : 0;
      least = Math.min(least, order.boxes * (early * instance.stockCost + late * instance.lateCost));
    }
  }
  return least;
}

/** The cost of any week of a company, and of one department's plan by its own books, added up from tables of the above. */
function slowBooks(instance: WholeWorksInstance) {
  const { days, runCost, tripCost, orders } = instance;
  const masks = Array.from({ length: 2 ** days }, (_, mask) => mask);
  const switches = masks.map((mask) => count(mask, days));
  const table = orders.map((order) =>
    masks.map((runs) => masks.map((trips) => slowOrder(instance, order, runs, trips)))
  );
  const everyDay = masks.length - 1;
  const line = (runs: readonly number[]): number => runs.reduce((cost, mask) => cost + switches[mask]! * runCost, 0);
  const road = (trips: readonly number[]): number =>
    trips.reduce((cost, mask, region) => cost + switches[mask]! * tripCost[region]!, 0);
  const flow = (runsOf: (order: Order) => number, tripsOf: (order: Order) => number): number =>
    orders.reduce((cost, order, i) => cost + table[i]![runsOf(order)]![tripsOf(order)]!, 0);
  return {
    total: (runs: readonly number[], trips: readonly number[]): number =>
      line(runs) +
      road(trips) +
      flow(
        ({ colour }) => runs[colour]!,
        ({ region }) => trips[region]!
      ),
    own: (first: First, plan: readonly number[]): number =>
      first === 'production'
        ? line(plan) +
          flow(
            ({ colour }) => plan[colour]!,
            () => everyDay
          )
        : road(plan) +
          flow(
            () => everyDay,
            ({ region }) => plan[region]!
          ),
  };
}

const spelled = (instance: WholeWorksInstance, masks: readonly number[]): number[] =>
  masks.flatMap((mask) => Array.from({ length: instance.days }, (_, day) => (has(mask, day) ? 1 : 0)));

const key = (answer: WholeWorksAnswer): string => `${answer.runs.join('')}|${answer.trips.join('')}`;

const shapes: Shape[] = [
  { days: 3, colours: 3, regions: 3 },
  { days: 3, colours: 2, regions: 4 },
  { days: 4, colours: 2, regions: 2 },
  { days: 4, colours: 3, regions: 2 },
  { days: 5, colours: 2, regions: 2 },
  { days: 5, colours: 1, regions: 3 },
];

describe('the exact method', () => {
  for (const shape of shapes) {
    it(`finds what trying everything finds: ${shape.colours} x ${shape.regions}, ${shape.days} days`, () => {
      const rng = createRng(`exact/${Object.values(shape).join('/')}`);
      const keptRng = createRng(`exact kept/${Object.values(shape).join('/')}`);
      let solvable = 0;
      const around = { possible: 0, impossible: 0 };
      for (let k = 0; k < 6; k++) {
        const instance = smallCompany(rng, shape);
        const allRuns = calendars(shape.colours, shape.days, instance.runsPerDay);
        const allTrips = calendars(shape.regions, shape.days, instance.tripsPerDay);
        const slow = slowBooks(instance);

        // The whole: the lowest cost, and every week that has it.
        let least = Infinity;
        let weeks: string[] = [];
        for (const runs of allRuns) {
          for (const trips of allTrips) {
            const total = slow.total(runs, trips);
            if (total > least || total === Infinity) continue;
            if (total < least) weeks = [];
            least = total;
            weeks.push(key({ runs: spelled(instance, runs), trips: spelled(instance, trips) }));
          }
        }
        const solver = new ExactSolver(instance);
        const best = solver.best();
        if (least === Infinity) {
          expect(best).toBeNull();
        } else {
          solvable += 1;
          expect(best!.total).toBe(least);
          expect(weeks).toContain(key(best!.answer));
          expect(solver.all(least).map(key).sort()).toEqual(weeks.sort());
          // Asked for something cheaper, it says there is nothing.
          expect(solver.best(least)).toBeNull();
          expect(solver.best(least + 1)!.total).toBe(least);
          expect(bookWeek(instance, best!.answer)).toMatchObject({ total: least, missing: 0 });
        }

        // With switches that stay on: the best of the weeks that have them all.
        for (const chance of [0.1, 0.2, 0.3, 0.4]) {
          const some = (rows: number): number[][] =>
            Array.from({ length: rows }, () => [...Array(shape.days).keys()].filter(() => keptRng.chance(chance)));
          const kept = { runs: some(shape.colours), trips: some(shape.regions) };
          const having = (plans: number[][], keptDays: number[][]): number[][] =>
            plans.filter((plan) => plan.every((mask, row) => keptDays[row]!.every((day) => has(mask, day))));
          let lowest = Infinity;
          const trips = having(allTrips, kept.trips);
          for (const runs of having(allRuns, kept.runs)) {
            for (const reply of trips) lowest = Math.min(lowest, slow.total(runs, reply));
          }
          const calendar = (keptDays: number[][]): number[] =>
            keptDays.flatMap((days) => [...Array(shape.days).keys()].map((day) => (days.includes(day) ? 1 : 0)));
          const keep = { runs: calendar(kept.runs), trips: calendar(kept.trips) };
          const week = solver.best(Infinity, keep);
          around[lowest === Infinity ? 'impossible' : 'possible'] += 1;
          if (lowest === Infinity) {
            expect(week).toBeNull();
          } else {
            expect(week!.total).toBe(lowest);
            expect(bookWeek(instance, week!.answer)).toMatchObject({ total: lowest, missing: 0 });
            expect(keep.runs.every((on, i) => on <= week!.answer.runs[i]!)).toBe(true);
            expect(keep.trips.every((on, i) => on <= week!.answer.trips[i]!)).toBe(true);
          }
        }

        // The departments: the first one's best plans by its own books, then for each the best the second can do.
        for (const first of ['production', 'delivery'] satisfies First[]) {
          const [mine, theirs] = first === 'production' ? [allRuns, allTrips] : [allTrips, allRuns];
          const books = mine.map((plan) => slow.own(first, plan));
          const lowest = Math.min(...books);
          const plans = lowest === Infinity ? [] : mine.filter((_, i) => books[i] === lowest);
          let total = Infinity;
          for (const plan of plans) {
            for (const reply of theirs) {
              const both = first === 'production' ? slow.total(plan, reply) : slow.total(reply, plan);
              total = Math.min(total, both);
            }
          }
          const week = solver.departments(first);
          if (total === Infinity) {
            expect(week).toBeNull();
          } else {
            expect(week).toMatchObject({ total, own: lowest, ties: plans.length });
            expect(bookWeek(instance, week!.answer)).toMatchObject({ total, missing: 0 });
            expect(week!.total).toBeGreaterThanOrEqual(least);
          }
        }
      }
      expect(solvable).toBeGreaterThan(2);
      expect(around.possible).toBeGreaterThan(2);
    });
  }

  it('takes weeks of up to six days', () => {
    const instance = smallCompany(createRng('long'), { days: 7, colours: 2, regions: 2 });
    expect(() => new ExactSolver(instance)).toThrow(RangeError);
  });
});
