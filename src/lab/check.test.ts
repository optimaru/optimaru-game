import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib/rng';
import type { Rng } from '@/lib/rng';
import { check, compareOutcomes, costAgreement } from './check.ts';
import type { CheckResult, Violation } from './check.ts';
import { parseInstance } from './instance.ts';
import type { Instance } from './instance.ts';
import { allRules, tenthsRules, xtwRules } from './rules.ts';
import type { Rules } from './rules.ts';
import { randomSample, writeClassic, writeXtw } from './testing/samples.ts';
import type { SampleNode } from './testing/samples.ts';

type Row = [x: number, y: number, demand: number, ready: number, due: number, service: number];

function instanceOf(rows: Row[], capacity: number, vehicles: number | null = null): Instance {
  const nodes: SampleNode[] = rows.map(([x, y, demand, ready, due, service]) => ({
    x,
    y,
    demand,
    ready,
    due,
    service,
  }));
  const sample = { name: 'LAB-check', capacity, vehicles, nodes };
  return parseInstance(vehicles === null ? writeXtw(sample) : writeClassic(sample));
}

// Distances from the depot at (0, 0): 5, 10, 10 and sqrt(13) = 3.605...; 1 to 2 is 5, 2 to 3 is sqrt(40) = 6.324...
const ROWS: Row[] = [
  [0, 0, 0, 0, 100, 0],
  [3, 4, 10, 0, 50, 5],
  [6, 8, 20, 20, 30, 5],
  [0, 10, 30, 0, 100, 5],
  [2, 3, 5, 0, 50, 5],
];

const codes = (result: CheckResult): string[] => result.violations.map((violation) => violation.code);

describe('a route worked out by hand', () => {
  const instance = instanceOf(ROWS, 60);

  it('under the XTW rules', () => {
    const result = check(instance, xtwRules, [[1, 2, 3], [4]]);
    expect(result).toMatchObject({ feasible: true, routes: 2, distance: 26 + 8, served: 4, emptyRoutes: 0 });
    expect(result.violations).toEqual([]);
    expect(result.routeReports).toEqual([
      {
        route: 0,
        stops: [
          { customer: 1, arrival: 5, start: 5, wait: 0, late: 0 },
          // 5 + 5 of service + 5 of travel is 15; the window opens at 20.
          { customer: 2, arrival: 15, start: 20, wait: 5, late: 0 },
          { customer: 3, arrival: 31, start: 31, wait: 0, late: 0 },
        ],
        load: 60,
        distance: 5 + 5 + 6 + 10,
        departure: 0,
        end: 46,
        duration: 46,
        wait: 5,
      },
      {
        route: 1,
        stops: [{ customer: 4, arrival: 4, start: 4, wait: 0, late: 0 }],
        load: 5,
        distance: 8,
        departure: 0,
        end: 13,
        duration: 13,
        wait: 0,
      },
    ]);
    expect(result.duration).toBe(59);
    expect(result.wait).toBe(5);
  });

  it('under the rules of Solomon and Gehring & Homberger, in tenths', () => {
    const result = check(instance, tenthsRules, [[1, 2, 3], [4]]);
    expect(result).toMatchObject({ feasible: true, routes: 2, distance: 263 + 72 });
    expect(result.routeReports[0].stops.map((stop) => [stop.arrival, stop.start])).toEqual([
      [50, 50],
      [150, 200],
      [313, 313],
    ]);
    expect(result.routeReports[0]).toMatchObject({ distance: 263, end: 463, wait: 50, load: 60 });
  });

  it('leaves the depot when it opens, not at 0', () => {
    const late = instanceOf([[0, 0, 0, 7, 100, 0], ...ROWS.slice(1)], 60);
    const result = check(late, xtwRules, [[1]]);
    expect(result.routeReports[0]).toMatchObject({ departure: 7, end: 22, duration: 15 });
    expect(result.routeReports[0].stops[0].arrival).toBe(12);
  });
});

