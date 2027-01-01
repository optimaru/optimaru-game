// The routing module itself (public/engine/routing.*), run under Node and held against a walk along the routes
// and an exact method that share nothing with it.
import { describe, expect, it } from 'vitest';
import type { Rng } from '../rng.ts';
import { createRng } from '../rng.ts';
import { fingerprint } from './check.ts';
import { createNodeEngine } from './node.ts';
import sample from './samples/routing.ts';
import type { BestEvent, EngineScore, RoutingProblem, RoutingSolution, SolveOptions } from './types.ts';
import { EngineError } from './types.ts';

const engine = createNodeEngine();

/** Far above what any solve here takes, also on a busy machine: only the step limit ends a search. */
const timeLimitMs = 60_000;

interface Shape {
  customers: number;
  vehicles: number;
  /** Not every pair of opposite legs is equally long. */
  oneWay?: boolean;
  /** How wide the time windows are, in time units; absent = every customer is served at any time. */
  windows?: number;
  /** The depot closes, early enough to matter. */
  closes?: boolean;
  fixedCost?: number;
  latePenalty?: number;
  lateUnitsPerLeftOut?: number;
  search?: RoutingProblem['search'];
}

function problemOf(rng: Rng, shape: Shape): RoutingProblem {
  const nodes = shape.customers + 1;
  const at = Array.from({ length: nodes }, () => [rng.int(0, 400), rng.int(0, 400)] as const);
  const matrix = at.flatMap(([x, y]) =>
    at.map(([u, v]) => {
      const leg = Math.round(Math.sqrt((x - u) ** 2 + (y - v) ** 2));
      return shape.oneWay && leg > 0 ? leg + rng.int(0, 60) : leg;
    })
  );
  const per = (depot: number, customer: () => number): number[] => [
    depot,
    ...Array.from({ length: shape.customers }, customer),
  ];
  const horizon = 100_000;
  const ready = per(rng.int(0, 50), () => (shape.windows === undefined ? 0 : rng.int(0, 1200)));
  const due = ready.map((open, i) => {
    if (i === 0) return shape.closes ? open + rng.int(1200, 2500) : 0;
    return shape.windows === undefined ? horizon : open + rng.int(0, shape.windows);
  });
  const demand = per(0, () => rng.int(0, 9));
  const load = demand.reduce((sum, units) => sum + units, 0);
  return {
    nodeCount: nodes,
    matrix,
    demand,
    ready,
    due,
    service: per(0, () => rng.int(0, 40)),
    vehicles: shape.vehicles,
    capacity: Math.max(9, Math.ceil((load * 1.3) / shape.vehicles)),
    ...(shape.fixedCost === undefined ? {} : { vehicleFixedCost: shape.fixedCost }),
    ...(shape.latePenalty === undefined ? {} : { latePenaltyPerMinute: shape.latePenalty }),
    ...(shape.lateUnitsPerLeftOut === undefined ? {} : { lateUnitsPerLeftOut: shape.lateUnitsPerLeftOut }),
    ...(shape.search === undefined ? {} : { search: shape.search }),
  };
}

/** The customers in random order, dealt to the vehicles at random; some may be left out. */
function anyRoutes(rng: Rng, problem: RoutingProblem, leaveOut: boolean): RoutingSolution {
  const routes: number[][] = Array.from({ length: problem.vehicles }, () => []);
  const unassigned: number[] = [];
  const customers = rng.shuffle(Array.from({ length: problem.nodeCount - 1 }, (_, i) => i + 1));
  const used = rng.int(1, problem.vehicles);
  for (const customer of customers) {
    if (leaveOut && rng.chance(0.2)) unassigned.push(customer);
    else routes[rng.int(0, used - 1)]!.push(customer);
  }
  return { routes, unassigned };
}

interface Walk {
  distance: number;
  overload: number;
  /** Started late minutes of the services. */
  lateMinutes: number;
  /** The same in time units. */
  lateUnits: number;
  /** Time units after the depot closed. */
  lateReturn: number;
}

