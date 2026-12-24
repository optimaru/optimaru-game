// The program's worker (sandbox/program.js) in a realm of its own (node:vm): what becomes of an answer, of output and
// above all of an error, whose line has to be the visitor's own. Node throws and words errors as Chromium does; the
// stacks of the other browsers are played back as they were recorded. The real thing runs in /code-check/.
import vm from 'node:vm';
import { afterEach, describe, expect, it } from 'vitest';
import { createRng } from '@/lib/rng';
import { LIMITS } from './limits.ts';
import script from './sandbox/program.js?raw';

/** What a worker has around the language, as far as the script asks for it, and a few things it has to take away. */
const PLATFORM = `(platform) => {
  class Event { constructor(fields) { Object.assign(this, fields); } preventDefault() { this.prevented = true; } }
  class EventTarget { addEventListener(type, listener) { platform.listeners.set(type, listener); } }
  class WorkerGlobalScope extends EventTarget {
    importScripts(url) { platform.load(url); }
    fetch() { platform.escaped(); }
  }
  class DedicatedWorkerGlobalScope extends WorkerGlobalScope { postMessage(message) { platform.post(message); } }
  Object.setPrototypeOf(globalThis, DedicatedWorkerGlobalScope.prototype);
  // The engine's own format: Vitest puts another in its place, which moves the columns of first lines.
  Error.prepareStackTrace = (error, calls) => [error, ...calls].join('\\n    at ');
  Object.assign(globalThis, {
    self: globalThis,
    Event,
    EventTarget,
    XMLHttpRequest: class { constructor() { platform.escaped(); } },
    Blob: class { constructor(parts) { this.text = parts.join(''); } },
    URL: { createObjectURL: (blob) => platform.keep(blob.text) },
    performance: { now: () => platform.now() },
    reportError: (error) => platform.dispatch('error', new Event(platform.eventOf(error))),
    setTimeout: (call, ms) => platform.later(() => {
      try { call(); } catch (error) { platform.dispatch('error', new Event({ ...platform.eventOf(error), error })); }
    }, ms),
  });
}`;

interface Failure {
  message: string;
  line?: number;
  column?: number;
  hint?: string;
}

interface Posted {
  type: string;
  data?: Int32Array;
  level?: string;
  text?: string;
  error?: Failure;
}

const timers = new Set<ReturnType<typeof setTimeout>>();
afterEach(() => timers.forEach((timer) => clearTimeout(timer)));

const problem = { n: 2, matrix: Int32Array.of(0, 1, 2, 1, 0, 3, 2, 3, 0) };

/** Runs a program to its end and returns everything it posted. */
function execute(source: string, more: Record<string, unknown> = {}): Promise<Posted[]> {
  return new Promise((resolve, reject) => {
    const posted: Posted[] = [];
    const texts = new Map<string, string>();
    const listeners = new Map<string, (event: unknown) => void>();
    const platform = {
      listeners,
      now: () => performance.now(),
      escaped: () => reject(new Error('the program reached the platform')),
      later: (call: () => void, ms: number) => timers.add(setTimeout(call, ms)),
      dispatch: (type: string, event: unknown) => listeners.get(type)?.(event),
      keep(text: string): string {
        texts.set(`blob:null/${texts.size}`, text);
        return `blob:null/${texts.size - 1}`;
      },
      load: (url: string) => vm.runInContext(texts.get(url) as string, context, { filename: url }),
      /** An ErrorEvent's fields for a text that does not parse, from the first lines of Node's stack: "url:line". */
      eventOf(error: Error): Record<string, unknown> {
        const [place, , pointer] = String(error.stack).split('\n');
        const [, filename, line] = /^(.*):(\d+)$/.exec(place) ?? [];
        return { error, message: error.message, filename, lineno: Number(line), colno: pointer?.indexOf('^') + 1 };
      },
      post(message: Posted): void {
        posted.push(message);
        // The supervisor's answer comes with the next turn of the event loop.
        if (message.type === 'ready') setImmediate(run);
        if (message.type === 'done' || message.type === 'failed') resolve(posted);
      },
    };
    const context = vm.createContext({});
    const say = (data: unknown): void => (context as { onmessage?(event: unknown): void }).onmessage?.({ data });
    const run = (): void =>
      say({ type: 'run', source, problem, start: null, seed: 0, timeLimitMs: 1_000, maxCells: 20, ...more });
    (vm.runInContext(PLATFORM, context) as (platform: object) => void)(platform);
    vm.runInContext(script, context, { filename: 'program.js' });
    say({ type: 'boot', language: 'javascript', limits: LIMITS, python: null });
  });
}

