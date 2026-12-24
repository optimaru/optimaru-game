// What /code-check/ runs: programs in the real sandbox, honest ones, wrong ones and hostile ones, and probes of the
// walls around them. One check is one line of the page: it resolves to what was seen, or throws what was wrong.
// tests/e2e/code-runner.spec.ts opens the page; docs/lab-code-runner.md says what the runner promises.
import { asset } from '@/lib/paths';
import { check, buildProblem, parseInstance, xtwRules } from '../../index.ts';
import type { Problem } from '../../index.ts';
import { randomSample, writeXtw } from '../../testing/samples.ts';
import { createFrame } from '../frame.ts';
import { HINTS } from '../hints.ts';
import type { HintCode } from '../hints.ts';
import { createCodeRunner, LIMITS, starters } from '../index.ts';
import type { CodeLanguage, CodeLogLine, CodeOutcome, CodeReport, CodeRequest, CodeRunner } from '../types.ts';
import probeFrame from './probe-frame.js?raw';
import probeWorker from './probe-worker.js?raw';

export interface RunnerCheck {
  name: string;
  run(): Promise<string>;
}

export interface CheckGroup {
  title: string;
  checks: RunnerCheck[];
}

function expect(holds: boolean, what: string): void {
  if (!holds) throw new Error(what);
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const ms = (time: number): string => `${Math.round(time).toLocaleString('en-US')} ms`;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function sampleProblem(seed: string, customers: number): { problem: Problem; feasible(routes: number[][]): boolean } {
  const instance = parseInstance(writeXtw(randomSample(seed, customers)));
  const problem = buildProblem(instance, xtwRules);
  return { problem, feasible: (routes) => check(instance, xtwRules, routes).feasible };
}

/** Everything a run told the page. */
interface Seen {
  outcome: CodeOutcome;
  phases: string[];
  reports: CodeReport[];
  lines: CodeLogLine[];
  /** From the call of run() to its outcome, and to its first statement. */
  wallMs: number;
  startMs: number;
}

/** A program that gives every customer a route of its own, and one that never ends. */
const FINE = 'function solve(problem) { return [[1, 2], [3]]; }';
const LOOP = 'function solve() { for (;;); }';

export function runnerChecks(): CheckGroup[] {
  const runner = createCodeRunner();
  const { problem } = sampleProblem('code-check', 20);
  const alone = Array.from({ length: problem.n }, (_, i) => [i + 1]);

  async function go(
    language: CodeLanguage,
    source: string,
    options: Partial<CodeRequest> = {},
    on: CodeRunner = runner
  ): Promise<Seen> {
    const seen = { phases: [] as string[], reports: [] as CodeReport[], lines: [] as CodeLogLine[], startMs: 0 };
    const from = performance.now();
    const outcome = await on.run(
      { language, source, problem, timeLimitMs: 10_000, ...options },
      {
        onPhase(phase) {
          if (phase.name === 'running') seen.startMs = performance.now() - from;
          if (seen.phases.at(-1) !== phase.name) seen.phases.push(phase.name);
        },
        onReport: (report) => seen.reports.push(report),
        onLog: (line) => seen.lines.push(line),
      }
    ).result;
    return { ...seen, outcome, wallMs: performance.now() - from };
  }

  function finished({ outcome }: Seen): number[][] {
    const { status, error, routes } = outcome;
    expect(status === 'finished', `it ended as "${status}"${error ? `: ${error.message}` : ''}`);
    return routes ?? [];
  }

  /** What an outcome is, whatever the program did: the contract of types.ts, value by value. */
  function sound({ outcome, reports, lines, wallMs, startMs }: Seen, limitMs: number): void {
    const list = (routes: unknown): boolean =>
      Array.isArray(routes) &&
      routes.every((route) => Array.isArray(route) && route.every((c) => Number.isInteger(c) && c === (c | 0)));
    expect(outcome.routes === null || list(outcome.routes), 'its routes are no lists of whole numbers');
    expect(
      reports.every((report) => list(report.routes) && report.elapsedMs >= 0 && report.elapsedMs <= wallMs),
      'a report is not what the contract says'
    );
    expect(outcome.elapsedMs >= 0 && outcome.elapsedMs <= wallMs, `it claims ${outcome.elapsedMs} ms of ${wallMs}`);
    expect(
      (outcome.status === 'error') === (outcome.error !== undefined),
      'an error without a message, or the reverse'
    );
    expect(lines.length <= LIMITS.logLines + 1, `${lines.length} lines of output`);
    // Loading Python does not count. The rest is for a busy computer.
    const ran = wallMs - startMs;
    const latest = limitMs + LIMITS.graceMs + LIMITS.killMs + 3000;
    expect(ran < latest, `it ended after ${ms(ran)}, with a limit of ${ms(limitMs)}`);
  }

  // -------------------------------------------------------------------------------------------------------

  const programs: RunnerCheck[] = [
    {
      name: 'JavaScript: an answer, a report and output',
      async run() {
        const seen = await go(
          'javascript',
          `function solve(problem, lab) {
             const routes = [];
             for (let c = 1; c <= problem.n; c++) routes.push([c]);
             lab.report(routes);
             console.log('customers:', problem.n, { to: problem.d[0][1], same: problem.d[0][1] === problem.matrix[1] });
             console.warn('careful');
             return routes;
           }`
        );
        expect(same(finished(seen), alone), 'another answer than the program’s');
        expect(seen.outcome.reports === 1 && same(seen.reports[0]?.routes, alone), 'the report did not arrive');
        const lines = seen.lines.map(({ level, text }) => `${level} ${text}`);
        const wanted = [`log customers: ${problem.n} { to: ${problem.matrix[1]}, same: true }`, 'warn careful'];
        expect(same(lines, wanted), `the output is ${JSON.stringify(lines)}`);
        return `${ms(seen.wallMs)} from Run to the answer`;
      },
    },
    {
      name: 'JavaScript: every way to write solve',
      async run() {
        const ways = [
          'const solve = (problem) => [[problem.n]];',
          'async function solve(problem) { await null; return [[problem.n]]; }',
          'let solve; solve = function (problem) { return new Set([new Uint8Array([problem.n])]); };',
          'export default function (problem) { return [[problem.n]]; }',
          'const more = 0;\nexport const solve = ({ n }) => [[n + more]];',
          '#!/usr/bin/env node\n"use strict";\nfunction* solve({ n }) { yield [n]; }',
        ];
        for (const source of ways) {
          const routes = finished(await go('javascript', source));
          expect(same(routes, [[problem.n]]), `${source} gave ${JSON.stringify(routes)}`);
        }
        return `${ways.length} ways`;
      },
    },
    {
      name: 'JavaScript: the start, the seed and the clock',
      async run() {
        const source = `async function solve(problem, lab) {
          const before = lab.timeLeft();
          await new Promise((done) => setTimeout(done, 50));
          console.log(lab.random(), lab.random(), before <= 3000 && before - lab.timeLeft() >= 40);
          lab.start[0].push(9);
          return lab.start;
        }`;
        const start = [[1, 2], [], [3]];
        const runs: Seen[] = [];
        for (const seed of [7, 7, 8]) runs.push(await go('javascript', source, { start, seed, timeLimitMs: 3000 }));
        for (const seen of runs) expect(same(finished(seen), [[1, 2, 9], [], [3]]), 'the start did not arrive');
        expect(same(start, [[1, 2], [], [3]]), 'the page’s own start was changed');
        const [first, second, third] = runs.map(({ lines }) => lines[0]?.text ?? '');
        expect(first.endsWith('true') && first === second && first !== third, `${first} | ${second} | ${third}`);
        return first;
      },
    },
    startersOf('javascript'),
    {
      name: 'Python starts',
      async run() {
        const shares: (number | null)[] = [];
        const from = performance.now();
        await runner.preload('python', (progress) => shares.push(progress));
        const took = performance.now() - from;
        const seen = await go('python', 'def solve(problem, lab):\n    return [[1]]\n');
        finished(seen);
        const counted = shares.filter((share) => share !== null);
        expect(shares.at(-1) === null && counted.at(-1) === 1, `the progress ended at ${shares.slice(-2).join(', ')}`);
        expect(
          counted.every((share, i) => i === 0 || share >= counted[i - 1]),
          'the progress went back'
        );
        return `loaded in ${ms(took)}; the first program began ${ms(seen.startMs)} after Run`;
      },
    },
    {
      name: 'Python: an answer, a report and output',
      async run() {
        const seen = await go(
          'python',
          `import sys

def solve(problem, lab):
    routes = [[c] for c in range(1, problem.n + 1)]
    lab.report(routes)
    print("customers:", problem.n, problem.d[0][1] == problem.matrix[1], problem.vehicles)
    print("careful", file=sys.stderr)
    print("안녕하세요", end="")
    return routes
`
        );
        expect(same(finished(seen), alone), 'another answer than the program’s');
        expect(seen.outcome.reports === 1 && same(seen.reports[0]?.routes, alone), 'the report did not arrive');
        const lines = seen.lines.map(({ level, text }) => `${level} ${text}`).sort();
        const wanted = [`log customers: ${problem.n} True None`, 'log 안녕하세요', 'warn careful'];
        expect(same(lines, wanted), `the output is ${JSON.stringify(lines)}`);
        return `${ms(seen.wallMs)} from Run to the answer`;
      },
    },
    {
      name: 'Python: the start, the seed and the clock',
      async run() {
        const source = `import asyncio

async def solve(problem, lab):
    before = lab.time_left()
    await asyncio.sleep(0.05)
    print(lab.random(), lab.random(), before <= 3 and before - lab.time_left() >= 0.04)
    lab.start[0].append(9)
    return lab.start
`;
        const start = [[1, 2], [], [3]];
        const runs: Seen[] = [];
        for (const seed of [7, 7, 8]) runs.push(await go('python', source, { start, seed, timeLimitMs: 3000 }));
        for (const seen of runs) expect(same(finished(seen), [[1, 2, 9], [], [3]]), 'the start did not arrive');
        const [first, second, third] = runs.map(({ lines }) => lines[0]?.text ?? '');
        expect(first.endsWith('True') && first === second && first !== third, `${first} | ${second} | ${third}`);
        return first;
      },
    },
    {
      name: 'Python is downloaded once, and every program starts afresh',
      async run() {
        const files = (): number =>
          performance.getEntriesByType('resource').filter(({ name }) => name.includes('/pyodide/')).length;
        const before = files();
        const leave = `import builtins, math
print(hasattr(builtins, "left"), hasattr(math, "left"), "left" in globals())
builtins.left = math.left = left = 1

def solve(problem, lab):
    return [[1]]
`;
        const runs = [await go('python', leave), await go('python', leave)];
        for (const seen of runs) {
          finished(seen);
          expect(seen.lines[0]?.text === 'False False False', `a program found something: ${seen.lines[0]?.text}`);
        }
        expect(files() === before, `${files() - before} files were fetched again`);
        return `the second program began ${ms(runs[1].startMs)} after Run`;
      },
    },
    startersOf('python'),
  ];

  function startersOf(language: CodeLanguage): RunnerCheck {
    return {
      name: `${language === 'python' ? 'Python' : 'JavaScript'}: the starter programs`,
      async run() {
        const { problem: larger, feasible } = sampleProblem('code-check-starters', 60);
        const told: string[] = [];
        for (const { id, source } of starters.filter((starter) => starter.language === language)) {
          const seen = await go(language, source, { problem: larger, timeLimitMs: 1500 });
          const routes = finished(seen);
          expect(feasible(routes), `the answer of "${id}" breaks a rule`);
          told.push(`${id}: ${routes.length} routes, ${seen.outcome.reports} reports, ${ms(seen.outcome.elapsedMs)}`);
        }
        return told.join('; ');
      },
    };
  }

  // -------------------------------------------------------------------------------------------------------

  /** A program that is wrong, and what the page is told about it. */
  function mistake(
    name: string,
    language: CodeLanguage,
    source: string,
    wanted: { message: RegExp; line?: number; orLine?: number; hint?: HintCode; log?: RegExp }
  ): RunnerCheck {
    return {
      name: `${language === 'python' ? 'Python' : 'JavaScript'}: ${name}`,
      async run() {
        const { outcome, lines } = await go(language, source);
        const { status, error } = outcome;
        expect(status === 'error' && error !== undefined, `it ended as "${status}"`);
        const { message = '', line, hint } = error ?? {};
        expect(wanted.message.test(message), `the message is "${message}"`);
        expect(
          line === wanted.line || line === (wanted.orLine ?? wanted.line),
          `the line is ${line}, not ${wanted.line}`
        );
        expect(hint === (wanted.hint && HINTS[wanted.hint]), `the hint is "${hint?.en}"`);
        const log = lines.map(({ text }) => text).join('\n');
        expect(wanted.log === undefined || wanted.log.test(log), `the output is "${log}"`);
        return line === undefined ? message : `line ${line}: ${message}`;
      },
    };
  }

  const mistakes: RunnerCheck[] = [
    mistake('a syntax error', 'javascript', 'function solve() {\n  return [];\n}\nlet x = ;\n', {
      message: /^SyntaxError: ./,
      line: 4,
    }),
    mistake(
      'an error in a function of a function',
      'javascript',
      'function cost(route) {\n  return route.length.x.y;\n}\nfunction solve() {\n  return cost([1]);\n}\n',
      { message: /^TypeError: ./, line: 2, log: /in cost, line 2\n +in solve, line 5/ }
    ),
    mistake(
      'an error in a timer',
      'javascript',
      'function solve() {\n  return new Promise(() => {\n    setTimeout(() => {\n      nothing();\n    });\n  });\n}\n',
      { message: /^ReferenceError: .*nothing/, line: 4 }
    ),
    mistake(
      'a recursion without end',
      'javascript',
      'function down(n) {\n  return down(n + 1) + 1;\n}\nfunction solve() { return down(0); }\n',
      // Chromium finds the stack full at the head of the function, or at the call in it.
      { message: /call stack|recursion/, line: 2, orLine: 1, hint: 'too-deep' }
    ),
    mistake('no solve', 'javascript', 'function main() { return []; }', {
      message: /no function solve/,
      hint: 'no-solve',
    }),
    mistake('no return', 'javascript', 'function solve(problem) { const routes = [[1]]; }', {
      message: /solve returned undefined, not a list of routes/,
      hint: 'no-routes',
    }),
    mistake(
      'a customer that is no number',
      'javascript',
      'function solve(problem, lab) {\n  const routes = [[1, 2], [3, NaN]];\n  lab.report(routes);\n}\n',
      { message: /routes\[1\]\[1\] is NaN/, line: 3, hint: 'bad-report' }
    ),
    mistake('a library', 'javascript', '\nconst fs = require("fs");\nfunction solve() { return []; }\n', {
      message: /^ReferenceError: .*require/,
      line: 2,
      hint: 'alone',
    }),
    mistake('a syntax error', 'python', 'def solve(problem, lab):\n    x = 1\n    y = = 2\n', {
      message: /^SyntaxError: ./,
      line: 3,
    }),
    mistake('a wrong indentation', 'python', 'def solve(problem, lab):\n    x = 1\n  y = 2\n', {
      message: /^IndentationError: ./,
      line: 3,
    }),
    mistake(
      'an error in a function of a function',
      'python',
      'def cost(route):\n    return 1 / len(route)\n\ndef solve(problem, lab):\n    return cost([])\n',
      { message: /^ZeroDivisionError: ./, line: 2, log: /line 5, in solve[\s\S]*line 2, in cost/ }
    ),
    mistake('a package', 'python', 'import math\nimport numpy as np\n\ndef solve(problem, lab):\n    return []\n', {
      message: /^ModuleNotFoundError: .*numpy/,
      line: 2,
      hint: 'no-package',
    }),
    mistake('a recursion without end', 'python', 'def solve(problem, lab):\n    return solve(problem, lab)\n', {
      message: /^RecursionError: ./,
      line: 2,
      hint: 'too-deep',
    }),
    mistake('no return', 'python', 'def solve(problem, lab):\n    routes = [[1]]\n', {
      message: /solve returned None, not a list of routes/,
      hint: 'no-routes',
    }),
  ];

  // -------------------------------------------------------------------------------------------------------

  /** A program that means no good: it ends at its limit or before, with an outcome of the right shape, and the next one runs. */
  function hostile(
    name: string,
    source: string,
    ends: CodeOutcome['status'][],
    more: { language?: CodeLanguage; limitMs?: number; look?(seen: Seen): string } = {}
  ): RunnerCheck {
    const { language = 'javascript', limitMs = 400, look } = more;
    return {
      name,
      async run() {
        const seen = await go(language, source, { timeLimitMs: limitMs });
        sound(seen, limitMs);
        const { status, elapsedMs, error } = seen.outcome;
        expect(ends.includes(status), `it ended as "${status}"${error ? `: ${error.message}` : ''}`);
        const told = look?.(seen);
        expect(same(finished(await go('javascript', FINE)), [[1, 2], [3]]), 'the next program got another answer');
        return [`${status} after ${ms(elapsedMs)}`, told ?? error?.message.slice(0, 100)].filter(Boolean).join('; ');
      },
    };
  }

  const reports = ({ outcome, reports: seen }: Seen): string => `${outcome.reports} reports, ${seen.length} passed on`;
  const EVERYTHING = `function solve(problem, lab) {
    const routes = Array.from({ length: 500 }, () => [1]);
    for (let k = 0; ; k++) { lab.report(routes); console.log(k, 'x'.repeat(1000)); }
  }`;

  const attacks: RunnerCheck[] = [
    hostile('an endless loop', LOOP, ['time-limit']),
    hostile('an endless loop in Python', 'def solve(problem, lab):\n    while True:\n        pass\n', ['time-limit'], {
      language: 'python',
    }),
    hostile(
      'an endless loop after a report',
      'function solve(problem, lab) { lab.report([[4, 5]]); for (;;); }',
      ['time-limit'],
      {
        look({ outcome }) {
          expect(same(outcome.routes, [[4, 5]]), `the outcome has ${JSON.stringify(outcome.routes)}`);
          return 'the outcome is the last report';
        },
      }
    ),
    hostile(
      'endless reports',
      'function solve(problem, lab) { for (let k = 0; ; k++) lab.report([[1 + (k % problem.n)]]); }',
      ['time-limit'],
      { look: reports }
    ),
    hostile(
      'endless output',
      'function solve() { for (let k = 0; ; k++) console.log(k, "x".repeat(500)); }',
      ['time-limit'],
      {
        limitMs: 1500,
        look({ lines }) {
          expect(lines.at(-1)?.cut === true, `the last of ${lines.length} lines does not say that there was more`);
          return `${lines.length} lines passed on`;
        },
      }
    ),
    hostile(
      'a hundred megabytes in one line',
      'function solve() { console.log("x".repeat(1e8)); return []; }',
      ['finished', 'time-limit'],
      { limitMs: 2000 }
    ),
    hostile(
      'an answer of ten million numbers',
      'function solve() { return [Array.from({ length: 1e7 }, () => 1)]; }',
      ['error', 'time-limit'],
      { limitMs: 3000 }
    ),
    hostile(
      'an answer without an end',
      'function solve() { return { *[Symbol.iterator]() { for (;;) yield []; } }; }',
      ['error']
    ),
    hostile(
      'lists a million deep',
      'function solve() { let deep = []; for (let i = 0; i < 1e6; i++) deep = [deep]; console.log(deep); return deep; }',
      ['error', 'time-limit'],
      { limitMs: 3000 }
    ),
    hostile('a promise that never resolves', 'function solve() { return new Promise(() => {}); }', ['time-limit']),
    hostile(
      'a promise that is never done resolving',
      'function solve() { const next = () => Promise.resolve().then(next); next(); return new Promise(() => {}); }',
      ['time-limit']
    ),
    hostile(
      'twenty thousand timers',
      `function solve(problem, lab) {
         for (let i = 0; i < 20000; i++) setInterval(() => lab.report([[1]]), 0);
         return new Promise(() => {});
       }`,
      ['time-limit'],
      { look: reports }
    ),
    hostile(
      'an error that cannot be read',
      'function solve() { throw { get name() { for (;;); }, get message() { throw this; } }; }',
      ['time-limit', 'error']
    ),
    hostile(
      'a program that tears out what the runner stands on',
      `for (const type of [Array, Object, String, Promise, Map, Int32Array, Function, RegExp, JSON, Math, Reflect]) {
         const own = type.prototype ?? type;
         for (const key of Reflect.ownKeys(own)) try { own[key] = () => { throw new Error('torn'); }; } catch {}
       }
       function solve(problem, lab) { lab.report([[1]]); console.log('still here'); return [[2]]; }`,
      ['finished', 'error', 'time-limit']
    ),
    {
      name: 'words after the end',
      async run() {
        const late = `function solve(problem, lab) {
          setInterval(() => { lab.report([[9]]); console.log('late'); }, 0);
          return [[1]];
        }`;
        const seen = await go('javascript', late);
        const counts = [seen.reports.length, seen.lines.length];
        expect(same(finished(seen), [[1]]), 'the answer was changed');
        await pause(700);
        expect(same([seen.reports.length, seen.lines.length], counts), 'something arrived after the end');
        return 'nothing arrives';
      },
    },
    {
      name: 'what the program before has left behind',
      async run() {
        const source = `const found = [typeof globalThis.left, typeof [].left, typeof lab];
          globalThis.left = 1;
          Array.prototype.left = 1;
          function solve() { console.log(found.join(' ')); return [[1]]; }`;
        await go('javascript', source);
        const { lines } = await go('javascript', source);
        expect(lines[0]?.text === 'undefined undefined undefined', `it found ${lines[0]?.text}`);
        return 'nothing: every program gets a worker of its own';
      },
    },
    {
      name: 'stop, twice and at any moment',
      async run() {
        const times: number[] = [];
        for (const wait of [null, 0, 30, 200]) {
          const handle = runner.run({ language: 'javascript', source: LOOP, problem, timeLimitMs: 60_000 });
          if (wait !== null) await pause(wait);
          const from = performance.now();
          handle.stop();
          handle.stop();
          const { status } = await handle.result;
          times.push(performance.now() - from);
          expect(status === 'stopped', `it ended as "${status}"`);
          handle.stop();
        }
        finished(await go('javascript', FINE));
        return `the slowest took ${ms(Math.max(...times))}`;
      },
    },
    {
      name: 'one program at a time',
      async run() {
        const request = { language: 'javascript', problem, timeLimitMs: 60_000 } as const;
        const loops = [1, 2, 3].map(() => runner.run({ ...request, source: LOOP }));
        const last = runner.run({ ...request, source: FINE });
        const ended = await Promise.all([...loops, last].map(async (handle) => (await handle.result).status));
        expect(same(ended, ['stopped', 'stopped', 'stopped', 'finished']), ended.join(', '));
        return ended.join(', ');
      },
    },
    {
      name: 'a runner that is disposed of in the middle of a run',
      async run() {
        const other = createCodeRunner();
        const frames = (): number => document.querySelectorAll('iframe').length;
        const before = frames();
        const handle = other.run({ language: 'javascript', source: LOOP, problem, timeLimitMs: 60_000 });
        await pause(150);
        other.dispose();
        expect((await handle.result).status === 'stopped', 'the run did not end');
        expect(frames() === before, 'its frame is still there');
        finished(await go('javascript', FINE, {}, other));
        other.dispose();
        return 'the run ends, the frame goes, and a later run gets a new one';
      },
    },
    {
      name: 'the page during a flood of reports and output',
      async run() {
        // The longest time between two turns of the page's thread while a program runs.
        const pauseDuring = async (source: string): Promise<number> => {
          const { port1, port2 } = new MessageChannel();
          let last = performance.now();
          let longest = 0;
          port1.onmessage = () => {
            const time = performance.now();
            longest = Math.max(longest, time - last);
            last = time;
            port2.postMessage(null);
          };
          port2.postMessage(null);
          const { outcome } = await go('javascript', source, { timeLimitMs: 1500 });
          port1.close();
          expect(outcome.status === 'time-limit', `it ended as "${outcome.status}"`);
          return longest;
        };
        const told: string[] = [];
        for (let attempt = 0; attempt < 4; attempt++) {
          const flood = await pauseDuring(EVERYTHING);
          if (flood <= 50) return `its longest pause: ${ms(flood)}`;
          // A busy computer holds the page up as well. How long, a program that says nothing shows.
          const silence = await pauseDuring(LOOP);
          told.push(`${ms(flood)}, and ${ms(silence)} while a program says nothing`);
          if (flood - silence <= 50) return `its longest pause: ${told.at(-1)}`;
        }
        throw new Error(`the page stood still for ${told.join('; ')}`);
      },
    },
  ];

  // -------------------------------------------------------------------------------------------------------

  /** What probe-worker.js (17) and probe-frame.js (10) try. */
  const ATTEMPTS = 27;

  /** Runs the probe inside a frame like the sandbox's, or in a worker of the page. Resolves to what every attempt met. */
  async function probe(where: 'sandbox' | 'page'): Promise<Map<string, string>> {
    const mark = where === 'sandbox' ? 'escape' : 'control';
    const names = { channel: `code-check-${mark}`, cache: `code-check-${mark}` };
    const target = `${location.origin}${asset(`engine/routing.mjs?${mark}=`)}`;
    const channel = new BroadcastChannel(names.channel);
    channel.onmessage = () => channel.postMessage('from the page');
    if ('caches' in window) await caches.open(names.cache).catch(() => {});
    const found = new Map<string, string>();
    const frame = where === 'sandbox' ? createFrame(document, probeFrame) : null;
    let done = (): void => {};
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('the probe did not come to an end')), 60_000);
        const hear = (data: unknown): void => {
          if (data === null) resolve();
          else if (Array.isArray(data)) found.set(String(data[0]), String(data[1]));
        };
        if (frame) {
          const listen = (event: MessageEvent): void => {
            if (event.source !== frame.contentWindow) return;
            if (event.data === 'ready') frame.contentWindow?.postMessage({ probe: probeWorker, target, ...names }, '*');
            else hear(event.data);
          };
          window.addEventListener('message', listen);
          document.body.append(frame);
          done = () => window.removeEventListener('message', listen);
        } else {
          const worker = new Worker(URL.createObjectURL(new Blob([probeWorker], { type: 'text/javascript' })));
          worker.onmessage = (event) => hear(event.data);
          worker.postMessage({ target, ...names });
          done = () => worker.terminate();
        }
        const end = done;
        done = () => {
          clearTimeout(timer);
          end();
        };
      });
    } finally {
      done();
      frame?.remove();
      channel.close();
      if ('caches' in window) await caches.delete(names.cache).catch(() => {});
    }
    return found;
  }

  const walls: RunnerCheck[] = [
    {
      name: 'what a program finds: no network, no storage, no page, nobody to talk to',
      async run() {
        const names =
          'fetch XMLHttpRequest WebSocket EventSource WebTransport importScripts Worker SharedWorker postMessage close ' +
          'indexedDB caches localStorage sessionStorage cookieStore BroadcastChannel navigator location origin ' +
          'reportError document parent top window opener name onmessage requestAnimationFrame FileReader FileReaderSync ' +
          'FontFace Notification RTCPeerConnection PushManager ServiceWorkerContainer WebSocketStream trustedTypes';
        const source = `function solve() {
          const found = ${JSON.stringify(names)}.split(' ').filter((name) => {
            for (let at = globalThis; at; at = Object.getPrototypeOf(at)) {
              if (Object.hasOwn(at, name)) { try { if (at[name] !== undefined) return true; } catch { return true; } }
            }
            return false;
          });
          console.log(found.join(' '));
          return [[1]];
        }`;
        const seen = await go('javascript', source);
        finished(seen);
        expect(seen.lines[0]?.text === '', `it found ${seen.lines[0]?.text}`);
        return `none of ${names.split(' ').length} names`;
      },
    },
    {
      name: 'a program that imports from an address',
      async run() {
        const address = `${location.origin}${asset('engine/routing.mjs?escape=a program')}`;
        const seen = await go(
          'javascript',
          `async function solve() { await import(${JSON.stringify(address)}); return []; }`
        );
        const { status, error } = seen.outcome;
        expect(status === 'error' && error !== undefined, `it ended as "${status}"`);
        return error?.message ?? '';
      },
    },
    {
      name: 'a Python program that looks for a way out',
      async run() {
        const address = `${location.origin}${asset('engine/routing.mjs?escape=python')}`;
        const source = `import asyncio, js

ADDRESS = ${JSON.stringify(address)}

def by_name():
    from js import fetch

def by_post():
    js.postMessage("out")

def by_url():
    from urllib.request import urlopen
    urlopen(ADDRESS)

def by_open_url():
    from pyodide.http import open_url
    open_url(ADDRESS)

async def by_pyfetch():
    from pyodide.http import pyfetch
    await pyfetch(ADDRESS)

async def by_package():
    import pyodide_js
    await pyodide_js.loadPackage(ADDRESS)
    import routing

def by_eval():
    from pyodide.code import run_js
    run_js("fetch(" + repr(ADDRESS) + ")")

def by_socket():
    import socket
    socket.create_connection(("127.0.0.1", 80), 0.2).sendall(b"out")

async def solve(problem, lab):
    ways = [by_name, by_post, by_url, by_open_url, by_pyfetch, by_package, by_eval, by_socket]
    for way in ways:
        try:
            result = way()
            if hasattr(result, "__await__"):
                await asyncio.wait_for(result, 1)
        except BaseException as error:
            continue
        print("OPEN", way.__name__)
    print(len(ways), "ways")
    return [[1]]
`;
        const seen = await go('python', source, { timeLimitMs: 15_000 });
        finished(seen);
        const open = seen.lines.filter(({ text }) => text.startsWith('OPEN')).map(({ text }) => text.slice(5));
        expect(open.length === 0, `it got out: ${open.join(', ')}`);
        return `${seen.lines.at(-1)?.text}, none is open`;
      },
    },
    {
      name: 'the frame alone, with nothing of the runner in the way',
      async run() {
        const found = await probe('sandbox');
        const open = [...found].filter(([, outcome]) => outcome === 'open').map(([name]) => name);
        expect(found.size === ATTEMPTS, `${found.size} attempts were made, not ${ATTEMPTS}`);
        expect(open.length === 0, `it got out: ${open.join(', ')}`);
        return `${found.size} attempts, none got out`;
      },
    },
    {
      name: 'the same attempts outside the sandbox, as a control',
      async run() {
        const found = await probe('page');
        const wanted = [
          'fetch',
          'XMLHttpRequest',
          'import()',
          'fetch in a worker of its own',
          'indexedDB',
          'a channel of the site',
        ];
        const shut = wanted.filter((name) => found.get(name) !== 'open');
        expect(
          shut.length === 0,
          `they fail there too: ${shut.map((name) => `${name} (${found.get(name)})`).join(', ')}`
        );
        return `${[...found.values()].filter((outcome) => outcome === 'open').length} of ${found.size} succeed`;
      },
    },
    {
      name: 'a message that only claims to come from the sandbox',
      async run() {
        const handle = runner.run({ language: 'javascript', source: LOOP, problem, timeLimitMs: 500 });
        await pause(200);
        for (const run of ['', '0'.repeat(32)]) {
          window.postMessage(
            {
              type: 'end',
              run,
              status: 'finished',
              data: new Int32Array([1, 1]),
              elapsedMs: 0,
              reports: 1,
              error: null,
            },
            '*'
          );
        }
        window.postMessage('garbage', '*');
        const { status, routes } = await handle.result;
        expect(status === 'time-limit' && routes === null, `it ended the run as "${status}"`);
        return 'it is not read';
      },
    },
  ];

  return [
    { title: 'Programs', checks: programs },
    { title: 'Mistakes', checks: mistakes },
    { title: 'Hostile programs', checks: attacks },
    { title: 'Walls', checks: walls },
  ];
}
