#!/usr/bin/env node
// Runs the Lab's engine runs (src/lab/drive/) on published instances in a real browser, and prints how far each answer
// is from the best known. The numbers of docs/lab-engine.md come from here.
//
// Usage (from the repository root), with a dev server running and .cache/instances/ filled (scripts/corpus.mjs):
//   node scripts/measure-lab-engine.mjs <address of the server> --inst XTW-n101,R101 --ms 1000,10000
//   --seeds 1,2       one run per seed (default 1)
//   --browser webkit  chromium (default), webkit or firefox
//   --one-solve       next to every run, the same time in one solve as toEngineProblem gives it to the engine
//   --best            starts from the best-known solution
//   --out <file>      appends every run as a line of JSON, and skips the runs that are there already
//
// The machine should have little else to do: the steps of a run say how much of it the browser got.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import process from 'node:process';
import { parseArgs } from 'node:util';
import * as playwright from '@playwright/test';
import { findInstance } from '../src/lab/data/catalog.ts';
import { corpusPath } from './corpus.mjs';

const {
  values,
  positionals: [address],
} = parseArgs({
  allowPositionals: true,
  options: {
    inst: { type: 'string', default: 'XTW-n101' },
    ms: { type: 'string', default: '1000' },
    seeds: { type: 'string', default: '1' },
    browser: { type: 'string', default: 'chromium' },
    'one-solve': { type: 'boolean' },
    best: { type: 'boolean' },
    out: { type: 'string', default: '' },
  },
});
const { browser: kind, out } = values;
if (!address?.startsWith('http'))
  throw new Error('the address of a dev server comes first, such as http://127.0.0.1:4321');

const keyOf = (run) => [run.browser, run.way, run.name, run.ms, run.seed].join(' ');
const have = new Set(
  out !== '' && existsSync(out)
    ? readFileSync(out, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => keyOf(JSON.parse(line)))
    : []
);

const browser = await playwright[kind].launch();
const page = await browser.newPage();
const problems = [];
page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
page.on('pageerror', (error) => problems.push(String(error)));
// Without this, a file that somebody saves would load the page again in the middle of a run.
await page.route('**/@vite/client*', (route) =>
  route.fulfill({
    contentType: 'text/javascript',
    body: `const hot = new Proxy({ data: {} }, { get: (own, name) => own[name] ?? (() => {}) });
      export const createHotContext = () => hot, updateStyle = () => {}, removeStyle = () => {}, injectQuery = (url) => url;`,
  })
);
await page.goto(new URL('/engine-check/', address).href);

/** In the page: one run, and the answer at a few moments of it. */
async function run({ text, start, name, ms, seed, way }) {
  const lab = await import('/src/lab/index.ts');
  const { driveEngine } = await import('/src/lab/drive/index.ts');
  const { getEngine } = await import('/src/lib/engine/index.ts');
  const instance = lab.parseInstance(text, { fileName: name });
  const { rules } = lab.chooseRules(instance);
  const problem = lab.buildProblem(instance, rules);
  const known = lab.bestKnownFor(instance, rules);
  const answers = [];
  let steps;
  if (way === 'drive') {
    const request = { problem, timeLimitMs: ms, seed, ...(start ? { start: lab.parseSolution(start).routes } : {}) };
    const outcome = await driveEngine(request, {
      onAnswer: ({ elapsedMs, routes, distance }) => answers.push([elapsedMs, routes.length, distance]),
    }).result;
    if (outcome.status !== 'finished') throw outcome.error ?? new Error(outcome.status);
    ({ steps } = outcome);
  } else {
    await getEngine().preload('routing');
    const began = performance.now();
    const input = lab.toEngineProblem(problem);
    const { result } = getEngine().solve('routing', input.problem, { timeLimitMs: ms, seed }, ({ solution }) => {
      const routes = solution.routes.filter((route) => route.length > 0);
      const { feasible, distance } = lab.check(instance, rules, routes);
      if (feasible) answers.push([performance.now() - began, routes.length, distance]);
    });
    ({ steps } = await result);
  }
  const at = (moment) =>
    answers
      .filter(([when]) => when <= moment)
      .at(-1)
      ?.slice(1) ?? null;
  const moments = [1000, 10_000, 60_000].filter((moment) => moment < ms).map((moment) => [moment, at(moment)]);
  return {
    name,
    way,
    ms,
    seed,
    unit: rules.unit,
    objective: rules.objective,
    known: [known.routes, known.distance],
    steps,
    moments,
    end: at(Infinity),
  };
}

const signed = (number, digits = 0) => `${number >= 0 ? '+' : ''}${number.toFixed(digits)}`;

/** An answer next to the best known. How many routes it has is of no account where distance alone counts. */
function say({ known: [routes, distance], unit, objective, end }) {
  if (end === null) return 'no complete answer';
  const way = `${end[1] / unit} (${signed(100 * (end[1] / distance - 1), 1)} %)`;
  if (objective === 'distance') return `${way}, best known ${distance / unit}`;
  return `${end[0]} routes (${signed(end[0] - routes)}), ${way}, best known ${routes}, ${distance / unit}`;
}

for (const name of values.inst.split(',')) {
  const entry = findInstance(name);
  if (entry === null) throw new Error(`no published instance is called ${name}`);
  const text = readFileSync(corpusPath(entry, 'instance'), 'utf8');
  const start = values.best ? readFileSync(corpusPath(entry, 'solution'), 'utf8') : null;
  for (const seed of values.seeds.split(',').map(Number)) {
    for (const ms of values.ms.split(',').map(Number)) {
      for (const way of values['one-solve'] ? ['drive', 'one-solve'] : ['drive']) {
        if (have.has(keyOf({ browser: kind, way, name, ms, seed }))) continue;
        const result = await page.evaluate(run, { text, start, name, ms, seed, way });
        const load = Math.round(loadavg()[0]);
        const label = `${name} ${ms / 1000} s seed ${seed}${way === 'drive' ? '' : ' one solve'}`;
        console.log(`${label}: ${say(result)}; ${result.steps} steps, load ${load}`);
        if (out !== '') appendFileSync(out, `${JSON.stringify({ browser: kind, load, ...result })}\n`);
      }
    }
  }
}
await browser.close();
if (problems.length > 0) {
  console.error(`errors in the page:\n${problems.join('\n')}`);
  process.exitCode = 1;
}