/** The routes a program ended with. */
async function answer(source: string, more?: Record<string, unknown>): Promise<number[]> {
  const posted = await execute(source, more);
  const { type, data, error } = posted.at(-1) as Posted;
  if (type !== 'done' || !data) throw new Error(`it failed: ${error?.message}`);
  return Array.from(data);
}

/** The error a program ended with, and the output. */
async function failure(source: string): Promise<Failure & { log: string }> {
  const posted = await execute(source);
  const { type, error } = posted.at(-1) as Posted;
  if (type !== 'failed' || !error) throw new Error('it did not fail');
  const log = posted.filter((message) => message.type === 'log').map(({ level, text }) => `${level}: ${text}`);
  return { ...error, log: log.join('\n') };
}

describe('a program', () => {
  it('gets the problem and hands over routes', async () => {
    const posted = await execute(
      'function solve({ n, d, matrix }, lab) { lab.report([[n]]); return [[d[0][1], matrix[2]], [], new Set([d[1][2]])]; }'
    );
    expect(posted.map(({ type }) => type)).toEqual(['ready', 'running', 'report', 'done']);
    expect(Array.from(posted[2].data ?? [])).toEqual([1, 2]);
    expect(Array.from(posted[3].data ?? [])).toEqual([2, 1, 2, 0, 1, 3]);
  });

  it.each([
    ['a constant', 'const solve = () => [[1]];'],
    ['a variable', 'let solve; solve = () => [[1]];'],
    ['a promise', 'async function solve() { await null; return [[1]]; }'],
    ['a generator', 'function* solve() { yield [1]; }'],
    ['a text that begins with #!', '#!/usr/bin/env node\nfunction solve() { return [[1]]; }'],
    ['Windows line ends', 'function solve() {\r\n  return [[1]];\r\n}\r\n'],
    ['a function of the global object', 'globalThis.solve = () => [[1]];'],
  ])('can write solve as %s', async (_, source) => expect(await answer(source)).toEqual([1, 1]));

  it('stays strict when it says so, and only then', async () => {
    const source = 'function solve() { return [[this === undefined ? 1 : 2]]; }';
    expect(await answer(source)).toEqual([1, 2]);
    for (const strict of [`"use strict";${source}`, `// a\n/* b */ 'use strict'\n${source}`]) {
      expect(await answer(strict)).toEqual([1, 1]);
    }
  });

  it('gets the rows of a large matrix as views of it', async () => {
    const source = 'const solve = ({ n, d }) => [[Array.isArray(d[1]) ? 1 : 2, d[n][n - 1], d[1].length - n]];';
    for (const [n, kind] of [
      [2_000, 1],
      [2_001, 2],
    ]) {
      const matrix = new Int32Array((n + 1) ** 2);
      matrix[n * (n + 1) + n - 1] = 7;
      expect(await answer(source, { problem: { n, matrix } })).toEqual([3, kind, 7, 1]);
    }
  });

  it('gets the random numbers of the site for a seed', async () => {
    const rng = createRng(42);
    const wanted = Array.from({ length: 5 }, () => Math.floor(rng.next() * 1e6));
    const source = 'const solve = (p, lab) => [Array.from({ length: 5 }, () => Math.floor(lab.random() * 1e6))];';
    expect(await answer(source, { seed: 42 })).toEqual([5, ...wanted]);
  });

  it('gets the answer to start from as lists of its own', async () => {
    const start = Int32Array.of(2, 1, 2, 0);
    expect(await answer('const solve = (p, lab) => { lab.start[1].push(9); return lab.start; };', { start })).toEqual([
      2, 1, 2, 1, 9,
    ]);
  });

  it('finds no way out of its worker', async () => {
    const names = 'fetch XMLHttpRequest postMessage importScripts reportError onmessage';
    const source = `const solve = () => [${JSON.stringify(names.split(' '))}.map((name) => typeof self[name] === 'undefined' ? 1 : 0)];`;
    expect(await answer(source)).toEqual([6, 1, 1, 1, 1, 1, 1]);
  });

  it('may break the language it stands on: an answer still arrives, or an error', async () => {
    const vandals = [
      'Math.min = () => NaN;',
      'Array.prototype.push = () => { throw 1; };',
      'Array.prototype[Symbol.iterator] = null;',
      'JSON.stringify = null; String.prototype.split = null; RegExp.prototype.exec = null;',
      'Promise.prototype.then = null; globalThis.Promise = null;',
      'Object.prototype.type = "ready"; Object.prototype.data = 7;',
      'Object.defineProperty(Object.prototype, "error", { set() { throw 1; } });',
      'globalThis.Int32Array = null; globalThis.Object = null; globalThis.Error = null;',
      'delete Object.prototype.toString; delete Function.prototype.call;',
    ];
    for (const vandal of vandals) {
      const { type } = (await execute(`${vandal}\nfunction solve() { return [[1]]; }`)).at(-1) as Posted;
      expect(['done', 'failed']).toContain(type);
      const failed = (await execute(`function solve() { ${vandal} nothing(); }`)).at(-1) as Posted;
      expect(failed.type).toBe('failed');
      expect(typeof failed.error?.message).toBe('string');
    }
  });
});

