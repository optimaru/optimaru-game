// From a Lab problem to the optimaru engine's routing problem and back, so that the engine optimizes exactly
// what the checker scores: the same integer matrix, the same windows and service times in the same unit, the
// depot's window, the same capacity.
//
// What the engine's score of an answer then is (engine.parity.test.ts holds the real engine to it):
//
//   hard    0 exactly when no capacity, window or closing time is broken;
//   medium  minus the number of customers left out;
//   soft    minus (total distance + vehicleFixedCost x routes used).
//
// "Fewest routes first, then distance" (XTW) needs a vehicleFixedCost F that one route always outweighs any
// distance. Every customer is entered by exactly one leg, no longer than its longest incoming leg, and at most
// one leg per customer returns to the depot, so no plan is longer than
//
//   D = sum over customers c of (max over i of d(i, c)) + d(c, 0),
//
// and F = D + 1 does it: a plan with fewer routes scores better whatever the two distances are.
//
// The engine folds its medium level into the soft one as medium x 10^9 + soft, so a soft total of 10^9 or more
// would outweigh a customer left out. Its module refuses a problem whose worst plan could reach that; it takes
// the worst plan as (n + R) x L + R x F, with L the longest leg and R = min(vehicles, n). So the fleet of a
// "fewest routes first" problem is bounded: R x (L + F) < 10^9 - n x L. On the largest XTW instance (1,000
// customers on a 1,000 x 1,000 square) F is about 1.6 million and the bound about 600 vehicles; every number
// involved stays far below 2^53, where a double is exact.
//
// The fleet. Solomon and Gehring & Homberger state one, and it is the limit. XTW has none, and the engine
// needs a number: too small and it leaves customers out, too large and every step that looks at the vehicles
// costs more for nothing. The baseline's answer is feasible, so its route count is a fleet that is surely
// enough; the default is that count plus a quarter and two, which leaves the construction room without
// handing the search hundreds of vehicles it will never use. The page can ask for more, up to `fleet.max`.
//
// The start. The engine places every customer before it searches, and its time limit cuts that short too: on
// 1,000 customers the construction alone takes about a second in a browser, so a one-second solve from nothing
// ends with customers left out. A solve that starts from the baseline's answer
// (`start: toEngineSolution(input, baseline(problem))`) has a complete answer from the first moment on, and the
// engine never returns a worse one than its start.
//
// All this is about one solve. How the page spends a visitor's time, on several of them, is in drive/ and in
// docs/lab-engine.md: it takes the mapping from here, without the fixed cost.
import type { EngineScore, RoutingProblem, RoutingSolution } from '@/lib/engine/types';
import { baseline } from './baseline.ts';
import type { CheckResult } from './check.ts';
import { LabError } from './errors.ts';
import type { Problem } from './problem.ts';

/** The engine keeps a customer left out ahead of the cost only while a plan's cost stays below this. */
export const ENGINE_SOFT_LIMIT = 1_000_000_000;
/** One late "minute" of the engine's hard score is this many time units; every started one counts. */
export const ENGINE_LATE_UNIT = 60;
const INT32_MAX = 2_147_483_647;
const ENGINE_MAX_VEHICLES = 100_000;

export interface EngineInput {
  /** What to hand to `engine.solve('routing', ...)` and `engine.score('routing', ...)`. */
  problem: RoutingProblem;
  /** The number of vehicles of `problem`. */
  vehicles: number;
  fleet: {
    /** 'limit': the fleet size is the instance's own limit. 'free': the rules set none and the number was chosen. */
    kind: 'limit' | 'free';
    /** The most vehicles a problem of this instance may have (equal to `vehicles` for 'limit'). */
    max: number;
    /** The baseline's route count, a fleet that is enough for a feasible answer; null for 'limit'. */
    enough: number | null;
  };
  /** vehicleFixedCost: 0 when the objective is distance alone. */
  fixedCost: number;
  /** D above: no plan's total distance exceeds it. */
  distanceBound: number;
}

