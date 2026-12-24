// Python as a visitor gets it, without the browser: sandbox/python.js and sandbox/bridge.py in the interpreter that the
// site serves. Starting it takes about five seconds of a processor core, so it is started once, for all the tests.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS } from './limits.ts';
import bridge from './sandbox/bridge.py?raw';
import { startPython } from './sandbox/python.js';

/** What the program's worker is told, in order. */
type Said = [string, ...unknown[]];

const said: Said[] = [];
const MINUTES = 60_000;
let python: Awaited<ReturnType<typeof startPython>>;

beforeAll(async () => {
  const at = (name: string): string => path.join(import.meta.dirname, '../../../node_modules/pyodide', name);
  // Pyodide tells by these that it is in the worker of a browser. That is how python.js starts it.
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('location', new URL('https://python.invalid/'));
  vi.stubGlobal(
    'WorkerGlobalScope',
    class {
      static [Symbol.hasInstance](): boolean {
        return true;
      }
    }
  );
  vi.stubGlobal('process', Object.assign(Object.create(process) as object, { browser: true }));
  const { info } = JSON.parse(await readFile(at('pyodide-lock.json'), 'utf8')) as { info: unknown };
  const files = {
    module: await WebAssembly.compile(await readFile(at('pyodide.asm.wasm'))),
    stdlib: await readFile(at('python_stdlib.zip')),
    loaderUrl: pathToFileURL(at('pyodide.mjs')).href,
    asmUrl: pathToFileURL(at('pyodide.asm.mjs')).href,
    lock: { info, packages: {} },
    bridge,
  };
  python = await startPython(files, {
    log: (level: string, text: string) => said.push([level, text]) < 1000,
    sendReport: (cells: Iterable<number>) => said.push(['report', ...cells]),
    begin: () => {},
    startClock: () => {},
    end: ({ type, data }: { type: string; data: Iterable<number> }) => said.push([type, ...data]),
    fail: (error: unknown, given: Record<string, unknown> = { message: String(error) }) =>
      said.push(['failed', given.message, given.line, given.hint]),
    hush: () => {},
    limits: () => LIMITS,
  });
}, 10 * MINUTES);

afterAll(() => void vi.unstubAllGlobals());

beforeEach(() => {
  said.length = 0;
});

async function run(source: string, timeLimitMs = MINUTES): Promise<Said[]> {
  const problem = { name: 'T', rules: 'xtw', unit: 1, objective: 'distance', n: 2, capacity: 9, vehicles: null };
  const matrix = Int32Array.of(0, 1, 2, 1, 0, 3, 2, 3, 0);
  await python.run({
    source,
    problem: { ...problem, demand: [0, 1, 2], matrix },
    start: Int32Array.of(1, 2, 1, 1),
    seed: 7,
    timeLimitMs,
    maxCells: 20,
  });
  return said;
}

describe('the Python that the site serves', () => {
  it('runs a program and hands over what it prints, reports and returns', async () => {
    const source = [
      'def solve(problem, lab):',
      '    print(problem.n, problem.d[1][2], lab.start)',
      '    lab.report([[1], [2]])',
      '    return [[2, 1]]',
    ];
    expect(await run(source.join('\n'))).toEqual([
      ['log', '2 3 [[2], [1]]'],
      ['report', 1, 1, 1, 2],
      ['done', 2, 2, 1],
    ]);
  });

  it('says where a program went wrong', async () => {
    const source = ['def solve(problem, lab):', '    routes = []', '    return routes[0]'];
    expect(await run(source.join('\n'))).toEqual([
      ['error', expect.stringMatching(/^Traceback .*\n {2}File "solver\.py", line 3, in solve\n/)],
      ['failed', 'IndexError: list index out of range', 3, undefined],
    ]);
  });

  // WebKit leaves a killed worker its WebAssembly: see `endsItself` in python.js. The interpreter is of no use
  // afterwards, so this is the last test, and one program stands for all.
  it('ends itself when its time is over, whatever the program catches, and leaves it to the page to say so', async () => {
    const source = [
      'def solve(problem, lab):',
      '    while True:',
      '        try:',
      '            while True: pass',
      '        except BaseException: pass',
    ];
    const began = performance.now();
    await run(source.join('\n'), 100);
    // The interpreter prints where it was. In the browser `hush` keeps that away from the page.
    expect(said.filter(([what]) => what !== 'log')).toEqual([]);
    expect(performance.now() - began).toBeGreaterThan(400);
  }, 60_000);
});
