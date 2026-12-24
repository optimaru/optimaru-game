import { describe, expect, it } from 'vitest';
import { isLabError } from './errors.ts';
import { parseInstance } from './instance.ts';
import type { Instance } from './instance.ts';
import { roundedDistance, truncatedTenths } from './isqrt.ts';
import { buildProblem } from './problem.ts';
import {
  MAX_MATRIX_NODES,
  allRules,
  chooseRules,
  defaultRules,
  rulesById,
  rulesForSet,
  tenthsRules,
  xtwRules,
} from './rules.ts';
import { randomSample, writeClassic, writeXtw } from './testing/samples.ts';

const xtw = (seed: string, n: number): Instance => parseInstance(writeXtw(randomSample(seed, n)));
const classic = (seed: string, n: number, vehicles = 9): Instance =>
  parseInstance(writeClassic(randomSample(seed, n, { vehicles })));

describe('the two conventions', () => {
  it('belong to the sets as published', () => {
    expect(rulesForSet('xtw')).toBe(xtwRules);
    expect(rulesForSet('solomon')).toBe(tenthsRules);
    expect(rulesForSet('homberger')).toBe(tenthsRules);
    expect(allRules.map((rules) => rulesById(rules.id))).toEqual(allRules);
    expect(xtwRules).toMatchObject({ id: 'xtw', unit: 1, decimals: 0, objective: 'routes-then-distance' });
    expect(tenthsRules).toMatchObject({ id: 'tenths', unit: 10, decimals: 1, objective: 'distance' });
  });

  it('count the fleet of a file only where the publisher does', () => {
    const instance = classic('fleet', 5, 4);
    expect(tenthsRules.fleetLimit(instance)).toBe(4);
    expect(xtwRules.fleetLimit(instance)).toBeNull();
    expect(tenthsRules.fleetLimit(xtw('fleet', 5))).toBeNull();
  });

  it('put the times of a file in their unit', () => {
    expect([xtwRules.time(12), tenthsRules.time(12)]).toEqual([12, 120]);
  });
});

describe('the matrix', () => {
  it('holds every distance, both ways', () => {
    for (const [rules, distance] of [
      [xtwRules, roundedDistance],
      [tenthsRules, truncatedTenths],
    ] as const) {
      const instance = xtw(`matrix-${rules.id}`, 40);
      const matrix = rules.matrix(instance);
      const nodes = instance.n + 1;
      expect(matrix).toBeInstanceOf(Int32Array);
      expect(matrix.length).toBe(nodes * nodes);
      for (let i = 0; i < nodes; i++) {
        expect(matrix[i * nodes + i]).toBe(0);
        for (let j = 0; j < nodes; j++) {
          const d = distance(instance.x[i] - instance.x[j], instance.y[i] - instance.y[j]);
          expect(matrix[i * nodes + j]).toBe(d);
          expect(matrix[j * nodes + i]).toBe(d);
        }
      }
    }
  });

  it('of 1,001 nodes takes well under 100 ms', () => {
    const instance = xtw('matrix-speed', 1000);
    for (const rules of allRules) {
      // The best of a few, so that another program on the machine does not fail the test.
      let best = Infinity;
      for (let k = 0; k < 8 && best > 50; k++) {
        const started = performance.now();
        rules.matrix(instance);
        best = Math.min(best, performance.now() - started);
      }
      expect(best).toBeLessThan(100);
    }
  });

  it('is refused above the size a page can hold', () => {
    const instance = xtw('matrix-size', 3);
    const huge = { ...instance, n: MAX_MATRIX_NODES };
    try {
      buildProblem(huge, xtwRules);
      expect.unreachable();
    } catch (error) {
      if (!isLabError(error)) throw error;
      expect(error.code).toBe('matrix-size');
      expect(error.data).toEqual({ nodes: MAX_MATRIX_NODES + 1, max: MAX_MATRIX_NODES });
    }
  });
});

describe('a problem', () => {
  it('holds the instance in the unit of the rules, as plain data', () => {
    const instance = classic('problem', 12, 5);
    const tenths = buildProblem(instance, tenthsRules);
    expect(tenths).toMatchObject({ rules: 'tenths', unit: 10, objective: 'distance', n: 12, vehicles: 5 });
    expect(tenths.ready).toEqual(instance.ready.map((t) => 10 * t));
    expect(tenths.due).toEqual(instance.due.map((t) => 10 * t));
    expect(tenths.service).toEqual(instance.service.map((t) => 10 * t));
    expect(tenths.demand).toEqual(instance.demand);
    expect(tenths.capacity).toBe(instance.capacity);
    expect(tenths.x).toEqual(instance.x);
    const whole = buildProblem(instance, xtwRules);
    expect(whole).toMatchObject({ rules: 'xtw', unit: 1, objective: 'routes-then-distance', vehicles: null });
    expect(whole.due).toEqual(instance.due);
    // It reaches a worker unchanged.
    expect(structuredClone(tenths)).toEqual(tenths);
  });
});

