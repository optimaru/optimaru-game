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
/** How often the interpreter has looked whether it was interrupted. */
let looked = 0;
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
  const { get } = Reflect;
  Reflect.get = ((...values: Parameters<typeof get>): unknown => {
    if (values[1] === 'signal') looked += 1;
    return get(...values);
  }) as typeof get;
  const { info } = JSON.parse(await readFile(at('pyodide-lock.json'), 'utf8')) as { info: unknown };
  const files = {
    module: await WebAssembly.compile(await readFile(at('pyodide.asm.wasm'))),
    stdlib: await readFile(at('python_stdlib.zip')),
    loaderUrl: pathToFileURL(at('pyodide.mjs')).href,
    asmUrl: pathToFileURL(at('pyodide.asm.mjs')).href,
    lock: { info, packages: {} },
    bridge,
  };
  try {
    python = await startPython(files, {
      log: (level: string, text: string) => said.push([level, text]) < 1000,
      sendReport: (cells: Iterable<number>) => said.push(['report', ...cells]),
      begin: () => {},
      startClock: () => {},
      end: ({ type, data }: { type: string; data: Iterable<number> }) => said.push([type, ...data]),
      fail: (_: unknown, { message, line, hint }: Record<string, unknown>) =>
        said.push(['failed', message, line, hint]),
      hush: () => {},
      limits: () => LIMITS,
    });
  } finally {
    Reflect.get = get;
  }
}, 10 * MINUTES);

afterAll(() => void vi.unstubAllGlobals());

beforeEach(() => {
  said.length = 0;
  looked = 0;
});

async function run(source: string): Promise<Said[]> {
  const problem = { name: 'T', rules: 'xtw', unit: 1, objective: 'distance', n: 2, capacity: 9, vehicles: null };
  const matrix = Int32Array.of(0, 1, 2, 1, 0, 3, 2, 3, 0);
  await python.run({
    source,
    problem: { ...problem, demand: [0, 1, 2], matrix },
    start: Int32Array.of(1, 2, 1, 1),
    seed: 7,
    timeLimitMs: MINUTES,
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

  // A browser may end a killed worker only when its code calls JavaScript: see `lookedAt` in python.js.
  it.each([
    ['in a loop', ['for i in range(100_000):', '    pass']],
    ['in a loop that catches everything', ['for i in range(10_000):', '    try: 1 / 0', '    except: pass']],
    ['in a regular expression', ['import re', 're.match("(a+)+$", "a" * 18 + "b")']],
  ])('calls JavaScript again and again %s', async (_, lines) => {
    await run(['def solve(problem, lab):', ...lines, 'return []'].join('\n    '));
    expect(said).toEqual([['done']]);
    expect(looked).toBeGreaterThan(20);
  });
});
