// The mapping to the engine, without the engine: what is handed over, and that its cost ranks answers as the rules
// do. engine.parity.test.ts asks the real engine.
import { describe, expect, it } from 'vitest';
import { baseline } from './baseline.ts';
import { check } from './check.ts';
import {
  ENGINE_SOFT_LIMIT,
  expectedEngineScore,
  fromEngineSolution,
  toEngineProblem,
  toEngineSolution,
} from './engine.ts';
import { isLabError } from './errors.ts';
import type { LabError } from './errors.ts';
import { parseInstance } from './instance.ts';
import type { Instance } from './instance.ts';
import { buildProblem } from './problem.ts';
import type { Problem } from './problem.ts';
import { tenthsRules, xtwRules } from './rules.ts';
import type { Outcome } from './rules.ts';
import { randomSample, writeClassic, writeXtw } from './testing/samples.ts';
import type { SampleNode } from './testing/samples.ts';

const free = (seed: string, n: number): Instance => parseInstance(writeXtw(randomSample(seed, n)));
const limited = (seed: string, n: number, vehicles: number): Instance =>
  parseInstance(writeClassic(randomSample(seed, n, { vehicles })));

function refusal(run: () => unknown): LabError {
  try {
    run();
  } catch (error) {
    if (!isLabError(error)) throw error;
    return error;
  }
  throw new Error('nothing was refused');
}

/** Every way to serve customers 1..n: each set of routes, each route in every order. */
function everyPlan(n: number): number[][][] {
  let plans: number[][][] = [[]];
  for (let customer = 1; customer <= n; customer++) {
    const next: number[][][] = [];
    for (const plan of plans) {
      next.push([...plan, [customer]]);
      plan.forEach((route, r) => {
        for (let at = 0; at <= route.length; at++) {
          next.push(plan.map((other, k) => (k === r ? [...route.slice(0, at), customer, ...route.slice(at)] : other)));
        }
      });
    }
    plans = next;
  }
  return plans;
}

function outcomeOf(problem: Problem, plan: number[][]): Outcome {
  const nodes = problem.n + 1;
  let distance = 0;
  for (const route of plan) {
    let at = 0;
    for (const customer of [...route, 0]) {
      distance += problem.matrix[at * nodes + customer];
      at = customer;
    }
  }
  return { routes: plan.length, distance };
}

describe('what the engine is given', () => {
  it('is the problem as the rules count it, in the same unit', () => {
    const instance = limited('given', 14, 6);
    const problem = buildProblem(instance, tenthsRules);
    const input = toEngineProblem(problem);
    expect(input.problem).toEqual({
      nodeCount: 15,
      matrix: problem.matrix,
      demand: problem.demand,
      ready: problem.ready,
      due: problem.due,
      service: problem.service,
      vehicles: 6,
      capacity: 200,
      vehicleFixedCost: 0,
    });
    expect(input.fleet).toEqual({ kind: 'limit', max: 6, enough: null });
  });

  it('never has more vehicles than customers', () => {
    const input = toEngineProblem(buildProblem(limited('few', 4, 25), tenthsRules));
    expect(input.vehicles).toBe(4);
    expect(input.fleet).toEqual({ kind: 'limit', max: 4, enough: null });
  });

  it('is a fleet with room to spare where the rules set none, and as many as asked for', () => {
    const problem = buildProblem(free('fleet', 60), xtwRules);
    const enough = baseline(problem).length;
    expect(enough).toBeGreaterThan(4);
    const input = toEngineProblem(problem);
    expect(input.fleet).toEqual({ kind: 'free', max: 60, enough });
    expect(input.vehicles).toBe(enough + Math.ceil(enough / 4) + 2);
    expect(toEngineProblem(problem, { vehicles: enough - 2 }).vehicles).toBe(enough - 2);
    expect(toEngineProblem(problem, { vehicles: 40 }).problem.vehicles).toBe(40);
    expect(toEngineProblem(problem, { vehicles: 4000 }).vehicles).toBe(60);
    expect(toEngineProblem(problem, { vehicles: 0 }).vehicles).toBe(1);
    // A fleet the instance states is a rule, not a setting.
    const bound = buildProblem(limited('bound', 20, 9), tenthsRules);
    expect(toEngineProblem(bound, { vehicles: 15 }).vehicles).toBe(9);
  });

  it('holds a capacity no route can fill as one the engine can count', () => {
    const problem = { ...buildProblem(free('capacity', 5), xtwRules), capacity: 1_000_000_000_000 };
    expect(toEngineProblem(problem).problem.capacity).toBe(2_147_483_647);
  });
});

