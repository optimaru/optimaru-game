import { describe, expect, it } from 'vitest';
import { baseline } from '../baseline.ts';
import { check } from '../check.ts';
import { findInstance } from '../data/catalog.ts';
import { parseInstance } from '../instance.ts';
import type { Problem } from '../problem.ts';
import { buildProblem } from '../problem.ts';
import { allRules, rulesForSet, xtwRules } from '../rules.ts';
import { hasFiles, missing, readCorpus } from '../testing/corpus.ts';
import { randomSample, writeClassic, writeXtw } from '../testing/samples.ts';
import { insertion } from './insertion.ts';

function planOf(problem: Problem, pull: number): number[][] {
  const job = insertion(problem, pull);
  for (;;) {
    const { done, value } = job.next();
    if (done) return value;
  }
}

/** The same heuristic, written the slow way: every place is tried by driving the whole route with the customer in it. */
function slowly({ n, matrix, demand, ready, due, service, capacity }: Problem, pull: number): number[][] {
  const between = (i: number, j: number): number => matrix[i * (n + 1) + j];
  /** Null when somebody is late. Otherwise when service begins at each stop. */
  const drive = (route: number[]): number[] | null => {
    const begins: number[] = [];
    let [at, time] = [0, ready[0]];
    for (const customer of route) {
      time = Math.max(time + between(at, customer), ready[customer]);
      if (time > due[customer]) return null;
      begins.push(time);
      time += service[customer];
      at = customer;
    }
    return time + between(at, 0) > due[0] ? null : begins;
  };
  const length = (route: number[]): number =>
    [...route, 0].reduce((sum, customer, k) => sum + between(k === 0 ? 0 : route[k - 1], customer), 0);

  const left = new Set(Array.from({ length: n }, (_, i) => i + 1));
  const routes: number[][] = [];
  while (left.size > 0) {
    // Farthest first: the order in which the heuristic looks at them, which decides between equals.
    const waiting = [...left].sort((a, b) => between(0, b) - between(0, a) || a - b);
    let route = [waiting[0]];
    left.delete(waiting[0]);
    for (;;) {
      let best: { route: number[]; customer: number; gain: number } | null = null;
      for (const customer of waiting.filter((one) => left.has(one))) {
        if ([...route, customer].reduce((sum, one) => sum + demand[one], 0) > capacity) continue;
        let detour = Infinity;
        let longer: number[] = [];
        for (let place = 0; place <= route.length; place++) {
          const tried = [...route.slice(0, place), customer, ...route.slice(place)];
          if (drive(tried) === null) continue;
          const way = length(tried) - length(route);
          if (way < detour) [detour, longer] = [way, tried];
        }
        const gain = pull * between(0, customer) - detour;
        if (longer.length > 0 && (best === null || gain > best.gain)) best = { route: longer, customer, gain };
      }
      if (best === null) break;
      route = best.route;
      left.delete(best.customer);
    }
    routes.push(route);
  }
  return routes;
}

describe('the insertion heuristic', () => {
  it('takes along whom it pays most to take along, worked out by hand', () => {
    const at = (x: number, y: number, demand = 1): object => ({ x, y, demand, ready: 0, due: 500, service: 0 });
    const nodes = [at(0, 0, 0), at(10, 0), at(9, 0), at(0, 30), at(0, 20), at(20, 0)] as never;
    const problem = buildProblem(
      parseInstance(writeXtw({ name: 'LAB-cross', capacity: 2, vehicles: null, nodes })),
      xtwRules
    );
    // 3 is farthest and opens a route; 4 lies on the way. Then 5 does, and 1 (10 from the depot) saves more than 2 (9).
    expect(planOf(problem, 1)).toEqual([[4, 3], [1, 5], [2]]);
  });

  it('is what trying every place by driving the whole route would give', () => {
    for (let k = 0; k < 24; k++) {
      const instance = parseInstance(writeClassic(randomSample(`insertion/${k}`, 1 + 2 * k, { vehicles: null })));
      for (const rules of allRules) {
        const problem = buildProblem(instance, rules);
        for (const pull of [1, 2]) expect(planOf(problem, pull)).toEqual(slowly(problem, pull));
      }
    }
  });

  const files = ['XTW-n101', 'XTW-n181', 'XTW-n401', 'R101', 'C201', 'RC208'].map((name) => findInstance(name)!);
  const present = hasFiles(files, 'instance');

  it.skipIf(missing(present, 'the insertion heuristic on published instances'))(
    'keeps every rule on published instances, and is most often better than the baseline',
    () => {
      let better = 0;
      for (const entry of files) {
        const instance = parseInstance(readCorpus(entry, 'instance'));
        const rules = rulesForSet(entry.set);
        const problem = buildProblem(instance, rules);
        const inserted = check(instance, rules, planOf(problem, rules.objective === 'distance' ? 1 : 2));
        expect(inserted).toMatchObject({ feasible: true, served: instance.n, emptyRoutes: 0 });
        if (rules.compare(inserted, check(instance, rules, baseline(problem))) < 0) better += 1;
      }
      expect(better).toBeGreaterThanOrEqual(files.length - 1);
    }
  );
});