describe('the edges of what is allowed', () => {
  it('service may start exactly when the window closes, and not one unit later', () => {
    // Customer 3 is reached at 31 (31.3 in tenths).
    const at = (due: number): Instance => instanceOf(ROWS.with(3, [0, 10, 30, 0, due, 5]), 60);
    const others = [[1, 2, 3], [4]];
    expect(check(at(31), xtwRules, others).feasible).toBe(true);
    expect(check(at(30), xtwRules, others).violations).toEqual([
      { code: 'late-start', route: 0, position: 2, customer: 3, start: 31, due: 30, late: 1 },
    ]);
    expect(check(at(32), tenthsRules, others).feasible).toBe(true);
    expect(check(at(31), tenthsRules, others).violations).toEqual([
      { code: 'late-start', route: 0, position: 2, customer: 3, start: 313, due: 310, late: 3 },
    ]);
  });

  it('a route may be back exactly when the depot closes, and not one unit later', () => {
    const closing = (time: number): Instance => instanceOf(ROWS.with(0, [0, 0, 0, 0, time, 0]), 60);
    const others = [[1, 2, 3], [4]];
    expect(check(closing(46), xtwRules, others).feasible).toBe(true);
    expect(check(closing(45), xtwRules, others).violations).toEqual([
      { code: 'late-return', route: 0, end: 46, due: 45, late: 1 },
    ]);
    expect(check(closing(47), tenthsRules, others).feasible).toBe(true);
    expect(check(closing(46), tenthsRules, others).violations).toEqual([
      { code: 'late-return', route: 0, end: 463, due: 460, late: 3 },
    ]);
  });

  it('a route may be full, and not one unit more', () => {
    expect(check(instanceOf(ROWS, 60), xtwRules, [[1, 2, 3], [4]]).feasible).toBe(true);
    expect(check(instanceOf(ROWS, 59), xtwRules, [[1, 2, 3], [4]]).violations).toEqual([
      { code: 'capacity-exceeded', route: 0, load: 60, capacity: 59, excess: 1 },
    ]);
  });

  it('may use the whole fleet where the rules count it, and not one vehicle more', () => {
    const routes = [[1], [2], [3], [4]];
    expect(check(instanceOf(ROWS, 60, 4), tenthsRules, routes).feasible).toBe(true);
    expect(check(instanceOf(ROWS, 60, 3), tenthsRules, routes).violations).toEqual([
      { code: 'fleet-exceeded', routes: 4, limit: 3, excess: 1 },
    ]);
    expect(check(instanceOf(ROWS, 60, 3), xtwRules, routes).feasible).toBe(true);
  });

  it('is decided in integers where adding decimals would be wrong', () => {
    // The legs are 2.2, 6.4 and 1.4: 10.0 exactly, but 10.000000000000002 when added as doubles. A checker in
    // floating point calls the last customer late.
    expect(2.2 + 6.4 + 1.4).toBeGreaterThan(10);
    const tight = instanceOf(
      [
        [0, 0, 0, 0, 100, 0],
        [2, 1, 1, 0, 100, 0],
        [7, 5, 1, 0, 100, 0],
        [8, 6, 1, 0, 10, 0],
      ],
      10,
      1
    );
    const result = check(tight, tenthsRules, [[1, 2, 3]]);
    expect(result.feasible).toBe(true);
    expect(result.routeReports[0].stops[2]).toEqual({ customer: 3, arrival: 100, start: 100, wait: 0, late: 0 });
  });
});

