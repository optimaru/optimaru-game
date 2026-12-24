// The checker: what a set of routes is worth on an instance under given rules, and everything that is wrong
// with it.
//
// It replays the routes as the publishers describe a route: leave the depot when it opens, travel, wait when
// early, start service, serve, travel on, and come back. All of it is integer arithmetic in the rules' unit,
// one pass over the stops (linear time), and it reports every violation, not the first one.
import type { Instance } from './instance.ts';
import type { Outcome, Rules } from './rules.ts';

export type Violation =
  /** A customer in no route. */
  | { code: 'customer-missing'; customer: number }
  /** A customer visited more than once; `routes` lists the route of every visit. */
  | { code: 'customer-repeated'; customer: number; times: number; routes: number[] }
  /** A route entry that is no customer of the instance (customers are 1..n; 0 is the depot and is not listed). */
  | { code: 'customer-out-of-range'; route: number; position: number; value: number }
  /** A route that carries more than the capacity. */
  | { code: 'capacity-exceeded'; route: number; load: number; capacity: number; excess: number }
  /** A service that starts after its window has closed, by `late` units. */
  | {
      code: 'late-start';
      route: number;
      position: number;
      customer: number;
      start: number;
      due: number;
      late: number;
    }
  /** A route that is back at the depot after it has closed, by `late` units. */
  | { code: 'late-return'; route: number; end: number; due: number; late: number }
  /** More routes than the fleet has vehicles. */
  | { code: 'fleet-exceeded'; routes: number; limit: number; excess: number };

export type ViolationCode = Violation['code'];

export interface Stop {
  customer: number;
  /** When the vehicle arrives. */
  arrival: number;
  /** When service starts: the arrival, or the ready time when the vehicle is early. */
  start: number;
  /** start - arrival. */
  wait: number;
  /** How long after the due time service starts; 0 when on time. */
  late: number;
}

export interface RouteReport {
  /** The index of this route in the routes given (0-based). */
  route: number;
  /** The customers visited, in order (entries that are no customer are left out). */
  stops: Stop[];
  /** The demand carried. */
  load: number;
  /** The route's distance, back to the depot included. */
  distance: number;
  /** When the route leaves the depot: ready[0]. */
  departure: number;
  /** When the route is back at the depot. */
  end: number;
  /** end - departure: travel, waiting and service. */
  duration: number;
  /** The waiting of all its stops. */
  wait: number;
}

export interface CheckResult extends Outcome {
  /** True when there is no violation at all. */
  feasible: boolean;
  /** Routes that visit at least one entry. Empty routes are not vehicles. */
  routes: number;
  /** Total distance, in the rules' unit. */
  distance: number;
  /** The routes given that were empty (ignored; a file should not list them). */
  emptyRoutes: number;
  /** Customers visited at least once. */
  served: number;
  /** The sum of the routes' durations and of their waiting. */
  duration: number;
  wait: number;
  /** One report per non-empty route, in the order given. */
  routeReports: RouteReport[];
  /**
   * Route by route: entries out of range, capacity, late starts in visit order, late return. Then repeated
   * customers, missing customers (both ascending), and the fleet.
   */
  violations: Violation[];
}

export interface CheckOptions {
  /** The rules' matrix of this instance, if it was already built; without it, each leg is computed as needed. */
  matrix?: Int32Array;
}

/**
 * Checks routes (customers numbered 1..n, depot not listed) on an instance under the given rules.
 * Never throws for what the routes contain: whatever is wrong is a violation in the result.
 */