export interface EngineInputOptions {
  /** For a free fleet: how many vehicles to give the engine (1..fleet.max). Ignored when the instance sets a limit. */
  vehicles?: number;
}

function refuse(what: string, value: number, max: number, message: string): never {
  throw new LabError('engine-range', message, { what, value, max });
}

/**
 * The engine problem of a Lab problem. Throws LabError 'engine-range' when the instance's numbers cannot be
 * scored exactly by the engine ({ what: 'cost' | 'fleet' | 'demand' | 'horizon', value, max }).
 */
export function toEngineProblem(problem: Problem, options: EngineInputOptions = {}): EngineInput {
  const { n, matrix } = problem;
  const nodes = n + 1;

  let longestLeg = 0;
  let distanceBound = 0;
  for (let c = 1; c <= n; c++) {
    let longestIn = 0;
    for (let i = 0; i < nodes; i++) {
      const d = matrix[i * nodes + c];
      if (d > longestIn) longestIn = d;
    }
    distanceBound += longestIn + matrix[c * nodes];
  }
  for (let i = 0; i < matrix.length; i++) if (matrix[i] > longestLeg) longestLeg = matrix[i];

  let totalDemand = 0;
  for (let c = 1; c <= n; c++) totalDemand += problem.demand[c];
  if (totalDemand > INT32_MAX) {
    refuse(
      'demand',
      totalDemand,
      INT32_MAX,
      `the demands add up to ${totalDemand}; the engine counts up to ${INT32_MAX}`
    );
  }
  if (problem.due[0] <= 0) {
    refuse('horizon', problem.due[0], 0, 'the depot closes at 0, which the engine reads as a depot that never closes');
  }

  const fixedCost = problem.objective === 'routes-then-distance' ? distanceBound + 1 : 0;
  // The engine module's own test: (n + R) x L + R x F < 10^9, with R = min(vehicles, n).
  const room = ENGINE_SOFT_LIMIT - 1 - n * longestLeg;
  const most = Math.min(n, ENGINE_MAX_VEHICLES, room < 0 ? 0 : Math.floor(room / (longestLeg + fixedCost)));
  if (most < 1) {
    const worst = (n + 1) * longestLeg + fixedCost;
    refuse(
      'cost',
      worst,
      ENGINE_SOFT_LIMIT - 1,
      `a plan could cost ${worst}; the engine's score is exact below ${ENGINE_SOFT_LIMIT}`
    );
  }

  let vehicles: number;
  let fleet: EngineInput['fleet'];
  if (problem.vehicles !== null) {
    // More vehicles than customers are never used.
    vehicles = Math.min(problem.vehicles, n);
    if (vehicles > most) {
      refuse(
        'fleet',
        vehicles,
        most,
        `the fleet of ${vehicles} is more than the engine's score can hold exactly (${most})`
      );
    }
    fleet = { kind: 'limit', max: vehicles, enough: null };
  } else {
    const enough = baseline(problem).length;
    if (enough > most) {
      refuse(
        'fleet',
        enough,
        most,
        `the instance needs about ${enough} vehicles; the engine's score is exact up to ${most}`
      );
    }
    const wanted = options.vehicles ?? enough + Math.ceil(enough / 4) + 2;
    vehicles = Math.max(1, Math.min(most, Math.floor(wanted)));
    fleet = { kind: 'free', max: most, enough };
  }

  return {
    problem: {
      nodeCount: nodes,
      matrix,
      demand: problem.demand,
      ready: problem.ready,
      due: problem.due,
      service: problem.service,
      vehicles,
      // A capacity beyond the total demand never binds; the engine reads 32-bit capacities.
      capacity: Math.min(problem.capacity, INT32_MAX),
      vehicleFixedCost: fixedCost,
    },
    vehicles,
    fleet,
    fixedCost,
    distanceBound,
  };
}

