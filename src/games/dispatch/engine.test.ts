// Dispatch against the real engine module: the shared contract, what the engine says of plans that break a rule, and how
// good its par is.
// How the step limits were chosen is in model.ts, beside them.
import { describe, expect, it } from 'vitest';
import { createNodeEngine } from '@/lib/engine/node';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import { testGameContract } from '@/lib/testing/gameContract';
import { parUnderNode } from '@/lib/testing/par';
import { search } from './generate';
import { model } from './model';
import type { DispatchAnswer, DispatchInstance } from './plan';

/** Some plan that serves everybody in time: a search that is stopped early, at another place every time. */
function randomAnswer(instance: DispatchInstance, rng: Rng): DispatchAnswer {
  for (;;) {
    const nobody = Array.from({ length: instance.couriers }, (): number[] => []);
    const { routes, left } = search(instance, nobody, rng, rng.int(1, 40));
    if (left.length === 0) return { routes: rng.shuffle(routes) };
  }
}

testGameContract(model, {
  randomAnswer,
  refused: ({ orders, couriers }) => [
    { routes: 'x' },
    { routes: [] },
    { routes: Array(couriers + 1).fill([]) },
    { routes: [[1], ...Array(couriers - 1).fill([1])] },
    { routes: [[0], ...Array(couriers - 1).fill([])] },
    { routes: [[orders + 1], ...Array(couriers - 1).fill([])] },
    { routes: [[1.5], ...Array(couriers - 1).fill([])] },
    { routes: [['1'], ...Array(couriers - 1).fill([])] },
  ],
  // Every courier's day begins with the deliveries that were kept, in their sequence.
  holds: (_instance, answer, keep) =>
    keep.routes.every((route, courier) => route.every((order, i) => answer.routes[courier]?.[i] === order)),
});

const engine = createNodeEngine();
const [small, daily] = model.levels as [(typeof model.levels)[0], (typeof model.levels)[0]];

describe('the rules', () => {
  it('are the same to the engine: it refuses exactly the plans that the game refuses', async () => {
    const rng = createRng('refused plans');
    const seen = { sound: 0, broken: 0, unfinished: 0 };
    for (let k = 0; k < 12; k++) {
      const instance = model.generate(`rules/${k}`, k % 2 ? daily : small);
      const problem = model.toProblem(instance);
      for (let a = 0; a < 40; a++) {
        // Orders dealt at random, or a good plan with one order moved or missing.
        const routes = (
          rng.chance(0.3) ? Array.from({ length: instance.couriers }, () => []) : randomAnswer(instance, rng).routes
        ).map((route) => [...route]);
        const deal = (order: number): void => {
          const route = rng.pick(routes);
          route.splice(rng.int(0, route.length), 0, order);
        };
        const order = rng.int(1, instance.orders);
        const missing = rng.chance(0.2);
        if (routes.every((route) => route.length === 0)) {
          for (let one = 1; one <= instance.orders; one++) if (!missing || one !== order) deal(one);
        } else {
          routes.forEach((route) => route.includes(order) && route.splice(route.indexOf(order), 1));
          if (!missing) deal(order);
        }
        const { complete, valid, value } = model.evaluate(instance, { routes });
        const score = await engine.score('routing', problem, model.toSolution(instance, { routes }));
        expect(score.hard === 0, JSON.stringify(routes)).toBe(valid);
        expect(score.medium === 0).toBe(complete);
        expect(-score.soft).toBe(value);
        expect(model.valueOf(score, instance)).toBe(complete && valid ? value : null);
        seen[!complete ? 'unfinished' : valid ? 'sound' : 'broken'] += 1;
      }
    }
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(40);
  });
});

/** Per group of orders (a bit each) the least drive of one courier, by trying every sequence; Infinity when none works. */
function loneCouriers(instance: DispatchInstance): Float64Array {
  const { orders, matrix, load, ready, due, capacity, open, close, service } = instance;
  const least = new Float64Array(1 << orders).fill(Infinity);
  least[0] = 0;
  const walk = (at: number, time: number, room: number, driven: number, group: number): void => {
    for (let next = 1; next <= orders; next++) {
      const bit = 1 << (next - 1);
      const leg = matrix[at * (orders + 1) + next]!;
      if (group & bit || load[next]! > room || time + leg > due[next]!) continue;
      const leave = Math.max(time + leg, ready[next]!) + service;
      const home = matrix[next * (orders + 1)]!;
      if (leave + home > close) continue;
      least[group | bit] = Math.min(least[group | bit]!, driven + leg + home);
      walk(next, leave, room - load[next]!, driven + leg, group | bit);
    }
  };
  walk(0, open, capacity, 0, 0);
  return least;
}

/** The least driving there is, over every way to split the orders among the couriers. */
function shortest(instance: DispatchInstance): number {
  const alone = loneCouriers(instance);
  let best = alone;
  for (let courier = 1; courier < instance.couriers; courier++) {
    const more = Float64Array.from(best);
    for (let all = 1; all < more.length; all++) {
      // The courier who is added takes the lowest order of the group, and any others with it.
      const low = all & -all;
      for (let rest = (all ^ low) & all; ; rest = (rest - 1) & (all ^ low)) {
        const sum = alone[rest | low]! + best[all ^ low ^ rest]!;
        if (sum < more[all]!) more[all] = sum;
        if (rest === 0) break;
      }
    }
    best = more;
  }
  return best[best.length - 1]!;
}

describe('par', () => {
  it('is the least driving there is, by a method that shares nothing with the engine', async () => {
    for (const [level, boards] of [
      [small, 8],
      [daily, 3],
    ] as const) {
      for (let k = 0; k < boards; k++) {
        const instance = model.generate(`exact/${k}`, level);
        expect((await parUnderNode(model, instance, level, engine)).value).toBe(shortest(instance));
      }
    }
  });
});

describe('the rest of a plan with few orders open', () => {
  // Two orders have to find their places together here. The numbers come from trying every way to go on.
  it.each([
    {
      seed: 'pits/68',
      best: 405,
      routes: [
        [6, 3, 5, 14, 1],
        [16, 4, 17, 9, 2],
        [12, 13, 11],
        [8, 10, 7],
      ],
    },
    {
      seed: 'pits/73',
      best: 335,
      routes: [
        [10, 6, 4],
        [15, 5, 2, 11, 13],
        [3, 12, 17, 7],
        [14, 9, 8],
      ],
    },
    {
      seed: 'pits/128',
      best: 341,
      routes: [
        [10, 15, 2],
        [6, 13, 5, 18],
        [17, 8, 14, 12, 4],
        [16, 11, 3],
      ],
    },
    {
      seed: 'pits/137',
      best: 341,
      routes: [
        [3, 6, 2, 7],
        [8, 17, 5],
        [10, 13, 18, 4],
        [1, 12, 14, 15],
      ],
    },
    {
      seed: 'pits/147',
      best: 395,
      routes: [
        [13, 14, 18, 3, 10],
        [17, 5, 6],
        [2, 9, 16],
        [8, 11, 12, 4],
      ],
    },
  ])('is the best there is on $seed', async ({ seed, best, routes }) => {
    const level = model.levels.find(({ id }) => id === '18')!;
    const { value } = await parUnderNode(model, model.generate(seed, level), level, engine, { routes });
    expect(value).toBe(best);
  });
});