export function check(
  instance: Instance,
  rules: Rules,
  routes: readonly (readonly number[])[],
  options: CheckOptions = {}
): CheckResult {
  const { n, x, y, demand, ready, due, service, capacity } = instance;
  const nodes = n + 1;
  const { unit } = rules;
  const matrix = options.matrix && options.matrix.length === nodes * nodes ? options.matrix : null;
  const leg =
    matrix !== null
      ? (from: number, to: number): number => matrix[from * nodes + to]
      : (from: number, to: number): number => rules.distance(x[from] - x[to], y[from] - y[to]);

  const opens = ready[0] * unit;
  const closes = due[0] * unit;
  const visits = new Int32Array(nodes);
  const violations: Violation[] = [];
  const routeReports: RouteReport[] = [];
  let used = 0;
  let emptyRoutes = 0;
  let totalDistance = 0;
  let totalDuration = 0;
  let totalWait = 0;
  let repeated = false;

  for (let r = 0; r < routes.length; r++) {
    const route = routes[r];
    if (route.length === 0) {
      emptyRoutes += 1;
      continue;
    }
    used += 1;
    const stops: Stop[] = [];
    const late: Violation[] = [];
    let load = 0;
    let distance = 0;
    let wait = 0;
    let at = 0;
    let time = opens;
    for (let p = 0; p < route.length; p++) {
      const customer = route[p];
      if (!Number.isInteger(customer) || customer < 1 || customer > n) {
        violations.push({ code: 'customer-out-of-range', route: r, position: p, value: customer });
        continue;
      }
      visits[customer] += 1;
      if (visits[customer] === 2) repeated = true;
      load += demand[customer];
      const d = leg(at, customer);
      distance += d;
      const arrival = time + d;
      const opening = ready[customer] * unit;
      const closing = due[customer] * unit;
      const start = arrival < opening ? opening : arrival;
      const lateBy = start > closing ? start - closing : 0;
      if (lateBy > 0) {
        late.push({ code: 'late-start', route: r, position: p, customer, start, due: closing, late: lateBy });
      }
      stops.push({ customer, arrival, start, wait: start - arrival, late: lateBy });
      wait += start - arrival;
      time = start + service[customer] * unit;
      at = customer;
    }
    const back = leg(at, 0);
    distance += back;
    const end = time + back;
    if (load > capacity) {
      violations.push({ code: 'capacity-exceeded', route: r, load, capacity, excess: load - capacity });
    }
    for (const violation of late) violations.push(violation);
    if (end > closes) {
      violations.push({ code: 'late-return', route: r, end, due: closes, late: end - closes });
    }
    routeReports.push({ route: r, stops, load, distance, departure: opens, end, duration: end - opens, wait });
    totalDistance += distance;
    totalDuration += end - opens;
    totalWait += wait;
  }

  let served = 0;
  if (repeated) {
    const where = new Map<number, number[]>();
    for (const report of routeReports) {
      for (const stop of report.stops) {
        if (visits[stop.customer] < 2) continue;
        const list = where.get(stop.customer);
        if (list === undefined) where.set(stop.customer, [report.route]);
        else list.push(report.route);
      }
    }
    for (let customer = 1; customer <= n; customer++) {
      if (visits[customer] > 1) {
        violations.push({
          code: 'customer-repeated',
          customer,
          times: visits[customer],
          routes: where.get(customer) ?? [],
        });
      }
    }
  }
  for (let customer = 1; customer <= n; customer++) {
    if (visits[customer] === 0) violations.push({ code: 'customer-missing', customer });
    else served += 1;
  }
  const limit = rules.fleetLimit(instance);
  if (limit !== null && used > limit) {
    violations.push({ code: 'fleet-exceeded', routes: used, limit, excess: used - limit });
  }

  return {
    feasible: violations.length === 0,
    routes: used,
    distance: totalDistance,
    emptyRoutes,
    served,
    duration: totalDuration,
    wait: totalWait,
    routeReports,
    violations,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Comparing results

export interface Comparison {
  /**
   * How `a` stands against `b` under the rules. An answer that is not feasible has no rank: 'infeasible'.
   */
  verdict: 'better' | 'equal' | 'worse' | 'infeasible';
  /** a.routes - b.routes. */
  routes: number;
  /** a.distance - b.distance, in the rules' unit. */
  distance: number;
  /**
   * The distance difference as a fraction of b's distance (0.012 = 1.2 % longer). Null where one number
   * would mislead: under "fewest routes first" when the route counts differ (a route less usually costs
   * distance), and when b's distance is 0.
   */
  gap: number | null;
}

/**
 * Compares a result with another: the best known, the engine's, the visitor's previous best.
 * `b` is taken as feasible (a best-known value is).
 */
export function compareOutcomes(rules: Rules, a: Outcome & { feasible?: boolean }, b: Outcome): Comparison {
  const routes = a.routes - b.routes;
  const distance = a.distance - b.distance;
  const order = rules.compare(a, b);
  const verdict = a.feasible === false ? 'infeasible' : order < 0 ? 'better' : order > 0 ? 'worse' : 'equal';
  const comparable = rules.objective === 'distance' || routes === 0;
  return { verdict, routes, distance, gap: comparable && b.distance > 0 ? distance / b.distance : null };
}

export interface CostAgreement {
  /** 'absent': the file has no Cost line. 'agrees' / 'differs': against the recomputed distance. */
  status: 'agrees' | 'differs' | 'absent';
  /** The Cost value in the rules' unit, or null when absent or when it has more decimals than the unit holds. */
  stated: number | null;
}

/**
 * Whether the Cost line of a solution file states the distance the checker computed. Where they differ, the
 * computed one counts: that is the publisher's rule too.
 */
export function costAgreement(rules: Rules, cost: string | null, distance: number): CostAgreement {
  if (cost === null) return { status: 'absent', stated: null };
  const stated = rules.parseDistance(cost);
  return { status: stated === distance ? 'agrees' : 'differs', stated };
}