/**
 * Routes (customers 1..n, as the checker takes them) as the engine's solution: one entry per vehicle, the
 * customers in no route as unassigned. For `score`, and as the `start` of a solve. The routes may break a
 * capacity or a window, but the engine can only hold routes that visit a customer once: throws LabError
 * 'engine-visit' for a customer visited twice or a number that is no customer, and 'engine-fleet' for more
 * routes than the problem has vehicles.
 */
export function toEngineSolution(input: EngineInput, routes: readonly (readonly number[])[]): RoutingSolution {
  const used = routes.filter((route) => route.length > 0).map((route) => [...route]);
  if (used.length > input.vehicles) {
    throw new LabError('engine-fleet', `${used.length} routes for an engine problem of ${input.vehicles} vehicles`, {
      routes: used.length,
      vehicles: input.vehicles,
    });
  }
  const visited = new Uint8Array(input.problem.nodeCount);
  for (const route of used) {
    for (const customer of route) {
      if (!Number.isInteger(customer) || customer < 1 || customer >= input.problem.nodeCount) {
        throw new LabError('engine-visit', `${customer} is no customer of this instance`, { customer });
      }
      if (visited[customer] === 1) {
        throw new LabError('engine-visit', `customer ${customer} is visited twice`, { customer });
      }
      visited[customer] = 1;
    }
  }
  const unassigned: number[] = [];
  for (let customer = 1; customer < input.problem.nodeCount; customer++) {
    if (visited[customer] === 0) unassigned.push(customer);
  }
  while (used.length < input.vehicles) used.push([]);
  return { routes: used, unassigned };
}

export interface EngineAnswer {
  /** The routes that visit someone: what `check` and `formatSolution` take. */
  routes: number[][];
  /** Customers the engine left out (an answer with any is not feasible: the checker reports them as missing). */
  unassigned: number[];
  /**
   * Customers were left out while every vehicle was in use: the fleet was too small for this run. With a free
   * fleet below `fleet.max`, giving the engine more vehicles is the remedy. When customers are left out and a
   * vehicle is still unused, the fleet is not the reason: the time ran out before every customer was placed,
   * or a customer cannot be served at all.
   */
  fleetTooSmall: boolean;
}

/** Reads the engine's solution back. */
export function fromEngineSolution(input: EngineInput, solution: RoutingSolution): EngineAnswer {
  const routes = solution.routes.filter((route) => route.length > 0).map((route) => [...route]);
  const unassigned = [...solution.unassigned];
  return { routes, unassigned, fleetTooSmall: unassigned.length > 0 && routes.length >= input.vehicles };
}

/**
 * The score the engine must give an answer the checker has checked, or null for an answer the engine cannot
 * hold (a customer twice, an entry that is no customer, more routes than vehicles).
 *
 * Hard counts what the engine counts: the load above the capacity per route, the lateness of each late start
 * in started units of 60, and the time units a route is back after the depot closes.
 */
export function expectedEngineScore(input: EngineInput, result: CheckResult): EngineScore | null {
  let hard = 0;
  let missing = 0;
  for (const violation of result.violations) {
    switch (violation.code) {
      case 'customer-repeated':
      case 'customer-out-of-range':
        return null;
      case 'customer-missing':
        missing += 1;
        break;
      case 'capacity-exceeded':
        hard += violation.excess;
        break;
      case 'late-start':
        hard += Math.ceil(violation.late / ENGINE_LATE_UNIT);
        break;
      case 'late-return':
        hard += violation.late;
        break;
      case 'fleet-exceeded':
        break;
    }
  }
  if (result.routes > input.vehicles) return null;
  // 0 - x, not -x: a level without penalty is 0, never -0.
  return { hard: 0 - hard, medium: 0 - missing, soft: 0 - (result.distance + input.fixedCost * result.routes) };
}