describe('fewest routes first, as a cost', () => {
  it('ranks every plan of a small instance as the rules do', () => {
    const plans = everyPlan(5);
    expect(plans.length).toBe(501);
    for (let k = 0; k < 12; k++) {
      const problem = buildProblem(free(`rank-${k}`, 5), xtwRules);
      const { fixedCost, distanceBound } = toEngineProblem(problem);
      const outcomes = plans.map((plan) => outcomeOf(problem, plan)).sort(xtwRules.compare);
      const costs = outcomes.map((outcome) => outcome.distance + fixedCost * outcome.routes);
      for (let i = 1; i < outcomes.length; i++) {
        const order = Math.sign(xtwRules.compare(outcomes[i - 1], outcomes[i]));
        expect(Math.sign(costs[i - 1] - costs[i])).toBe(order);
      }
      expect(Math.max(...outcomes.map((outcome) => outcome.distance))).toBeLessThanOrEqual(distanceBound);
      expect(fixedCost).toBe(distanceBound + 1);
    }
  });

  it('charges nothing for a route where distance is all that counts', () => {
    expect(toEngineProblem(buildProblem(limited('free-routes', 9, 5), tenthsRules)).fixedCost).toBe(0);
  });

  it('stays exact on the hardest instance of the size of XTW', () => {
    // 1,000 customers in the corner of a 1,000 x 1,000 square opposite the depot: every leg is as long as legs
    // get, and a route per customer is as long as a plan gets, which is exactly the bound.
    const depot: SampleNode = { x: 0, y: 0, demand: 0, ready: 0, due: 1_000_000, service: 0 };
    const corner: SampleNode = { x: 1000, y: 1000, demand: 1, ready: 0, due: 1_000_000, service: 1 };
    const instance = (capacity: number): Instance =>
      parseInstance(
        writeXtw({
          name: 'LAB-corner',
          capacity,
          vehicles: null,
          nodes: [depot, ...Array<SampleNode>(1000).fill(corner)],
        })
      );
    const problem = buildProblem(instance(20), xtwRules);
    const alone = Array.from({ length: 1000 }, (_, i) => [i + 1]);
    const input = toEngineProblem(problem);
    expect(input.distanceBound).toBe(1000 * 2 * 1414);
    expect(outcomeOf(problem, alone).distance).toBe(input.distanceBound);
    expect(input).toMatchObject({ fixedCost: 2_828_001, vehicles: 65, fleet: { kind: 'free', max: 352, enough: 50 } });

    // The most expensive plan the engine can meet, at the largest fleet: below the engine's limit, and one more
    // vehicle would not be.
    const worst = (vehicles: number): number => (1000 + vehicles) * 1414 + vehicles * input.fixedCost;
    expect(worst(352)).toBeLessThan(ENGINE_SOFT_LIMIT);
    expect(worst(353)).toBeGreaterThanOrEqual(ENGINE_SOFT_LIMIT);
    expect(Number.isSafeInteger(worst(1000))).toBe(true);
    // One route less outweighs the longest distance there is.
    expect(input.fixedCost * 51).toBeGreaterThan(input.fixedCost * 50 + input.distanceBound);

    // Two customers to a vehicle need 500 routes, more than the engine's score can tell apart from a customer
    // left out: refused, not rounded.
    const refused = refusal(() => toEngineProblem(buildProblem(instance(2), xtwRules)));
    expect(refused.code).toBe('engine-range');
    expect(refused.data).toEqual({ what: 'fleet', value: 500, max: 352 });
  });

  it('refuses what the engine could not count exactly', () => {
    const problem = buildProblem(free('range', 6), xtwRules);
    const long = { ...problem, matrix: problem.matrix.map((d) => d * 1_000_000) };
    expect(refusal(() => toEngineProblem(long))).toMatchObject({ code: 'engine-range', data: { what: 'cost' } });
    const heavy = { ...problem, demand: problem.demand.map((d) => (d === 0 ? 0 : 1_000_000_000)) };
    expect(refusal(() => toEngineProblem(heavy))).toMatchObject({ code: 'engine-range', data: { what: 'demand' } });
    const closed = { ...problem, due: problem.due.map(() => 0) };
    expect(refusal(() => toEngineProblem(closed))).toMatchObject({ code: 'engine-range', data: { what: 'horizon' } });
    const stated = buildProblem(limited('range', 1000, 900), tenthsRules);
    const far = { ...stated, matrix: stated.matrix.map((d) => (d === 0 ? 0 : 600_000)) };
    expect(refusal(() => toEngineProblem(far))).toMatchObject({ code: 'engine-range', data: { what: 'fleet' } });
  });
});