describe('everything that is wrong, not the first thing', () => {
  const instance = instanceOf(ROWS, 60);

  it('customers left out', () => {
    const result = check(instance, xtwRules, [[3], []]);
    expect(result.violations).toEqual([
      { code: 'customer-missing', customer: 1 },
      { code: 'customer-missing', customer: 2 },
      { code: 'customer-missing', customer: 4 },
    ]);
    expect(result).toMatchObject({ feasible: false, served: 1, routes: 1, emptyRoutes: 1 });
    expect(check(instance, xtwRules, [])).toMatchObject({ feasible: false, routes: 0, distance: 0, served: 0 });
  });

  it('customers served twice, in one route or in several', () => {
    const result = check(instance, xtwRules, [[4, 4], [1, 2], [3], [4]]);
    expect(result.violations).toEqual([{ code: 'customer-repeated', customer: 4, times: 3, routes: [0, 0, 3] }]);
    // Every visit is driven and loaded.
    expect(result.routeReports[0]).toMatchObject({ load: 10, distance: 8 });
  });

  it('numbers that are no customer', () => {
    const result = check(instance, xtwRules, [[0, 1, 5, 2, 0], [3], [4, 1.5, Number.NaN, -1]]);
    expect(result.violations).toEqual([
      { code: 'customer-out-of-range', route: 0, position: 0, value: 0 },
      { code: 'customer-out-of-range', route: 0, position: 2, value: 5 },
      { code: 'customer-out-of-range', route: 0, position: 4, value: 0 },
      { code: 'customer-out-of-range', route: 2, position: 1, value: 1.5 },
      { code: 'customer-out-of-range', route: 2, position: 2, value: Number.NaN },
      { code: 'customer-out-of-range', route: 2, position: 3, value: -1 },
    ]);
    // They are passed over: the rest of the route is still timed.
    expect(result.routeReports[0].stops.map((stop) => stop.customer)).toEqual([1, 2]);
  });

  it('all of it at once, in a fixed order', () => {
    const tight = instanceOf(
      [
        [0, 0, 0, 0, 40, 0],
        [3, 4, 10, 0, 4, 5],
        [6, 8, 20, 20, 30, 5],
        [0, 10, 30, 0, 100, 5],
        [2, 3, 5, 0, 3, 5],
        [1, 1, 5, 0, 100, 5],
      ],
      50,
      1
    );
    const result = check(tight, tenthsRules, [[1, 2, 3], [], [9, 4], [1]]);
    expect(result.violations).toEqual([
      { code: 'capacity-exceeded', route: 0, load: 60, capacity: 50, excess: 10 },
      { code: 'late-start', route: 0, position: 0, customer: 1, start: 50, due: 40, late: 10 },
      { code: 'late-return', route: 0, end: 463, due: 400, late: 63 },
      { code: 'customer-out-of-range', route: 2, position: 0, value: 9 },
      { code: 'late-start', route: 2, position: 1, customer: 4, start: 36, due: 30, late: 6 },
      { code: 'late-start', route: 3, position: 0, customer: 1, start: 50, due: 40, late: 10 },
      { code: 'customer-repeated', customer: 1, times: 2, routes: [0, 3] },
      { code: 'customer-missing', customer: 5 },
      { code: 'fleet-exceeded', routes: 3, limit: 1, excess: 2 },
    ]);
  });

  it('does not count empty routes as vehicles', () => {
    const result = check(instanceOf(ROWS, 60, 2), tenthsRules, [[], [1, 2, 3], [], [4], []]);
    expect(result).toMatchObject({ feasible: true, routes: 2, emptyRoutes: 3 });
    // Reports carry the index of the route as given.
    expect(result.routeReports.map((report) => report.route)).toEqual([1, 3]);
  });
});

// ---------------------------------------------------------------------------------------------------------
// A second implementation, written from the publisher's definition and sharing nothing with the first: distances
// and times in arbitrary precision, set logic instead of counters.

function bigSqrt(n: bigint): bigint {
  let r = BigInt(Math.floor(Math.sqrt(Number(n))));
  while (r * r > n) r -= 1n;
  while ((r + 1n) * (r + 1n) <= n) r += 1n;
  return r;
}

interface Reference {
  distance: bigint;
  routes: number;
  broken: string[];
}