function walk(problem: RoutingProblem, route: readonly number[]): Walk {
  const leg = (from: number, to: number): number => problem.matrix[from * problem.nodeCount + to]!;
  const seen: Walk = { distance: 0, overload: 0, lateMinutes: 0, lateUnits: 0, lateReturn: 0 };
  if (route.length === 0) return seen;
  let time = problem.ready[0]!;
  let load = 0;
  let from = 0;
  for (const customer of route) {
    const arrival = time + leg(from, customer);
    const start = Math.max(arrival, problem.ready[customer]!);
    const late = Math.max(0, start - problem.due[customer]!);
    seen.lateMinutes += Math.ceil(late / 60);
    seen.lateUnits += late;
    time = start + problem.service[customer]!;
    load += problem.demand[customer]!;
    seen.distance += leg(from, customer);
    from = customer;
  }
  seen.distance += leg(from, 0);
  const back = time + leg(from, 0);
  if (problem.due[0]! > 0) seen.lateReturn = Math.max(0, back - problem.due[0]!);
  seen.overload = Math.max(0, load - problem.capacity);
  return seen;
}

/** The score as types.ts defines it. */
function scoreByHand(problem: RoutingProblem, solution: RoutingSolution): EngineScore {
  const penalty = problem.latePenaltyPerMinute ?? 0;
  const leftOut = problem.lateUnitsPerLeftOut ?? 0;
  let broken = 0;
  let missed = solution.unassigned.length * (leftOut || 1);
  let cost = 0;
  for (const route of solution.routes) {
    const { distance, overload, lateMinutes, lateUnits, lateReturn } = walk(problem, route);
    broken += overload;
    cost += distance + (route.length > 0 ? (problem.vehicleFixedCost ?? 0) : 0);
    if (penalty > 0) cost += penalty * lateMinutes + (penalty / 60) * lateReturn;
    else if (leftOut > 0) missed += lateUnits + lateReturn;
    else broken += lateMinutes + lateReturn;
  }
  return { hard: 0 - broken, medium: 0 - missed, soft: 0 - cost };
}

/**
 * The best plan that breaks nothing, by trying every order of every group of customers behind every fixed part: how many
 * it leaves out, which is as few as can be, and the least cost of that.
 */
function bestPlan(problem: RoutingProblem): { leftOut: number; cost: number } {
  const fixed = Array.from({ length: problem.vehicles }, (_, k) => Array.from(problem.fixed?.[k] ?? []));
  const open = Array.from({ length: problem.nodeCount - 1 }, (_, i) => i + 1).filter((c) => !fixed.flat().includes(c));
  const all = 1 << open.length;
  let best = new Array<number>(all).fill(Infinity);
  best[0] = 0;
  for (const part of fixed) {
    const alone = new Array<number>(all).fill(Infinity);
    const route = [...part];
    const extend = (group: number): void => {
      const { hard, medium, soft } = scoreByHand(problem, { routes: [route], unassigned: [] });
      if (hard === 0 && medium === 0) alone[group] = Math.min(alone[group]!, 0 - soft);
      open.forEach((customer, i) => {
        if ((group & (1 << i)) !== 0) return;
        route.push(customer);
        extend(group | (1 << i));
        route.pop();
      });
    };
    extend(0);
    best = best.map((_, group) => {
      let least = alone[0]! + best[group]!;
      for (let own = group; own > 0; own = (own - 1) & group) least = Math.min(least, alone[own]! + best[group ^ own]!);
      return least;
    });
  }
  const served = (group: number): number => open.filter((_, i) => (group & (1 << i)) !== 0).length;
  const most = Math.max(...best.map((cost, group) => (Number.isFinite(cost) ? served(group) : 0)));
  return { leftOut: open.length - most, cost: Math.min(...best.filter((_, group) => served(group) === most)) };
}

/** The least cost of a plan that breaks nothing and leaves nobody out; null when there is none. */
function optimum(problem: RoutingProblem): number | null {
  const { leftOut, cost } = bestPlan(problem);
  return leftOut === 0 ? cost : null;
}

/** An unfinished plan that breaks nothing: up to `count` customers, each behind whatever a random vehicle has already. */
function unfinished(rng: Rng, problem: RoutingProblem, count: number): number[][] {
  const fixed: number[][] = Array.from({ length: problem.vehicles }, () => []);
  for (const customer of rng.shuffle(Array.from({ length: problem.nodeCount - 1 }, (_, i) => i + 1))) {
    if (fixed.flat().length === count) break;
    const fits = fixed.filter((route) => {
      const { hard, medium } = scoreByHand(problem, { routes: [[...route, customer]], unassigned: [] });
      return hard === 0 && medium === 0;
    });
    if (fits.length > 0) rng.pick(fits).push(customer);
  }
  return fixed;
}