describe('answers, both ways', () => {
  const instance = free('answers', 6);
  const input = toEngineProblem(buildProblem(instance, xtwRules), { vehicles: 4 });

  it('become the engine’s with a route per vehicle and the rest as left out', () => {
    expect(toEngineSolution(input, [[], [3, 1], [], [5]])).toEqual({
      routes: [[3, 1], [5], [], []],
      unassigned: [2, 4, 6],
    });
    expect(toEngineSolution(input, [])).toEqual({ routes: [[], [], [], []], unassigned: [1, 2, 3, 4, 5, 6] });
  });

  it('are refused when the engine cannot hold them', () => {
    expect(refusal(() => toEngineSolution(input, [[1], [2], [3], [4], [5]]))).toMatchObject({
      code: 'engine-fleet',
      data: { routes: 5, vehicles: 4 },
    });
    expect(refusal(() => toEngineSolution(input, [[1, 2], [2]])).data).toEqual({ customer: 2 });
    for (const customer of [0, 7, -1, 1.5, Number.NaN]) {
      expect(refusal(() => toEngineSolution(input, [[1, customer]]))).toMatchObject({
        code: 'engine-visit',
        data: { customer },
      });
    }
  });

  it('come back without the vehicles nobody used', () => {
    const answer = fromEngineSolution(input, { routes: [[], [2, 1], [], [6, 5, 4, 3]], unassigned: [] });
    expect(answer).toEqual({
      routes: [
        [2, 1],
        [6, 5, 4, 3],
      ],
      unassigned: [],
      fleetTooSmall: false,
    });
    expect(check(instance, xtwRules, answer.routes).served).toBe(6);
  });

  it('say when the fleet was too small, and when it was not the fleet', () => {
    const left = (routes: number[][], unassigned: number[]): boolean =>
      fromEngineSolution(input, { routes, unassigned }).fleetTooSmall;
    expect(left([[1], [2], [3], [4]], [5, 6])).toBe(true);
    expect(left([[1], [2], [3], []], [4, 5, 6])).toBe(false);
    expect(left([[1, 6], [2], [3, 5], [4]], [])).toBe(false);
  });
});

describe('the score to expect from the engine', () => {
  it('counts what is broken as the engine does', () => {
    const instance = parseInstance(
      writeXtw({
        name: 'LAB-score',
        capacity: 10,
        vehicles: null,
        nodes: [
          { x: 0, y: 0, demand: 0, ready: 0, due: 200, service: 0 },
          { x: 30, y: 40, demand: 6, ready: 0, due: 40, service: 10 },
          { x: 60, y: 80, demand: 7, ready: 0, due: 40, service: 10 },
          { x: 0, y: 90, demand: 1, ready: 0, due: 200, service: 30 },
        ],
      })
    );
    const problem = buildProblem(instance, xtwRules);
    const input = toEngineProblem(problem, { vehicles: 2 });
    const score = (routes: number[][]) => expectedEngineScore(input, check(instance, xtwRules, routes));
    // 1 is reached at 50 and is 10 late (1 started minute), 2 at 110 and is 70 late (2 minutes), 3 at 181 and is on
    // time; the way back ends at 301, 101 late; the load is 4 over. The distance is 50 + 50 + 61 + 90.
    expect(score([[1, 2, 3]])).toEqual({ hard: -(1 + 2 + 4 + 101), medium: 0, soft: -(251 + input.fixedCost) });
    expect(score([[3], []])).toEqual({ hard: 0 - 10, medium: -2, soft: -(180 + input.fixedCost) });
    const nothing = score([]);
    expect(nothing).toEqual({ hard: 0, medium: -3, soft: 0 });
    expect(Object.is(nothing?.hard, -0)).toBe(false);
    // What the engine cannot hold has no score.
    expect(score([[1], [2], [3]])).toBeNull();
    expect(
      score([
        [1, 1],
        [2, 3],
      ])
    ).toBeNull();
    expect(score([[1, 9]])).toBeNull();
  });
});