describe('an error', () => {
  it('is placed in the program’s own text', async () => {
    expect(await failure('function solve() {\n  const x = null;\n  return x.y;\n}')).toMatchObject({
      message: "TypeError: Cannot read properties of null (reading 'y')",
      line: 3,
      column: 12,
    });
  });

  it('keeps its column on the first line, where the runner puts a call in front', async () => {
    const source = 'function solve() { nothing(); }';
    const wanted = {
      message: 'ReferenceError: nothing is not defined',
      line: 1,
      column: source.indexOf('nothing') + 1,
    };
    expect(await failure(source)).toMatchObject(wanted);
    const strict = `"use strict"; ${source}`;
    expect(await failure(strict)).toMatchObject({ ...wanted, column: strict.indexOf('nothing') + 1 });
    expect(await failure('  nothing();')).toMatchObject({ ...wanted, column: 3 });
  });

  it.each([
    ['function solve() {\n  return [];\n}\nlet x = ;\n', "SyntaxError: Unexpected token ';'", 4, 9],
    ['let x = ;', "SyntaxError: Unexpected token ';'", 1, 9],
    ['function solve() {\r\n  return [ };\r\n', "SyntaxError: Unexpected token '}'", 2, 12],
  ])('in the syntax is found although nothing has run: %j', async (source, message, line, column) => {
    expect(await failure(source)).toMatchObject({ message, line, column });
  });

  it('says in the log how the program got there', async () => {
    const source = 'function cost(route) {\n  return route.x.y;\n}\nfunction solve() {\n  return cost([1]);\n}\n';
    const { line, log } = await failure(source);
    expect(line).toBe(2);
    expect(log).toMatch(/^error: TypeError: .*\n {4}in cost, line 2\n {4}in solve, line 5$/);
  });

  it('is read from the stacks of every browser', async () => {
    // Recorded in /code-check/'s sandbox: an arrow function in cost throws, solve calls cost, another solve awaits it.
    const stacks: Record<string, { stack: string[]; column: number; way: string }> = {
      Chromium: {
        stack: [
          'TypeError: no',
          '    at URL:2:34',
          '    at Array.map (<anonymous>)',
          '    at cost (URL:2:16)',
          '    at solve (URL:6:22)',
          '    at async solve (URL:10:16)',
          '    at async runJavaScript (blob:null/c8511421-9c13-4cfd-82ce-3bfcb7be498f:532:104)',
        ],
        column: 34,
        way: 'line 2; in cost, line 2; in solve, line 6; in solve, line 10',
      },
      WebKit: {
        stack: [
          '@URL:2:47',
          'map@[native code]',
          'cost@URL:2:19',
          'solve@URL:6:26',
          'async solve@URL:10:27',
          'async runJavaScript@blob:null/b91ba0bb-54e5-445b-9156-0cbe51c2af05:532:116',
        ],
        column: 47,
        way: 'line 2; in cost, line 2; in solve, line 6; in solve, line 10',
      },
      Firefox: {
        stack: [
          'cost/<@URL:2:34',
          'cost@URL:2:16',
          'solve@URL:6:22',
          'async*solve@URL:10:22',
          'runJavaScript@blob:null/70c8e1bc-89dd-4dfd-814b-bd83f0fa4946:531:25',
          'async*self.onmessage@blob:null/70c8e1bc-89dd-4dfd-814b-bd83f0fa4946:576:41',
          'EventHandlerNonNull*@blob:null/70c8e1bc-89dd-4dfd-814b-bd83f0fa4946:566:3',
          '@blob:null/70c8e1bc-89dd-4dfd-814b-bd83f0fa4946:580:3',
          '',
        ],
        column: 34,
        way: 'in cost, line 2; in solve, line 6; in solve, line 10',
      },
    };
    for (const [browser, { stack, column, way }] of Object.entries(stacks)) {
      const source = `function solve() {
        const error = new TypeError('no');
        let url = '';
        try { null.x; } catch ({ stack }) { url = stack.match(/blob:null\\/\\d+/)[0]; }
        error.stack = ${JSON.stringify(stack.join('\n'))}.replaceAll('URL', url);
        throw error;
      }`;
      const failed = await failure(source);
      expect([browser, failed.message, failed.line, failed.column]).toEqual([browser, 'TypeError: no', 2, column]);
      const rows = failed.log.split('\n').slice(1);
      expect(rows.map((row) => row.trim()).join('; ')).toBe(way);
    }
  });

  it.each([
    ['a text', 'throw "no";', 'no'],
    ['a number', 'throw 7;', 'the program threw 7'],
    ['nothing', 'throw undefined;', 'the program threw undefined'],
    ['an object', 'throw { a: 1 };', 'the program threw { a: 1 }'],
    [
      'something that bites',
      'throw new Proxy({}, { get() { throw 1; } });',
      'the program threw something that cannot be shown',
    ],
    ['a promise', 'return Promise.reject(new Error("no"));', 'Error: no'],
  ])('may be anything: %s', async (_, body, message) => {
    expect((await failure(`function solve() { ${body} }`)).message).toBe(message);
  });

  it('in a timer ends the program too', async () => {
    const source = 'const solve = () => new Promise(() => {\n  setTimeout(() => {\n    nothing();\n  });\n});';
    expect(await failure(source)).toMatchObject({ message: 'ReferenceError: nothing is not defined', line: 3 });
  });

  it.each([
    ['const main = () => [];', 'no-solve', /defines no function solve/],
    ['const solve = 7;', 'no-solve', /defines no function solve/],
    ['const solve = () => {};', 'no-routes', /returned undefined, not a list of routes/],
    ['const solve = () => [1, 2];', 'no-routes', /a list whose entry 0 is 1, not a route/],
    ['const solve = () => [[1, "2"]];', 'no-routes', /routes\[0\]\[1\] is the text "2", not a customer number/],
    ['const solve = () => Array(9).fill([1, 2]);', 'no-routes', /returned more than 20 numbers/],
    [
      'const solve = (p, lab) => lab.report([1]);',
      'bad-report',
      /lab\.report got a list whose entry 0 is 1, not a route/,
    ],
    ['const fs = require("fs");', 'alone', /require is not defined/],
    ['const solve = () => document.body;', 'alone', /document is not defined/],
    ['const solve = () => solve() + 1;', 'too-deep', /call stack/],
    ['const solve = () => nothing();', undefined, /nothing is not defined/],
  ])('comes with a hint when it is a common one: %s', async (source, hint, message) => {
    const failed = await failure(source);
    expect(failed.message).toMatch(message);
    expect(failed.hint).toBe(hint);
  });
});