const levels = (score: EngineScore): number[] => [score.hard, score.medium, score.soft];

function better(a: EngineScore, b: EngineScore): boolean {
  const at = levels(a).findIndex((level, i) => level !== levels(b)[i]);
  return at >= 0 && levels(a)[at]! > levels(b)[at]!;
}

const shapes: { name: string; shape: Omit<Shape, 'customers' | 'vehicles'> }[] = [
  { name: 'distance alone', shape: {} },
  { name: 'one-way streets', shape: { oneWay: true } },
  { name: 'time windows', shape: { windows: 400, closes: true, oneWay: true } },
  { name: 'a price per vehicle', shape: { windows: 600, fixedCost: 5000 } },
  { name: 'a price for lateness', shape: { windows: 200, latePenalty: 7 } },
  { name: 'a price for lateness and a closing time', shape: { windows: 200, closes: true, latePenalty: 120 } },
  { name: 'everything at once', shape: { windows: 300, closes: true, oneWay: true, fixedCost: 900, latePenalty: 60 } },
  { name: 'a search for distance', shape: { windows: 600, closes: true, oneWay: true, search: 'distance' } },
];
/** Lateness beside the customers left out: a solve then ends at a plan that keeps the rules, not at the shortest. */
const counting: typeof shapes = [
  { name: 'lateness that counts', shape: { windows: 200, lateUnitsPerLeftOut: 1 } },
  { name: 'lateness that counts, and a closing time', shape: { windows: 300, closes: true, lateUnitsPerLeftOut: 600 } },
  {
    name: 'lateness that counts, and everything else',
    shape: { windows: 300, closes: true, oneWay: true, fixedCost: 900, lateUnitsPerLeftOut: 600, search: 'distance' },
  },
];

