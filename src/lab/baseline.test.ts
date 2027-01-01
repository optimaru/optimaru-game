import { describe, expect, it } from 'vitest';
import { baseline } from './baseline.ts';
import { check } from './check.ts';
import { parseInstance } from './instance.ts';
import type { Instance } from './instance.ts';
import { buildProblem } from './problem.ts';
import { allRules, tenthsRules, xtwRules } from './rules.ts';
import { randomSample, writeClassic, writeXtw } from './testing/samples.ts';

function instanceOf(seed: string, customers: number): Instance {
  return parseInstance(writeClassic(randomSample(seed, customers, { vehicles: customers })));
}

describe('the baseline', () => {
  it('serves everybody, on time and within the capacity, where a route per customer would', () => {
    for (let k = 0; k < 60; k++) {
      const instance = instanceOf(`baseline-${k}`, 1 + k * 3);
      for (const rules of allRules) {
        const problem = buildProblem(instance, rules);
        const result = check(instance, rules, baseline(problem), { matrix: problem.matrix });
        expect(result.violations).toEqual([]);
        expect(result.served).toBe(instance.n);
        expect(result.emptyRoutes).toBe(0);
      }
    }
  });

  it('is the nearest feasible neighbour worked out by hand', () => {
    // On a line: 1 is near but opens at 50, 2 is served at once, 3 does not fit the first vehicle.
    const text = writeXtw({
      name: 'LAB-line',
      capacity: 2,
      vehicles: null,
      nodes: [
        { x: 0, y: 0, demand: 0, ready: 0, due: 200, service: 0 },
        { x: 1, y: 0, demand: 1, ready: 50, due: 90, service: 1 },
        { x: 10, y: 0, demand: 1, ready: 0, due: 200, service: 1 },
        { x: 12, y: 0, demand: 1, ready: 0, due: 200, service: 1 },
      ],
    });
    const problem = buildProblem(parseInstance(text), xtwRules);
    // From the depot: 1 costs 1 + 50, 2 costs 10 + 10, 3 costs 12 + 12. From 2 at 11: 1 costs 9 + 39, 3 costs 2 + 2.
    expect(baseline(problem)).toEqual([[2, 3], [1]]);
  });

  it('gives the same answer every time', () => {
    for (let k = 0; k < 25; k++) {
      const instance = instanceOf(`source-${k}`, 5 + 4 * k);
      for (const rules of allRules) {
        const problem = buildProblem(instance, rules);
        expect(baseline(problem)).toEqual(baseline(problem));
      }
    }
  });

  it('ends with a complete answer also where somebody cannot be served, and the checker says why', () => {
    const sample = randomSample('unservable', 12, { vehicles: 12 });
    sample.nodes[4].demand = sample.capacity + 1;
    // In the corner far from the depot, where nobody can be before the window closes.
    sample.nodes[7] = { ...sample.nodes[7], x: sample.nodes[0].x < 50 ? 100 : 0, ready: 0, due: 1 };
    const instance = parseInstance(writeClassic(sample));
    const problem = buildProblem(instance, tenthsRules);
    const routes = baseline(problem);
    const result = check(instance, tenthsRules, routes);
    expect(result.served).toBe(12);
    expect(result.violations.map((violation) => violation.code)).toEqual(['capacity-exceeded', 'late-start']);
  });
});