describe('what a program says', () => {
  const lines = async (body: string): Promise<string[]> => {
    const posted = await execute(`function solve(problem, lab) { ${body}; return []; }`);
    return posted.filter(({ type }) => type === 'log').map(({ level, text }) => `${level}: ${text}`);
  };

  it('is shown as a console shows it', async () => {
    const body = `
      console.log('a', 1, -0, 2n, null, undefined, [1, 'b', [2]], { a: 1, 'b c': { d: [] } });
      console.warn(new Map([[1, new Set([2])]]), Int32Array.of(1, 2), solve);
      const ring = {}; ring.ring = ring; console.error(ring);
      console.info([[[[[1]]]]], new Array(1000).fill(0).length);
      class Plan { constructor() { this.cost = 3; } }
      console.debug(new Plan(), new Error('no'))`;
    expect(await lines(body)).toEqual([
      'log: a 1 -0 2n null undefined [1, "b", [2]] { a: 1, b c: { d: [] } }',
      'warn: Map(1) {1 => Set(1) {2}} Int32Array(2) [1, 2] [function solve]',
      'error: { ring: [circular] }',
      'log: [[[Array(1)]]] 1000',
      expect.stringMatching(/^log: Plan \{ cost: 3 \} Error: no \(line \d+\)$/),
    ]);
  });

  it('is not read beyond what is shown', async () => {
    expect(await lines('console.log(new Array(2 ** 32 - 1).fill(7, 0, 1), new Set(Array(200).keys()))')).toEqual([
      expect.stringMatching(
        /^log: \[7, undefined, .*, \.\.\. 4294967195 more\] Set\(200\) \{0, .*, \.\.\. 100 more\}$/
      ),
    ]);
    expect(await lines('console.log({ *[Symbol.iterator]() { for (;;) yield 1; } })')).toEqual(['log: {}']);
  });

  it('is cut before it leaves the worker', async () => {
    const all = await lines(`for (let k = 0; k < 5000; k++) console.log(k)`);
    expect(all).toHaveLength(LIMITS.logLines + 1);
    const long = await lines(`for (let k = 0; k < 5000; k++) console.log('x'.repeat(1e5))`);
    expect(long.join('').length).toBeLessThan(LIMITS.logChars + 3 * LIMITS.logLineChars);
  });

  it('cannot come faster than the page wants to hear it: reports wait after a burst', async () => {
    const extra = 200;
    const from = performance.now();
    const source = `function solve(p, lab) { for (let k = 0; k < ${LIMITS.reportBurst + extra}; k++) lab.report([[1]]); return []; }`;
    const posted = await execute(source);
    expect(posted.filter(({ type }) => type === 'report')).toHaveLength(LIMITS.reportBurst + extra);
    expect(performance.now() - from).toBeGreaterThan((extra * 1000) / LIMITS.reportsPerSecond - 5);
  });
});