describe('the routing module', () => {
  it('gives the same answer for the same seed and step limit, on a used and on a new instance', async () => {
    const problem = problemOf(createRng('routing/repeat'), { customers: 60, vehicles: 12, windows: 700, closes: true });
    // These steps take several times the 100 ms between two progress reports: there is one at any load.
    const options = { timeLimitMs, stepLimit: 10_000, seed: 5 };
    const reports: number[] = [];
    const first = await engine.solve('routing', problem, options, undefined, ({ steps }) => reports.push(steps)).result;
    const second = await engine.solve('routing', problem, options).result;
    const third = await createNodeEngine().solve('routing', problem, options).result;
    expect(first.steps).toBe(10_000);
    expect(first.reproducible).toBe(true);
    expect(reports.length).toBeGreaterThan(0);
    expect(reports).toEqual([...reports].sort((a, b) => a - b));
    expect(first.steps).toBeGreaterThanOrEqual(reports.at(-1)!);
    expect(first.bests.length).toBeGreaterThan(3);
    for (const other of [second, third]) {
      expect(other.solution).toEqual(first.solution);
      expect(fingerprint(other)).toBe(fingerprint(first));
    }
    const seeded = await engine.solve('routing', problem, { ...options, seed: 6 }).result;
    expect(fingerprint(seeded)).not.toBe(fingerprint(first));
  });

  it('gives the answer it gave when this line was written', async () => {
    // A change here changes the par of every puzzle: it belongs to a deliberate change of the engine or its build.
    const result = await engine.solve('routing', sample.problem, sample.options).result;
    expect({ score: result.score, fingerprint: fingerprint(result) }).toEqual({
      score: { hard: 0, medium: 0, soft: -6553 },
      fingerprint: '80787fd0',
    });
  });

  it.each([...shapes, ...counting])('scores any routes as this file does: $name', async ({ name, shape }) => {
    const rng = createRng(`routing/score/${name}`);
    const seen = { broken: 0, sound: 0 };
    for (let round = 0; round < 60; round++) {
      const problem = problemOf(rng, { ...shape, customers: rng.int(1, 14), vehicles: rng.int(1, 5) });
      for (let k = 0; k < 4; k++) {
        const solution = anyRoutes(rng, problem, k % 2 === 1);
        const byHand = scoreByHand(problem, solution);
        expect(await engine.score('routing', problem, solution)).toEqual(byHand);
        seen[byHand.hard < 0 ? 'broken' : 'sound'] += 1;
      }
    }
    expect(seen.broken).toBeGreaterThan(10);
    expect(seen.sound).toBeGreaterThan(10);
  });

  it.each([...shapes, ...counting])('solves with bests that climb to the result: $name', async ({ name, shape }) => {
    const rng = createRng(`routing/climb/${name}`);
    for (let round = 0; round < 4; round++) {
      const problem = problemOf(rng, { ...shape, customers: rng.int(8, 40), vehicles: rng.int(3, 9) });
      const heard: BestEvent<RoutingSolution>[] = [];
      const options = { timeLimitMs, stepLimit: 800, seed: round };
      const result = await engine.solve('routing', problem, options, (best) => heard.push(best)).result;
      expect(heard).toEqual(result.bests);
      expect(result.bests[0]!.step).toBe(0);
      for (const [k, best] of result.bests.entries()) {
        expect(best.score).toEqual(scoreByHand(problem, best.solution));
        if (k === 0) continue;
        expect(better(best.score, result.bests[k - 1]!.score)).toBe(true);
        expect(best.step).toBeGreaterThanOrEqual(result.bests[k - 1]!.step);
      }
      const last = result.bests.at(-1)!;
      expect(result.solution).toEqual(last.solution);
      expect(result.score).toEqual(last.score);
      expect(await engine.score('routing', problem, result.solution)).toEqual(result.score);
      // Every customer once, an entry per vehicle.
      expect(result.solution.routes).toHaveLength(problem.vehicles);
      const visited = [...result.solution.routes.flat(), ...result.solution.unassigned].sort((a, b) => a - b);
      expect(visited).toEqual(Array.from({ length: problem.nodeCount - 1 }, (_, i) => i + 1));
    }
  });

  it.each(shapes)('finds the best plan of a small problem: $name', async ({ name, shape }) => {
    const rng = createRng(`routing/optimum/${name}`);
    let solved = 0;
    for (let round = 0; round < 12 && solved < 6; round++) {
      const problem = problemOf(rng, { ...shape, customers: rng.int(4, 6), vehicles: rng.int(2, 3) });
      const least = optimum(problem);
      if (least === null) continue; // no plan serves everybody in time
      solved += 1;
      const result = await engine.solve('routing', problem, { timeLimitMs, stepLimit: 1500, seed: 1 }).result;
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: 0 - least });
    }
    expect(solved).toBeGreaterThanOrEqual(4);
  });

  it.each(counting)('ends at its first plan with nobody late and nobody left out: $name', async ({ name, shape }) => {
    const rng = createRng(`routing/first/${name}`);
    let solved = 0;
    for (let round = 0; round < 12; round++) {
      const problem = problemOf(rng, { ...shape, customers: rng.int(4, 6), vehicles: rng.int(2, 3) });
      const stepLimit = 1500;
      const result = await engine.solve('routing', problem, { timeLimitMs, stepLimit, seed: 1 }).result;
      const sound = result.bests.filter(({ score }) => score.hard === 0 && score.medium === 0);
      if (optimum(problem) === null) {
        // No plan serves everybody in time: the engine gives the one that misses least, and says so.
        expect(sound).toHaveLength(0);
        expect(result.steps).toBe(stepLimit);
        continue;
      }
      solved += 1;
      expect(sound).toEqual([result.bests.at(-1)]);
      expect(result.steps).toBeLessThan(stepLimit);
      expect(result.reproducible).toBe(true);
      expect(scoreByHand(problem, result.solution)).toEqual(result.score);
    }
    expect(solved).toBeGreaterThanOrEqual(4);
  });

  it('puts fewer vehicles before a shorter way when a vehicle costs more than any way', async () => {
    const problem = problemOf(createRng('routing/fewest'), { customers: 12, vehicles: 6 });
    const roomy = { ...problem, capacity: 1000 };
    const options = { timeLimitMs, stepLimit: 1500, seed: 1 };
    const used = (solution: RoutingSolution): number => solution.routes.filter((route) => route.length > 0).length;
    const result = await engine.solve('routing', { ...roomy, vehicleFixedCost: 1_000_000 }, options).result;
    expect(used(result.solution)).toBe(1);
  });

  describe('a start', () => {
    const problem = problemOf(createRng('routing/start'), { customers: 20, vehicles: 5, windows: 900, closes: true });

    it('comes back unchanged when there is no time to search', async () => {
      const rng = createRng('routing/start/unchanged');
      for (let round = 0; round < 10; round++) {
        const start = anyRoutes(rng, problem, false);
        const result = await engine.solve('routing', problem, { timeLimitMs: 0, start }).result;
        expect(result.solution).toEqual(start);
        expect(result.score).toEqual(scoreByHand(problem, start));
        expect(result.steps).toBe(0);
        expect(result.bests).toHaveLength(1);
        expect(result.reproducible).toBe(true);
      }
    });

    it('is never made worse, and what it leaves out is placed', async () => {
      const good = (await engine.solve('routing', problem, { timeLimitMs, stepLimit: 3000 }).result).solution;
      const options: SolveOptions<RoutingSolution> = { timeLimitMs, stepLimit: 200, seed: 3, start: good };
      const again = await engine.solve('routing', problem, options).result;
      const before = scoreByHand(problem, good);
      expect(better(before, again.score)).toBe(false);
      expect(again.bests[0]!.score).toEqual(before);

      // One route is taken apart: its customers find a place again, and the other routes keep their order.
      const [first, ...rest] = good.routes;
      const part = { routes: [[], ...rest], unassigned: [...first!, ...good.unassigned] };
      const filled = await engine.solve('routing', problem, { timeLimitMs: 0, start: part }).result;
      expect(first!.length).toBeGreaterThan(1);
      expect(filled.solution.unassigned.length).toBeLessThan(part.unassigned.length);
      for (const [k, route] of rest.entries()) {
        const kept = filled.solution.routes[k + 1]!.filter((customer) => route.includes(customer));
        expect(kept).toEqual(route);
      }
    });

    it('may name fewer routes than vehicles, and need not list who is left out', async () => {
      const partial = { routes: [[3, 1], [2]] } as unknown as RoutingSolution;
      const score = await engine.score('routing', problem, partial);
      const unassigned = Array.from({ length: 17 }, (_, i) => i + 4);
      expect(score).toEqual(scoreByHand(problem, { routes: [[3, 1], [2], [], [], []], unassigned }));
    });
  });

  describe('with customers that are fixed', () => {
    const keeps = (solution: RoutingSolution, fixed: readonly number[][]): void => {
      expect(solution.routes.map((route, k) => route.slice(0, fixed[k]!.length))).toEqual(fixed);
    };

    it.each(shapes)('finds the best way to go on from an unfinished plan: $name', async ({ name, shape }) => {
      const rng = createRng(`routing/fixed/${name}`);
      for (let round = 0; round < 12; round++) {
        const customers = rng.int(4, 6);
        const board = problemOf(rng, { ...shape, customers, vehicles: rng.int(1, 3) });
        // All of them, all but one, and any number.
        const fixed = unfinished(rng, board, round < 4 ? customers - (round % 2) : rng.int(0, customers));
        const problem = { ...board, fixed };
        const result = await engine.solve('routing', problem, { timeLimitMs, stepLimit: 1000, seed: 1 }).result;
        const { leftOut, cost } = bestPlan(problem);
        expect(result.score).toEqual({ hard: 0, medium: 0 - leftOut, soft: 0 - cost });
        for (const best of result.bests) {
          keeps(best.solution, fixed);
          expect(best.score).toEqual(scoreByHand(board, best.solution));
        }
        expect(await engine.score('routing', problem, result.solution)).toEqual(result.score);
      }
    });

    it.each(counting)('ends at the first plan with nobody late and nobody left out: $name', async ({ name, shape }) => {
      const rng = createRng(`routing/fixed/${name}`);
      const seen = { sound: 0, deadEnds: 0 };
      for (let round = 0; round < 12; round++) {
        const board = problemOf(rng, { ...shape, customers: rng.int(4, 6), vehicles: rng.int(2, 3) });
        const fixed = unfinished(rng, board, rng.int(1, 4));
        const problem = { ...board, fixed };
        const result = await engine.solve('routing', problem, { timeLimitMs, stepLimit: 1000, seed: 1 }).result;
        const isSound = optimum(problem) !== null;
        seen[isSound ? 'sound' : 'deadEnds'] += 1;
        expect(result.score.hard === 0 && result.score.medium === 0).toBe(isSound);
        for (const best of result.bests) {
          keeps(best.solution, fixed);
          expect(best.score).toEqual(scoreByHand(board, best.solution));
        }
      }
      // Both kinds were drawn.
      expect(seen.sound).toBeGreaterThan(0);
      expect(seen.deadEnds).toBeGreaterThan(0);
    });

    // The depot at 0 of a road, customers at 300, 10 and 100.
    const road = [0, 300, 10, 100];
    const onTheRoad: RoutingProblem = {
      nodeCount: 4,
      matrix: road.flatMap((from) => road.map((to) => Math.abs(from - to))),
      demand: [0, 1, 1, 1],
      ready: [0, 0, 0, 0],
      due: [0, 5000, 5000, 5000],
      service: [0, 0, 0, 0],
      vehicles: 2,
      capacity: 3,
    };

    it('sends whoever comes past anyway, and counts the way home of a vehicle that gets nothing more', async () => {
      const problem = { ...onTheRoad, fixed: [[1], [2]] };
      const result = await engine.solve('routing', problem, { timeLimitMs, stepLimit: 200 }).result;
      expect(result.solution).toEqual({ routes: [[1, 3], [2]], unassigned: [] });
      expect(result.score).toEqual({ hard: 0, medium: 0, soft: -620 });
    });

    it('leaves out who can no longer be served in time, and says so', async () => {
      // One vehicle is far out, the other waits at its customer until 200: nobody is at customer 3 by 100.
      const problem = { ...onTheRoad, ready: [0, 0, 200, 0], due: [0, 5000, 5000, 100], fixed: [[1], [2]] };
      const result = await engine.solve('routing', problem, { timeLimitMs, stepLimit: 200 }).result;
      expect(result.solution).toEqual({ routes: [[1], [2]], unassigned: [3] });
      expect(result.score).toEqual({ hard: 0, medium: -1, soft: -620 });
    });

    it('takes no step when everything is fixed, and the usual ones when nothing is', async () => {
      const whole = { ...onTheRoad, fixed: [[3, 1], [2]] };
      const settled = await engine.solve('routing', whole, { timeLimitMs, stepLimit: 200 }).result;
      expect(settled.solution).toEqual({ routes: [[3, 1], [2]], unassigned: [] });
      expect(settled.score).toEqual({ hard: 0, medium: 0, soft: -620 });
      expect(settled).toMatchObject({ steps: 0, reproducible: true });
      expect(settled.bests).toHaveLength(1);

      const nothing = Array.from({ length: sample.problem.vehicles }, () => []);
      const open = await engine.solve('routing', { ...sample.problem, fixed: nothing }, sample.options).result;
      expect(fingerprint(open)).toBe('80787fd0');
    });

    it('takes a start and scores an answer only when they keep what is fixed', async () => {
      const problem = { ...onTheRoad, fixed: [[1], []] };
      const start: RoutingSolution = { routes: [[1, 2], [3]], unassigned: [] };
      const result = await engine.solve('routing', problem, { timeLimitMs: 0, start }).result;
      expect(result.solution).toEqual(start);
      expect(result.score).toEqual(scoreByHand(problem, start));
      expect(await engine.score('routing', problem, start)).toEqual(result.score);
      for (const routes of [
        [[2, 1], [3]],
        [[], [1, 2, 3]],
        [[3], [1, 2]],
      ]) {
        const other = { routes, unassigned: [] };
        const refusal = /routes\[0\] does not begin with problem\.fixed\[0\]: its customer number 1 must be 1/;
        await expect(engine.score('routing', problem, other)).rejects.toThrow(refusal);
        await expect(engine.solve('routing', problem, { timeLimitMs, start: other }).result).rejects.toThrow(refusal);
      }
    });
  });

  it("stops at the time limit, and says that the answer is this device's own", async () => {
    const problem = problemOf(createRng('routing/time'), { customers: 40, vehicles: 9 });
    for (const stepLimit of [0, 1_000_000_000]) {
      const result = await engine.solve('routing', problem, { timeLimitMs: 350, stepLimit }).result;
      expect(result.elapsedMs).toBeGreaterThanOrEqual(350);
      expect(result.steps).toBeGreaterThan(0);
      expect(result.reproducible).toBe(false);
      expect(result.cancelled).toBe(false);
      expect(await engine.score('routing', problem, result.solution)).toEqual(result.score);
    }
  });

  it('refuses what it cannot represent, says why, and works afterwards', async () => {
    const good: RoutingProblem = {
      nodeCount: 4,
      matrix: [0, 10, 20, 30, 10, 0, 10, 20, 20, 10, 0, 10, 30, 20, 10, 0],
      demand: [0, 1, 1, 1],
      ready: [0, 0, 0, 0],
      due: [0, 500, 500, 500],
      service: [0, 5, 5, 5],
      vehicles: 2,
      capacity: 3,
    };
    const options = { timeLimitMs, stepLimit: 100 };
    const problems: [unknown, RegExp][] = [
      [undefined, /problem is missing/],
      [{ ...good, nodeCount: 1 }, /problem\.nodeCount is 1: it must be a whole number from 2 to/],
      [{ ...good, nodeCount: '4' }, /problem\.nodeCount is the string "4"/],
      [{ ...good, matrix: good.matrix.length }, /problem\.matrix is 16: it must be an array/],
      [{ ...good, matrix: [0, 1, 1, 0] }, /problem\.matrix has 4 entries: it must have 16 \(nodeCount x nodeCount\)/],
      [{ ...good, matrix: Array.from(good.matrix, (leg, i) => (i === 6 ? -1 : leg)) }, /problem\.matrix\[6\] is -1/],
      [{ ...good, matrix: Array.from(good.matrix, (leg, i) => (i === 7 ? 1.5 : leg)) }, /problem\.matrix\[7\] is 1\.5/],
      [
        { ...good, matrix: Array.from(good.matrix, (leg, i) => (i === 7 ? null : leg)) },
        /problem\.matrix\[7\] is null/,
      ],
      [{ ...good, matrix: Array.from(good.matrix, () => 2 ** 53) }, /problem\.matrix\[0\] is 9\.007/],
      [{ ...good, matrix: Array.from(good.matrix, () => 200_000_000) }, /worst plan would cost/],
      [{ ...good, demand: [1, 1, 1, 1] }, /problem\.demand\[0\] is 1: node 0 is the depot/],
      [{ ...good, service: [5, 5, 5, 5] }, /problem\.service\[0\] is 5: node 0 is the depot/],
      [{ ...good, ready: [0, 0, 600, 0] }, /problem\.due\[2\] is 500, before problem\.ready\[2\] \(600\)/],
      [{ ...good, ready: [50, 0, 0, 0], due: [40, 500, 500, 500] }, /problem\.due\[0\] is 40, before/],
      [{ ...good, vehicles: 0 }, /problem\.vehicles is 0/],
      [{ ...good, capacity: Number.NaN }, /problem\.capacity is NaN/],
      [{ ...good, vehicleFixedCost: 2_000_000_000 }, /vehicleFixedCost/],
      [{ ...good, due: [900, 500, 500, 500], latePenaltyPerMinute: 90 }, /multiple of 60/],
      [{ ...good, latePenaltyPerMin: 60 }, /has a field "latePenaltyPerMin" that the engine does not read/],
      [{ ...good, lateUnitsPerLeftOut: 0.5 }, /problem\.lateUnitsPerLeftOut is 0\.5: it must be a whole number from 0/],
      [{ ...good, lateUnitsPerLeftOut: 1_000_001 }, /problem\.lateUnitsPerLeftOut is 1000001: .* to 1000000/],
      [{ ...good, lateUnitsPerLeftOut: 600, latePenaltyPerMinute: 60 }, /both lateUnitsPerLeftOut and latePenalty/],
      [
        { ...good, lateUnitsPerLeftOut: 600, matrix: Array.from(good.matrix, () => 4_000_000) },
        /worst plan would cost about 1200000000 .* 60 times because of lateUnitsPerLeftOut/,
      ],
      [{ ...good, search: 'local' }, /problem\.search is the string "local": it must be "default" or "distance"/],
      [{ ...good, search: 1 }, /problem\.search is 1: it must be "default" or "distance"/],
      [{ ...good, fixed: 3 }, /problem\.fixed is 3: it must be an array of arrays/],
      [{ ...good, fixed: [[1]] }, /problem\.fixed has 1 entries: it must have 2 \(one per vehicle\)/],
      [{ ...good, fixed: [[1], [2], [3]] }, /problem\.fixed has 3 entries: it must have 2/],
      [{ ...good, fixed: [[1], null] }, /problem\.fixed\[1\] is null: it must be an array/],
      [{ ...good, fixed: [[0], []] }, /problem\.fixed\[0\]\[0\] is 0: it must be a whole number from 1 to 3/],
      [{ ...good, fixed: [[], [4]] }, /problem\.fixed\[1\]\[0\] is 4: it must be a whole number from 1 to 3/],
      [{ ...good, fixed: [[1, 2], [2]] }, /problem\.fixed\[1\] visits customer 2, which fixed\[0\] visits already/],
      [{ ...good, fixed: [[], [3, 3]] }, /problem\.fixed\[1\] visits customer 3, which fixed\[1\] visits already/],
      [
        { ...good, capacity: 1, fixed: [[], [1, 2]] },
        /problem\.fixed\[1\] loads 2 units, more than problem\.capacity \(1\)/,
      ],
      [
        { ...good, due: [0, 500, 20, 500], fixed: [[1, 2], []] },
        /problem\.fixed\[0\]\[1\] is customer 2, whom the vehicle reaches at 25, after problem\.due\[2\] \(20\)/,
      ],
      [
        { ...good, due: [64, 500, 500, 500], fixed: [[3], []] },
        /problem\.fixed\[0\] is back at the depot at 65 at the earliest, after problem\.due\[0\] \(64\)/,
      ],
    ];
    const refusal = async (result: Promise<unknown>): Promise<EngineError> => {
      const problem = await result.then(
        () => null,
        (error: unknown) => error
      );
      expect(problem).toBeInstanceOf(EngineError);
      expect((problem as EngineError).reason).toBe('refused');
      return problem as EngineError;
    };
    for (const [problem, message] of problems) {
      expect((await refusal(engine.solve('routing', problem as RoutingProblem, options).result)).message).toMatch(
        message
      );
      const empty = { routes: [], unassigned: [1, 2, 3] };
      expect((await refusal(engine.score('routing', problem as RoutingProblem, empty))).message).toMatch(message);
    }

    const solutions: [unknown, RegExp][] = [
      [{ routes: [[1, 2, 1]], unassigned: [3] }, /routes\[0\] visits customer 1, which routes\[0\] visits already/],
      [{ routes: [[1, 2], [2]], unassigned: [3] }, /routes\[1\] visits customer 2, which routes\[0\] visits already/],
      [{ routes: [[1, 4]], unassigned: [] }, /routes\[0\]\[1\] is 4: it must be a whole number from 1 to 3/],
      [{ routes: [[0, 1]], unassigned: [] }, /routes\[0\]\[0\] is 0/],
      [{ routes: [[1], [2], [3]], unassigned: [] }, /routes has 3 routes: the problem has 2 vehicles/],
      [{ routes: [[1]], unassigned: [2] }, /customer 3 is in no route and not in unassigned/],
      [{ routes: [[1]], unassigned: [1, 2, 3] }, /unassigned lists customer 1, which routes\[0\] visits/],
      [{ routes: [[1]], unassigned: [2, 2, 3] }, /unassigned lists customer 2 twice/],
      [{ unassigned: [1, 2, 3] }, /routes is missing/],
    ];
    for (const [solution, message] of solutions) {
      const start = solution as RoutingSolution;
      expect((await refusal(engine.score('routing', good, start))).message).toMatch(message);
      expect((await refusal(engine.solve('routing', good, { ...options, start }).result)).message).toMatch(message);
    }

    const settings: [unknown, RegExp][] = [
      [{}, /options\.timeLimitMs is missing/],
      [{ timeLimitMs: -1 }, /options\.timeLimitMs is -1/],
      [{ timeLimitMs, stepLimit: 0.5 }, /options\.stepLimit is 0\.5/],
      [{ timeLimitMs, seed: -3 }, /options\.seed is -3/],
      [{ timeLimitMs, steps: 5 }, /options has a field "steps" that the engine does not read/],
    ];
    for (const [setting, message] of settings) {
      const wrong = setting as SolveOptions<RoutingSolution>;
      expect((await refusal(engine.solve('routing', good, wrong).result)).message).toMatch(message);
    }

    const result = await engine.solve('routing', good, options).result;
    expect(result.score).toEqual({ hard: 0, medium: 0, soft: 0 - optimum(good)! });
  });

  it('takes the default ways of counting lateness and of searching by name too', async () => {
    const named: RoutingProblem = { ...sample.problem, lateUnitsPerLeftOut: 0, search: 'default' };
    const result = await engine.solve('routing', named, sample.options).result;
    expect(fingerprint(result)).toBe('80787fd0');
  });

  it('reads typed arrays as it reads arrays', async () => {
    const { problem, options } = sample;
    const typed: RoutingProblem = {
      ...problem,
      matrix: Int32Array.from(problem.matrix),
      demand: Uint8Array.from(problem.demand),
      ready: Float64Array.from(problem.ready),
      due: Uint16Array.from(problem.due),
    };
    const result = await engine.solve('routing', typed, options).result;
    expect(fingerprint(result)).toBe('80787fd0');
  });
});
