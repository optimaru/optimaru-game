// The program printed on the page: it must do what the text around it says, on every kind of instance.
import { describe, expect, it } from 'vitest';
import { buildProblem, check, defaultRules, parseInstance } from '@/lab';
import { randomSample, writeClassic, writeXtw } from '../testing/samples.ts';
import source from './first-fit.js?raw';
import { practiceFile } from './practice';

const printed = source.replace(/^export /m, '');

describe('the example on the page', () => {
  it('is short enough to be read', () => {
    expect(printed.trimEnd().split('\n').length).toBeLessThanOrEqual(32);
    expect(Math.max(...printed.split('\n').map((line) => line.length))).toBeLessThanOrEqual(80);
    expect(printed).toMatch(/^function solve\(problem, lab\)/);
  });

  it.each([
    ['practice', practiceFile({ size: 100, seed: 1 })],
    ['larger practice', practiceFile({ size: 400, seed: 3 })],
    ['an XTW file', writeXtw(randomSample('fit', 60))],
    ['a Solomon table', writeClassic(randomSample('fit', 60, { vehicles: 60 }))],
  ])('%s: a whole answer that keeps every rule', (_, text) => {
    const instance = parseInstance(text);
    const rules = defaultRules(instance);
    const problem = buildProblem(instance, rules);
    const nodes = problem.n + 1;
    const d = Array.from({ length: nodes }, (__, i) => problem.matrix.subarray(i * nodes, (i + 1) * nodes));
    const said: unknown[][] = [];
    const solve = new Function('console', `${printed}\nreturn solve;`)({
      log: (...words: unknown[]) => said.push(words),
    }) as (problem: object, lab: object) => number[][];
    const routes = solve({ ...problem, d }, { timeLeft: () => 990 });
    expect(check(instance, rules, routes).violations).toEqual([]);
    expect(said).toEqual([[routes.length, 'routes with', 990, 'ms to spare']]);
  });
});