function reference(instance: Instance, rules: Rules, routes: number[][]): Reference {
  const unit = rules.id === 'xtw' ? 1n : 10n;
  const c = (i: number, j: number): bigint => {
    const dx = BigInt(instance.x[i] - instance.x[j]);
    const dy = BigInt(instance.y[i] - instance.y[j]);
    const s = dx * dx + dy * dy;
    return rules.id === 'xtw' ? (bigSqrt(4n * s) + 1n) / 2n : bigSqrt(100n * s);
  };
  const used = routes.filter((route) => route.length > 0);
  const broken: string[] = [];
  let distance = 0n;
  for (const route of used) {
    const k = routes.indexOf(route);
    const customers = route.filter((i) => Number.isInteger(i) && i >= 1 && i <= instance.n);
    for (let extra = customers.length; extra < route.length; extra++) broken.push(`range ${k}`);
    const load = customers.reduce((sum, i) => sum + instance.demand[i], 0);
    if (load > instance.capacity) broken.push(`capacity ${k} ${load - instance.capacity}`);
    let start = BigInt(instance.ready[0]) * unit;
    let previous = 0;
    for (const i of customers) {
      const arrival = start + BigInt(instance.service[previous]) * unit + c(previous, i);
      const opens = BigInt(instance.ready[i]) * unit;
      start = arrival > opens ? arrival : opens;
      const over = start - BigInt(instance.due[i]) * unit;
      if (over > 0n) broken.push(`late ${k} ${i} ${over}`);
      distance += c(previous, i);
      previous = i;
    }
    const over = start + BigInt(instance.service[previous]) * unit + c(previous, 0) - BigInt(instance.due[0]) * unit;
    if (over > 0n) broken.push(`return ${k} ${over}`);
    distance += c(previous, 0);
  }
  const visits = used.flat();
  for (let i = 1; i <= instance.n; i++) {
    const times = visits.filter((j) => j === i).length;
    if (times === 0) broken.push(`missing ${i}`);
    if (times > 1) broken.push(`repeated ${i} ${times}`);
  }
  if (rules.id === 'tenths' && instance.vehicles !== null && used.length > instance.vehicles) {
    broken.push(`fleet ${used.length - instance.vehicles}`);
  }
  return { distance, routes: used.length, broken: broken.sort() };
}

function key(violation: Violation): string {
  switch (violation.code) {
    case 'customer-missing':
      return `missing ${violation.customer}`;
    case 'customer-repeated':
      return `repeated ${violation.customer} ${violation.times}`;
    case 'customer-out-of-range':
      return `range ${violation.route}`;
    case 'capacity-exceeded':
      return `capacity ${violation.route} ${violation.excess}`;
    case 'late-start':
      return `late ${violation.route} ${violation.customer} ${violation.late}`;
    case 'late-return':
      return `return ${violation.route} ${violation.late}`;
    case 'fleet-exceeded':
      return `fleet ${violation.excess}`;
  }
}

/** Routes that serve everybody once, in random groups, sorted by due time half of the time so that some are on time. */
function randomRoutes(instance: Instance, rng: Rng): number[][] {
  const customers = rng.shuffle(Array.from({ length: instance.n }, (_, i) => i + 1));
  const routes: number[][] = [];
  while (customers.length > 0) {
    const route = customers.splice(0, rng.int(1, 5));
    routes.push(rng.chance(0.5) ? route.sort((a, b) => instance.due[a] - instance.due[b]) : route);
  }
  for (let damage = rng.int(0, 3); damage > 0; damage--) {
    const route = rng.pick(routes);
    const at = rng.int(0, route.length);
    switch (rng.int(0, 3)) {
      case 0:
        route.splice(at, 1);
        break;
      case 1:
        route.splice(at, 0, rng.int(1, instance.n));
        break;
      case 2:
        route.splice(at, 0, rng.pick([0, instance.n + 1, -3]));
        break;
      default:
        routes.splice(rng.int(0, routes.length), 0, []);
    }
  }
  return routes;
}