describe('which result is better', () => {
  const sign = (value: number): number => Math.sign(value);

  it('XTW: fewer routes, whatever the distance; then less distance', () => {
    expect(sign(xtwRules.compare({ routes: 16, distance: 46880 }, { routes: 17, distance: 43315 }))).toBe(-1);
    expect(sign(xtwRules.compare({ routes: 17, distance: 43315 }, { routes: 16, distance: 46880 }))).toBe(1);
    expect(sign(xtwRules.compare({ routes: 9, distance: 14426 }, { routes: 9, distance: 14427 }))).toBe(-1);
    expect(xtwRules.compare({ routes: 9, distance: 14427 }, { routes: 9, distance: 14427 })).toBe(0);
  });

  it('Solomon and Gehring & Homberger: less distance, whatever the routes', () => {
    expect(sign(tenthsRules.compare({ routes: 12, distance: 8272 }, { routes: 10, distance: 8273 }))).toBe(-1);
    expect(tenthsRules.compare({ routes: 12, distance: 8273 }, { routes: 10, distance: 8273 })).toBe(0);
    expect(sign(tenthsRules.compare({ routes: 10, distance: 8274 }, { routes: 10, distance: 8273 }))).toBe(1);
  });
});

describe('how results are written and read', () => {
  it('writes distances as solution files do', () => {
    expect(xtwRules.formatDistance(14427)).toBe('14427');
    expect(tenthsRules.formatDistance(8273)).toBe('827.3');
    expect(tenthsRules.formatDistance(10680)).toBe('1068.0');
    expect(tenthsRules.formatDistance(7)).toBe('0.7');
    expect(tenthsRules.formatDistance(0)).toBe('0.0');
    // Differences.
    expect(tenthsRules.formatDistance(-4)).toBe('-0.4');
    expect(tenthsRules.formatDistance(-12345)).toBe('-1234.5');
    expect(xtwRules.formatDistance(-30)).toBe('-30');
  });

  it('writes results as the published tables do', () => {
    expect(xtwRules.formatOutcome({ routes: 9, distance: 14427 })).toBe('9 / 14,427');
    expect(xtwRules.formatOutcome({ routes: 85, distance: 1208898 })).toBe('85 / 1,208,898');
    expect(tenthsRules.formatOutcome({ routes: 10, distance: 8273 })).toBe('827.3');
    expect(tenthsRules.formatOutcome({ routes: 100, distance: 424448 })).toBe('42,444.8');
    expect([xtwRules.toDisplay(14427), tenthsRules.toDisplay(8273)]).toEqual([14427, 827.3]);
  });

  it('reads the cost of a solution file exactly, or not at all', () => {
    expect(tenthsRules.parseDistance('827.3')).toBe(8273);
    expect(tenthsRules.parseDistance('1068')).toBe(10680);
    expect(tenthsRules.parseDistance('1068.')).toBe(10680);
    expect(tenthsRules.parseDistance('827.30')).toBe(8273);
    expect(tenthsRules.parseDistance('827.35')).toBeNull();
    expect(xtwRules.parseDistance('14427')).toBe(14427);
    expect(xtwRules.parseDistance(' 14427.0 ')).toBe(14427);
    expect(xtwRules.parseDistance('14427.5')).toBeNull();
    for (const text of ['', 'x', '-5', '1e3', '14,427', '.5', '99999999999999999999']) {
      expect(xtwRules.parseDistance(text)).toBeNull();
      expect(tenthsRules.parseDistance(text)).toBeNull();
    }
    // No distance loses its last digit on the way out and back.
    for (let units = 0; units < 30_000; units += 7) {
      for (const rules of allRules) expect(rules.parseDistance(rules.formatDistance(units))).toBe(units);
    }
  });
});

describe('the rules of a file nobody chose rules for', () => {
  it('follow the set, then the name, then whether the file states a fleet', () => {
    expect(chooseRules({ set: 'homberger', name: 'R1_2_1', vehicles: 50 })).toEqual({
      rules: tenthsRules,
      reason: 'published',
    });
    expect(chooseRules({ set: 'xtw', name: 'XTW-n101', vehicles: null })).toEqual({
      rules: xtwRules,
      reason: 'published',
    });
    // A Solomon file from a tool that drops the fleet is still scored as Solomon's are.
    expect(chooseRules({ set: null, name: 'r101', vehicles: null })).toEqual({ rules: tenthsRules, reason: 'name' });
    expect(chooseRules({ set: null, name: 'XTW-n101', vehicles: 9 })).toEqual({ rules: xtwRules, reason: 'name' });
    const stated = chooseRules(classic('unknown', 4));
    expect(stated).toEqual({ rules: tenthsRules, reason: 'fleet-stated' });
    expect(chooseRules(xtw('unknown', 4))).toEqual({ rules: xtwRules, reason: 'no-fleet' });
    expect(defaultRules(xtw('unknown', 4))).toBe(xtwRules);
  });
});
