// The programs a visitor starts from: right on every instance, and the local search clearly better than the nearest
// neighbour. They run here on Node and on the python3 of this machine, with a clock that counts how often it is asked,
// so the results are the same everywhere; /code-check/ runs them in the real sandbox. The programs printed in
// docs/lab-code-runner.md run here too.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib/rng';
import { baseline, buildProblem, check, compareOutcomes, parseInstance, tenthsRules, xtwRules } from '../index.ts';
import type { Instance, Problem, Rules } from '../index.ts';
import type { Sample } from '../testing/samples.ts';
import { randomSample, writeClassic, writeXtw } from '../testing/samples.ts';
import { starters } from './starters.ts';
import type { CodeLanguage } from './types.ts';

interface Case {
  instance: Instance;
  rules: Rules;
  problem: Problem;
  start: number[][] | null;
  /** How often the program may ask for the time before it is up. */
  ticks: number;
}

interface Ran {
  routes: number[][];
  reports: number[][][];
}

function caseOf(sample: Sample, rules: Rules, more: Partial<Case> = {}): Case {
  const instance = parseInstance(rules === xtwRules ? writeXtw(sample) : writeClassic(sample));
  return { instance, rules, problem: buildProblem(instance, rules), start: null, ticks: 200, ...more };
}

function runJavaScript(source: string, { problem, start, ticks }: Case): Ran {
  const nodes = problem.n + 1;
  const row = (_: unknown, i: number): number[] => Array.from(problem.matrix.subarray(i * nodes, (i + 1) * nodes));
  const rng = createRng(0);
  const reports: number[][][] = [];
  let left = ticks;
  const lab = {
    start: structuredClone(start),
    report: (routes: number[][]) => reports.push(structuredClone(routes)),
    timeLeft: () => Math.max(0, left--),
    random: () => rng.next(),
  };
  const solve = new Function('console', `${source}\nreturn solve;`)({ log() {} }) as (
    ...input: unknown[]
  ) => number[][];
  return { routes: solve({ ...problem, d: Array.from({ length: nodes }, row) }, lab), reports };
}

const HARNESS = `
import contextlib, io, json, random, sys, types

def run(source, problem, start, ticks):
    problem = types.SimpleNamespace(**problem)
    nodes = problem.n + 1
    problem.d = [problem.matrix[i * nodes : (i + 1) * nodes] for i in range(nodes)]
    reports, clock = [], iter(range(ticks, 0, -1))
    lab = types.SimpleNamespace(
        start=start,
        report=lambda routes: reports.append([list(route) for route in routes]),
        time_left=lambda: next(clock, 0) / 1000,
        random=random.Random(0).random,
    )
    solver = {}
    with contextlib.redirect_stdout(io.StringIO()):
        exec(compile(source, "solver.py", "exec"), solver)
        return {"routes": solver["solve"](problem, lab), "reports": reports}

source, cases = json.load(sys.stdin)
json.dump([run(source, **case) for case in cases], sys.stdout)
`;

const python = spawnSync('python3', ['-I', '-c', 'import sys; sys.exit(sys.version_info < (3, 9))']).status === 0;

/** Runs a program on every case, in the language's own interpreter. */
function runAll(language: CodeLanguage, source: string, cases: Case[]): Ran[] {
  if (language === 'javascript') return cases.map((each) => runJavaScript(source, each));
  const plain = cases.map(({ problem, start, ticks }) => ({
    problem: { ...problem, matrix: Array.from(problem.matrix) },
    start,
    ticks,
  }));
  const input = JSON.stringify([source, plain]);
  const { status, stdout, stderr } = spawnSync('python3', ['-I', '-c', HARNESS], {
    input,
    encoding: 'utf8',
    maxBuffer: 1e9,
  });
  if (status !== 0) throw new Error(stderr);
  return JSON.parse(stdout) as Ran[];
}

const sourceOf = (language: CodeLanguage, id: string): string =>
  starters.find((starter) => starter.language === language && starter.id === id)?.source ?? '';

