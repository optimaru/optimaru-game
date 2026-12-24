// docs/lab-code-runner.md against the code: its tables are complete and right, and the files it names exist. The
// programs it prints run in starters.test.ts.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { buildProblem, parseInstance, xtwRules } from '../index.ts';
import { randomSample, writeXtw } from '../testing/samples.ts';
import { runnerChecks } from './check/checks.ts';
import { HINTS } from './hints.ts';
import { LIMITS, maxCells } from './limits.ts';

const root = path.join(import.meta.dirname, '../../..');
const guide = readFileSync(path.join(root, 'docs/lab-code-runner.md'), 'utf8');
const rows = guide.split('\n').filter((line) => line.startsWith('| '));
/** The cells of the table row that begins with a name. */
const rowOf = (name: string): string[] => {
  const found = rows.filter((row) => row.startsWith(`| \`${name}\` |`)).map((row) => row.split(' | '));
  expect(found, name).toHaveLength(1);
  return found[0].map((cell) => cell.replace(/^\| | \|$/g, ''));
};
const count = (value: number): string => value.toLocaleString('en-US');

it('gives every limit its value', () => {
  for (const [name, value] of Object.entries(LIMITS)) expect(rowOf(name)[1]).toBe(count(value));
  expect(maxCells(100)).toBe(4 * 100 + 1000);
  expect(guide).toContain('4 n + 1,000');
});

it('explains every hint', () => {
  for (const code of Object.keys(HINTS)) expect(rowOf(code)[1]).toMatch(/\w/);
});

it('names every field of the problem', () => {
  const problem = buildProblem(parseInstance(writeXtw(randomSample('guide', 3))), xtwRules);
  const table = guide.slice(guide.indexOf('| `problem` |'), guide.indexOf('| `lab` |'));
  for (const name of Object.keys(problem)) expect(table).toMatch(new RegExp(`\`${name}(\\[i\\])?\``));
});

it('states the version and the sizes of the Python files', () => {
  const directory = path.join(root, 'node_modules/pyodide');
  const { version } = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
  let total = 0;
  for (const name of ['pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide.asm.mjs', 'pyodide.mjs']) {
    const size = readFileSync(path.join(directory, name)).length;
    expect(rowOf(name)[1]).toBe(count(size));
    total += size;
  }
  expect(rows.filter((row) => row.startsWith(`| all of ${version} | ${count(total)} |`))).toHaveLength(1);
});

it('counts the checks of /code-check/ and names their groups', () => {
  vi.stubGlobal('location', { origin: 'http://localhost' });
  const groups = runnerChecks();
  vi.unstubAllGlobals();
  const total = groups.reduce((sum, { checks }) => sum + checks.length, 0);
  expect(guide).toContain(`runs ${total} programs and probes`);
  const names = /runs one group \(([^)]*)\)/.exec(guide)?.[1] ?? '';
  const words = Array.from(names.matchAll(/`(\w+)`/g), ([, word]) => word);
  expect(groups.map(({ title }) => title.toLowerCase().split(' ')[0])).toEqual(words);
});

it('names files that exist', () => {
  const named = guide.matchAll(/`([\w./-]+\.(?:ts|js|mjs|py|astro))`/g);
  const files = [...new Set(Array.from(named, ([, name]) => name))];
  expect(files).toContain('sandbox/supervisor.js');
  const isThere = (name: string): boolean =>
    ['', 'src/lab/run', 'node_modules/pyodide'].some((from) => existsSync(path.join(root, from, name)));
  expect(files.filter((name) => !isThere(name))).toEqual([]);
});