describe('against a second implementation', () => {
  it('agrees on random answers, good and broken, under both rules, with and without a matrix', () => {
    const rng = createRng('check-reference');
    let feasible = 0;
    const seen = new Set<string>();
    for (let k = 0; k < 400; k++) {
      const n = rng.int(1, 25);
      const sample = randomSample(`reference-${k}`, n, { vehicles: rng.int(1, n + 2) });
      const instance = parseInstance(writeClassic({ ...sample, capacity: rng.int(40, 200) }));
      for (const rules of allRules) {
        const matrix = rules.matrix(instance);
        for (let t = 0; t < 4; t++) {
          const routes = randomRoutes(instance, rng);
          const result = check(instance, rules, routes, { matrix });
          expect(check(instance, rules, routes)).toEqual(result);
          const expected = reference(instance, rules, routes);
          expect(BigInt(result.distance)).toBe(expected.distance);
          expect(result.routes).toBe(expected.routes);
          expect(result.violations.map(key).sort()).toEqual(expected.broken);
          expect(result.feasible).toBe(expected.broken.length === 0);
          expect(result.distance).toBe(result.routeReports.reduce((sum, report) => sum + report.distance, 0));
          if (result.feasible) feasible += 1;
          for (const code of codes(result)) seen.add(code);
        }
      }
    }
    // The comparison means something: both outcomes and every kind of violation occurred.
    expect(feasible).toBeGreaterThan(50);
    expect([...seen].sort()).toEqual([
      'capacity-exceeded',
      'customer-missing',
      'customer-out-of-range',
      'customer-repeated',
      'fleet-exceeded',
      'late-return',
      'late-start',
    ]);
  });

  it('takes time in proportion to the stops', () => {
    const instance = parseInstance(writeXtw(randomSample('linear', 60_000)));
    const everybody = Array.from({ length: instance.n }, (_, i) => i + 1);
    // One endless route in which everybody is late, everybody twice, and everybody alone.
    for (const routes of [[everybody], [everybody, everybody], everybody.map((customer) => [customer])]) {
      const started = performance.now();
      const result = check(instance, xtwRules, routes);
      expect(performance.now() - started).toBeLessThan(2000);
      expect(result.served).toBe(instance.n);
    }
  });
});

describe('comparing results', () => {
  const best = { routes: 17, distance: 43315 };

  it('ranks by the rules', () => {
    expect(compareOutcomes(xtwRules, { routes: 16, distance: 46880 }, best)).toEqual({
      verdict: 'better',
      routes: -1,
      distance: 3565,
      gap: null,
    });
    expect(compareOutcomes(xtwRules, { routes: 18, distance: 40000 }, best)).toMatchObject({
      verdict: 'worse',
      routes: 1,
      gap: null,
    });
    expect(compareOutcomes(xtwRules, { routes: 17, distance: 43315 }, best)).toMatchObject({
      verdict: 'equal',
      gap: 0,
    });
    const worse = compareOutcomes(xtwRules, { routes: 17, distance: 47646 }, best);
    expect(worse.verdict).toBe('worse');
    expect(worse.gap).toBeCloseTo(0.099988, 5);
    // Distance alone: the routes do not matter, and the gap always means something.
    expect(compareOutcomes(tenthsRules, { routes: 12, distance: 8272 }, { routes: 10, distance: 8273 })).toEqual({
      verdict: 'better',
      routes: 2,
      distance: -1,
      gap: -1 / 8273,
    });
  });

  it('gives an answer that is not feasible no rank', () => {
    const broken = { routes: 1, distance: 1, feasible: false };
    expect(compareOutcomes(xtwRules, broken, best)).toMatchObject({ verdict: 'infeasible', routes: -16 });
    expect(compareOutcomes(tenthsRules, broken, best).verdict).toBe('infeasible');
    expect(compareOutcomes(tenthsRules, { ...broken, feasible: true }, best).verdict).toBe('better');
  });

  it('has no gap to a distance of 0', () => {
    expect(compareOutcomes(xtwRules, { routes: 1, distance: 4 }, { routes: 1, distance: 0 }).gap).toBeNull();
  });
});

describe('the cost a file states', () => {
  it('agrees, differs or is absent', () => {
    expect(costAgreement(tenthsRules, '827.3', 8273)).toEqual({ status: 'agrees', stated: 8273 });
    expect(costAgreement(tenthsRules, '827.30', 8273)).toEqual({ status: 'agrees', stated: 8273 });
    expect(costAgreement(tenthsRules, '828.9', 8273)).toEqual({ status: 'differs', stated: 8289 });
    // An unrounded cost, as a solver in floating point prints it, is not the published cost.
    expect(costAgreement(tenthsRules, '828.936', 8273)).toEqual({ status: 'differs', stated: null });
    expect(costAgreement(xtwRules, '14427', 14427)).toEqual({ status: 'agrees', stated: 14427 });
    expect(costAgreement(xtwRules, '14427.0', 14427)).toEqual({ status: 'agrees', stated: 14427 });
    expect(costAgreement(xtwRules, null, 14427)).toEqual({ status: 'absent', stated: null });
  });
});