/** The program that docs/lab-code-runner.md prints for a language. */
function printed(language: CodeLanguage): string {
  const guide = readFileSync(path.join(import.meta.dirname, '../../../docs/lab-code-runner.md'), 'utf8');
  const blocks = Array.from(guide.matchAll(/^```(js|python)\n([\s\S]*?)^```$/gm), ([, kind, text]) => ({ kind, text }));
  const programs = blocks.filter(
    ({ kind, text }) => kind === (language === 'python' ? 'python' : 'js') && /^(function|def) solve\(/m.test(text)
  );
  expect(programs).toHaveLength(1);
  return programs[0].text;
}

const sizes = [1, 2, 3, 8, 25, 60];
const instances = sizes.flatMap((n) => [
  caseOf(randomSample(`starters-${n}`, n), xtwRules),
  caseOf(randomSample(`starters-fleet-${n}`, n, { vehicles: 25 }), tenthsRules),
]);

it('there are two of them in each language, the same two', () => {
  expect(starters.map(({ language, id }) => `${language} ${id}`)).toEqual([
    'javascript nearest',
    'javascript search',
    'python nearest',
    'python search',
  ]);
  for (const { title, description, source } of starters) {
    for (const text of [title.en, title.ko, description.en, description.ko]) expect(text).toMatch(/\S/);
    // What a visitor reads is a plain program, not a module of this repository.
    expect(source).toMatch(/^(function|def) solve\(problem/m);
    expect(source).not.toMatch(/^export /m);
    expect(source.trimEnd().split('\n').length).toBeLessThan(150);
  }
});

const languages: CodeLanguage[] = ['javascript', 'python'];

describe.each(languages)('in %s', (language) => {
  const missing = language === 'python' && !python;

  describe.skipIf(missing)(missing ? 'skipped: python3 3.9 or later is not on the PATH' : 'on this machine', () => {
    it('the nearest neighbour is the baseline of the Lab, route by route', () => {
      const ran = runAll(language, sourceOf(language, 'nearest'), instances);
      ran.forEach(({ routes }, k) => expect(routes).toEqual(baseline(instances[k].problem)));
    });

    it('the local search breaks no rule, and every report is better than the one before', () => {
      const ran = runAll(language, sourceOf(language, 'search'), instances);
      ran.forEach(({ routes, reports }, k) => {
        const { instance, rules } = instances[k];
        const outcomes = reports.map((report) => check(instance, rules, report));
        for (const outcome of outcomes) expect(outcome.violations).toEqual([]);
        for (let r = 1; r < outcomes.length; r++) {
          expect(compareOutcomes(rules, outcomes[r], outcomes[r - 1]).verdict).toBe('better');
        }
        expect(routes.filter((route) => route.length > 0)).toEqual(reports.at(-1)?.filter((route) => route.length > 0));
      });
    });

    it('the local search is far better than the nearest neighbour', () => {
      const cases = [
        caseOf(randomSample('starters-more', 100), xtwRules, { ticks: 1_000 }),
        caseOf(randomSample('starters-more', 100, { vehicles: 25 }), tenthsRules, { ticks: 1_000 }),
      ];
      const ran = runAll(language, sourceOf(language, 'search'), cases);
      ran.forEach(({ routes }, k) => {
        const { instance, rules, problem } = cases[k];
        const [found, first] = [check(instance, rules, routes), check(instance, rules, baseline(problem))];
        expect(found.feasible).toBe(true);
        expect(found.distance).toBeLessThan(0.85 * first.distance);
        expect(found.routes).toBeLessThanOrEqual(first.routes);
      });
    });

    it('the local search goes on from an answer it is given, and never makes it worse', () => {
      const from = instances.slice(-2);
      const source = sourceOf(language, 'search');
      const good = runAll('javascript', sourceOf('javascript', 'search'), from).map(({ routes }) => routes);
      // No time at all: what comes back is what went in.
      const kept = runAll(
        language,
        source,
        from.map((each, k) => ({ ...each, start: good[k], ticks: 0 }))
      );
      kept.forEach(({ routes }, k) => expect(routes).toEqual(good[k]));
      const better = runAll(
        language,
        source,
        from.map((each, k) => ({ ...each, start: good[k] }))
      );
      better.forEach(({ routes }, k) => {
        const { instance, rules } = from[k];
        const [after, before] = [check(instance, rules, routes), check(instance, rules, good[k])];
        expect(compareOutcomes(rules, after, before).verdict).toMatch(/better|equal/);
      });
    });

    it('the local search does not trust the answer it is given', () => {
      const [free, fleet] = instances.slice(-2);
      const alone = Array.from({ length: free.problem.n }, (_, i) => [i + 1]);
      const starts = [
        { ...free, start: [] },
        { ...free, start: [[1, 2, 3]] },
        { ...free, start: [...alone, [1]] },
        { ...free, start: [alone.flat()] },
        { ...free, start: [...alone, [], []] },
        { ...fleet, start: alone },
      ];
      runAll(language, sourceOf(language, 'search'), starts).forEach(({ routes }, k) => {
        expect(check(starts[k].instance, starts[k].rules, routes).violations).toEqual([]);
      });
    });

    it('the program printed in the guide breaks no rule, and every report is better than the one before', () => {
      const ran = runAll(language, printed(language), instances);
      ran.forEach(({ routes, reports }, k) => {
        const { instance, rules } = instances[k];
        const outcomes = reports.map((report) => check(instance, rules, report));
        for (const outcome of outcomes) expect(outcome.violations).toEqual([]);
        for (let r = 1; r < outcomes.length; r++) {
          expect(compareOutcomes(rules, outcomes[r], outcomes[r - 1]).verdict).toBe('better');
        }
        expect(routes).toEqual(reports.at(-1));
      });
    });

    it('a customer whom nobody can serve is left to the checker, the others are served', () => {
      const sample = randomSample('starters-far', 20);
      sample.nodes[7] = { ...sample.nodes[7], x: 5_000, y: 5_000 };
      const each = caseOf(sample, xtwRules);
      for (const id of ['nearest', 'search']) {
        const [{ routes }] = runAll(language, sourceOf(language, id), [each]);
        expect(routes.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
        const { feasible, violations } = check(each.instance, xtwRules, routes);
        expect(feasible).toBe(false);
        for (const violation of violations) expect('route' in violation && routes[violation.route]).toEqual([7]);
      }
    });
  });
});
