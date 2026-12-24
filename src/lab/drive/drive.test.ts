// How a run behaves at its edges, with an engine that does what the test says: what it asks the engine for and in which
// order, what it hands over, and that it ends cleanly at every moment. The real engine is in drive.engine.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BestEvent, Engine, RoutingProblem, RoutingSolution, SolveOptions } from '@/lib/engine/types';
import type { EngineScore, SolveResult } from '@/lib/engine/types';
import { EngineError } from '@/lib/engine/types';
import { baseline } from '../baseline.ts';
import { check } from '../check.ts';
import { LabError } from '../errors.ts';
import { parseInstance } from '../instance.ts';
import type { Problem } from '../problem.ts';
import { buildProblem } from '../problem.ts';
import type { Rules } from '../rules.ts';
import { tenthsRules, xtwRules } from '../rules.ts';
import type { Sample } from '../testing/samples.ts';
import { randomSample, writeClassic, writeXtw } from '../testing/samples.ts';
import { createDrive } from './drive.ts';
import { insertion } from './insertion.ts';
import type { DriveAnswer, DriveHandle, DriveOutcome, DriveProgress, DriveRequest } from './types.ts';

/** One solve the drive asked for, in the hands of the test. */
interface Call {
  problem: RoutingProblem;
  options: SolveOptions<RoutingSolution>;
  /** `cancel()` was called while it ran. */
  cancelled: boolean;
  over: boolean;
  best(routes: readonly (readonly number[])[], score?: Partial<EngineScore>): void;
  progress(steps: number): void;
  finish(steps?: number): void;
  fail(problem: Error): void;
}

const wait = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** An engine that answers when the test tells it to, or as `solver` does. */
function scriptedEngine(solver?: (call: Call) => void): {
  engine: Engine;
  calls: Call[];
  loads: { resolve(): void; reject(problem: Error): void }[];
  /** The most solves there were at one time. */
  most(): number;
  holdLoads: boolean;
} {
  const calls: Call[] = [];
  const loads: { resolve(): void; reject(problem: Error): void }[] = [];
  let running = 0;
  let most = 0;
  const script = {
    calls,
    loads,
    most: () => most,
    holdLoads: false,
    engine: {
      preload: () =>
        new Promise<void>((resolve, reject) => {
          if (script.holdLoads) loads.push({ resolve, reject });
          else resolve();
        }),
      score: () => Promise.reject(new Error('the drive does not ask the engine for scores')),
      solve(_module, problem, options, onBest, onProgress) {
        const bests: BestEvent<RoutingSolution>[] = [];
        let steps = 0;
        let resolve: (result: SolveResult<RoutingSolution>) => void;
        let reject: (problem: Error) => void;
        const result = new Promise<SolveResult<RoutingSolution>>((onResolve, onReject) => {
          resolve = onResolve;
          reject = onReject;
        });
        result.catch(() => {});
        running += 1;
        most = Math.max(most, running);
        const end = (): boolean => {
          if (call.over) return false;
          call.over = true;
          running -= 1;
          return true;
        };
        const answer = (cancelled: boolean): void => {
          const last = bests.at(-1);
          if (!last) return reject(new EngineError('no answer yet', 'cancelled'));
          const { solution, score } = last;
          resolve({ solution, score, bests, steps, elapsedMs: 0, cancelled, engineVersion: 'scripted' });
        };
        const call: Call = {
          problem: problem as RoutingProblem,
          options: options as SolveOptions<RoutingSolution>,
          cancelled: false,
          over: false,
          best(routes, score = {}) {
            const padded = routes.map((route) => [...route]);
            while (padded.length < call.problem.vehicles) padded.push([]);
            const seen = new Set(padded.flat());
            const unassigned = Array.from({ length: call.problem.nodeCount - 1 }, (_, i) => i + 1);
            const solution = { routes: padded, unassigned: unassigned.filter((customer) => !seen.has(customer)) };
            const event = { step: steps, elapsedMs: 0, score: { hard: 0, medium: 0, soft: 0, ...score }, solution };
            bests.push(event);
            // As the real client does: nothing is heard after the end, and a callback that throws ends the solve.
            if (call.over) return;
            try {
              (onBest as ((event: BestEvent<RoutingSolution>) => void) | undefined)?.(event);
            } catch (problem) {
              if (end()) reject(problem as Error);
            }
          },
          progress(now) {
            steps = now;
            if (!call.over) onProgress?.({ steps, elapsedMs: 0 });
          },
          finish(now = steps) {
            steps = now;
            if (end()) answer(false);
          },
          fail(problem) {
            if (end()) reject(problem);
          },
        };
        calls.push(call);
        if (solver) queueMicrotask(() => solver(call));
        return {
          result: result as never,
          cancel() {
            if (!end()) return;
            call.cancelled = true;
            answer(true);
          },
        };
      },
    } satisfies Engine as Engine,
  };
  return script;
}

/** Everything a run said. */
interface Heard {
  answers: DriveAnswer[];
  progress: DriveProgress[];
  handle: DriveHandle;
  outcome(): DriveOutcome | null;
}

let clock = 0;
beforeEach(() => {
  clock = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

function drive(engine: Engine, request: Partial<DriveRequest> & { problem: Problem }): Heard {
  const answers: DriveAnswer[] = [];
  const progress: DriveProgress[] = [];
  let outcome: DriveOutcome | null = null;
  const handle = createDrive({ engine: () => engine, now: () => clock })(
    { timeLimitMs: 10_000, ...request },
    { onAnswer: (answer) => answers.push(answer), onProgress: (event) => progress.push(event) }
  );
  void handle.result.then((result) => (outcome = result));
  return { answers, progress, handle, outcome: () => outcome };
}

const phases = (heard: Heard): string[] =>
  heard.progress.map(({ phase }) => phase).filter((phase, i, all) => phase !== all[i - 1]);

/** Thirty customers in a row, open all day; a vehicle carries ten. */
function easy(rules = xtwRules, vehicles: number | null = null): Problem {
  const nodes = Array.from({ length: 31 }, (_, i) => ({
    x: i,
    y: 0,
    demand: i === 0 ? 0 : 1,
    ready: 0,
    due: 10_000,
    service: i === 0 ? 0 : 1,
  }));
  const sample: Sample = { name: 'EASY', capacity: 10, vehicles, nodes };
  return buildProblem(parseInstance(rules === xtwRules ? writeXtw(sample) : writeClassic(sample)), rules);
}

/** The plan of the insertion heuristic, all at once. */
function inserted(problem: Problem): number[][] {
  const job = insertion(problem, problem.objective === 'distance' ? 1 : 2);
  for (;;) {
    const { done, value } = job.next();
    if (done) return value;
  }
}

/** A problem on which the two first plans, the baseline's and the insertion heuristic's, are as the test wants them. */
function randomProblem(rules: Rules, wanted: (baseline: number, inserted: number) => boolean): Problem {
  for (let k = 0; k < 200; k++) {
    const problem = buildProblem(parseInstance(writeXtw(randomSample(`drive/first/${k}`, 30))), rules);
    if (wanted(baseline(problem).length, inserted(problem).length)) return problem;
  }
  throw new Error('no such problem among the first 200');
}

/** The customers of `easy` in order, cut into this many routes. */
function cut(routes: number): number[][] {
  const plan: number[][] = Array.from({ length: routes }, () => []);
  for (let customer = 1; customer <= 30; customer++) plan[Math.floor(((customer - 1) * routes) / 30)].push(customer);
  return plan;
}

/** Answers a solve the way the engine would on `easy` when no plan has fewer than `fewest` routes. */
const upTo =
  (fewest: number) =>
  (call: Call): void => {
    const { vehicles, lateUnitsPerLeftOut } = call.problem;
    if (lateUnitsPerLeftOut === undefined) {
      call.best(call.options.start?.routes ?? cut(vehicles));
    } else if (vehicles >= fewest) {
      call.best(cut(vehicles).slice(1), { medium: -600 });
      call.best(cut(vehicles));
    } else {
      // Nobody gets this far: the engine searches until its time is up.
      call.best(cut(vehicles), { medium: -7 });
      clock += call.options.timeLimitMs;
    }
    call.finish(100);
  };

describe('the steps of a run', () => {
  it('loads the module before the clock starts, and says nothing before its caller has the handle', async () => {
    const script = scriptedEngine();
    script.holdLoads = true;
    const heard = drive(script.engine, { problem: easy() });
    expect(heard.progress).toEqual([]);
    await wait();
    expect(heard.progress).toEqual([{ phase: 'loading', steps: 0, elapsedMs: 0, aim: null }]);
    clock = 5000;
    await wait();
    expect(heard.answers).toEqual([]);
    script.loads[0].resolve();
    await wait();
    expect(heard.answers[0]).toMatchObject({ elapsedMs: 0, phase: 'start' });
    expect(phases(heard)).toEqual(['loading', 'start', 'distance']);
    heard.handle.stop();
  });

  it('looks for one route fewer until none turns up, then for a shorter way', async () => {
    const script = scriptedEngine(upTo(6));
    const start = cut(8);
    const heard = drive(script.engine, { problem: easy(), start, seed: 40 });
    const outcome = await heard.handle.result;

    const asked = script.calls.map(({ problem }) => problem.vehicles);
    const hopeless = asked.filter((vehicles) => vehicles === 5).length;
    expect(hopeless).toBeGreaterThan(3);
    expect(asked).toEqual([7, 6, ...Array.from({ length: hopeless }, () => 5), 6]);
    expect(script.calls.map(({ options }) => options.seed)).toEqual(asked.map((_, k) => 40 + k));
    for (const { problem } of script.calls) expect(problem.vehicleFixedCost).toBe(0);
    // It starts from the best plan without the route that has the fewest customers.
    const [first] = script.calls;
    expect(first.problem.lateUnitsPerLeftOut).toBe(600);
    expect(first.problem.search).toBeUndefined();
    const left = first.options.start!.unassigned;
    expect(left).toHaveLength(3);
    expect(start).toContainEqual(left);
    expect(first.options.start!.routes).toEqual(start.filter((route) => route[0] !== left[0]));
    const last = script.calls.at(-1)!;
    expect(last.problem.lateUnitsPerLeftOut).toBeUndefined();
    expect(last.problem.search).toBe('distance');
    expect(last.options.start).toEqual({ routes: cut(6), unassigned: [] });

    expect(phases(heard)).toEqual(['loading', 'start', 'routes', 'distance']);
    expect(heard.progress.filter(({ phase }) => phase === 'routes').map(({ aim }) => aim)).toEqual(asked.slice(0, -1));
    expect(heard.progress.filter(({ phase }) => phase !== 'routes').every(({ aim }) => aim === null)).toBe(true);
    expect(heard.answers.map(({ routes, phase }) => [routes.length, phase])).toEqual([
      [8, 'start'],
      [7, 'routes'],
      [6, 'routes'],
    ]);
    expect(outcome).toMatchObject({ status: 'finished', steps: 100 * asked.length });
    expect(outcome.answer).toEqual(heard.answers.at(-1));
    expect(outcome).not.toHaveProperty('startRefused');
    expect(outcome).not.toHaveProperty('error');
    expect(script.most()).toBe(1);
  });

  it('starts again when a search is stuck: from where it stood, and from the best plan without another route', async () => {
    const script = scriptedEngine(upTo(6));
    const heard = drive(script.engine, { problem: easy(), start: cut(6) });
    await heard.handle.result;
    const tries = script.calls.filter(({ problem }) => problem.vehicles === 5);
    const plan = cut(6);
    const starts = tries.map(({ options }) => options.start!);
    expect(starts[0]).toEqual({ routes: plan.slice(1), unassigned: plan[0] });
    expect(starts[1]).toEqual({ routes: cut(5), unassigned: [] }); // what the first try ended with
    expect(starts[2]).toEqual({ routes: plan.filter((_, k) => k !== 1), unassigned: plan[1] });
    expect(starts[3]).toEqual({ routes: cut(5), unassigned: [] });
    expect(starts[4]).toEqual({ routes: plan.filter((_, k) => k !== 2), unassigned: plan[2] });
  });

  it('takes a tenth of many routes away at once, and gives half of them back when that is too many', async () => {
    const script = scriptedEngine(upTo(25));
    const heard = drive(script.engine, { problem: easy(), start: cut(30) });
    await heard.handle.result;
    const asked = script.calls.map(({ problem }) => problem.vehicles);
    expect(asked.slice(0, 5)).toEqual([27, 25, 23, 24, 24]);
    // The first try at 24 goes on from the plan of 23 vehicles that was late.
    expect(script.calls[3].options.start).toEqual({ routes: [...cut(23), []], unassigned: [] });
    expect(heard.outcome()?.answer?.routes).toHaveLength(25);
  });

  it('does not look for fewer routes than the capacity allows', async () => {
    const script = scriptedEngine(upTo(1));
    const heard = drive(script.engine, { problem: easy(), start: cut(5) });
    await heard.handle.result;
    expect(script.calls.map(({ problem }) => problem.vehicles)).toEqual([4, 3, 3]);

    const again = scriptedEngine(upTo(1));
    const shortest = drive(again.engine, { problem: easy(), start: cut(3) });
    await shortest.handle.result;
    expect(phases(shortest)).toEqual(['loading', 'start', 'distance']);
    expect(again.calls.map(({ problem }) => problem.search)).toEqual(['distance']);
  });

  it('gives the first search its part of the budget and the second one the rest', async () => {
    const script = scriptedEngine();
    const heard = drive(script.engine, { problem: easy(), start: cut(8), timeLimitMs: 10_000 });
    /** Ends the solve that runs, `ms` later, and says how long the next one may take. */
    const end = async (ms: number, routes: number, score = {}): Promise<number> => {
      const running = script.calls.at(-1)!;
      clock += ms;
      running.best(cut(routes), score);
      running.finish();
      await wait();
      return script.calls.at(-1)!.options.timeLimitMs;
    };
    const late = { medium: -1 };
    await wait();
    // Four seconds may go by without a plan of fewer routes; no try has more than a quarter of what is left of them.
    expect(script.calls[0].options.timeLimitMs).toBe(1000);
    expect(script.calls[0].options.stepLimit).toBeUndefined();
    expect(await end(1000, 7, late)).toBe(750);
    expect(await end(1000, 7)).toBe(1000); // found at 2 seconds: until 6 seconds
    expect(await end(1000, 6)).toBe(750); // found at 3 seconds: six seconds are the most there is for this
    expect(await end(2500, 5, late)).toBe(300); // at least a twentieth of the six
    expect(await end(400, 5, late)).toBe(100); // or what is left
    expect(script.calls.at(-1)!.problem.search).toBeUndefined();
    expect(await end(101, 5, late)).toBe(3999);
    expect(script.calls.at(-1)!.problem.search).toBe('distance');
    await end(4001, 6);
    expect(await heard.handle.result).toMatchObject({ status: 'finished', elapsedMs: 10_002 });
    expect(heard.answers.map(({ elapsedMs, routes }) => [elapsedMs, routes.length])).toEqual([
      [0, 8],
      [2000, 7],
      [3000, 6],
    ]);
  });

  it('goes on to the distance when nothing has turned up for long', async () => {
    const script = scriptedEngine(upTo(7));
    const heard = drive(script.engine, { problem: easy(), start: cut(8), timeLimitMs: 10_000 });
    await heard.handle.result;
    // Seven routes at once, and then four seconds without any success.
    expect(script.calls.at(-1)!.problem.search).toBe('distance');
    expect(script.calls.at(-1)!.options.timeLimitMs).toBe(6000);
  });

  it('counts a step limit over all its solves', async () => {
    const script = scriptedEngine((call) => {
      const enough = call.problem.vehicles >= 7;
      call.best(cut(call.problem.vehicles), enough ? {} : { medium: -1 });
      call.finish(enough ? 100 : call.options.stepLimit);
    });
    const heard = drive(script.engine, { problem: easy(), start: cut(8), stepLimit: 1000 });
    const outcome = await heard.handle.result;
    const limits = script.calls.map(({ options }) => options.stepLimit!);
    // Seven routes after 100 steps, then 400 more without success, and the rest for the distance.
    expect(limits.slice(0, 3)).toEqual([100, 100, 75]);
    const spent = 100 + limits.slice(1, -1).reduce((sum, steps) => sum + steps, 0);
    expect(spent).toBe(500);
    expect(limits.at(-1)).toBe(500);
    expect(outcome.steps).toBe(600);
  });

  it('does not ask forever when the engine gives up at once', async () => {
    const script = scriptedEngine((call) => {
      call.best(cut(call.problem.vehicles), call.problem.vehicles < 8 ? { medium: -1 } : {});
      call.finish(0);
    });
    const heard = drive(script.engine, { problem: easy(), start: cut(8), stepLimit: 1000 });
    expect((await heard.handle.result).status).toBe('finished');
    expect(script.calls).toHaveLength(101);
  });

  it('hands the start over and is done when there is no time at all', async () => {
    const script = scriptedEngine();
    const heard = drive(script.engine, { problem: easy(), timeLimitMs: 0 });
    const outcome = await heard.handle.result;
    expect(outcome.status).toBe('finished');
    expect(outcome.answer?.phase).toBe('start');
    expect(script.calls).toHaveLength(0);
  });
});

describe('the first plan', () => {
  it("is the baseline's, and then the one the engine starts from when that one is better", async () => {
    const problem = randomProblem(xtwRules, (simple, better) => better < simple);
    const script = scriptedEngine();
    const heard = drive(script.engine, { problem });
    await wait();
    expect(heard.answers.map(({ routes, phase }) => [routes, phase])).toEqual([
      [baseline(problem), 'start'],
      [inserted(problem), 'start'],
    ]);
    const [{ options }] = script.calls;
    const { routes, unassigned } = options.start!;
    expect(new Set([...routes, unassigned].flat()).size).toBe(30);
    for (const route of routes) expect(inserted(problem)).toContainEqual(route);
    heard.handle.stop();
  });

  it('is the one of the two that has a vehicle for everybody', async () => {
    const fewer = randomProblem(tenthsRules, (simple, better) => better < simple);
    const vehicles = inserted(fewer).length;
    const heard = drive(scriptedEngine(upTo(1)).engine, { problem: { ...fewer, vehicles } });
    await heard.handle.result;
    expect(heard.answers.map(({ routes }) => routes)).toEqual([inserted(fewer)]);
    expect(phases(heard)).toEqual(['loading', 'start', 'distance']);

    const more = randomProblem(tenthsRules, (simple, worse) => worse > simple);
    const script = scriptedEngine(upTo(1));
    const other = drive(script.engine, { problem: { ...more, vehicles: baseline(more).length } });
    await other.handle.result;
    expect(other.answers.map(({ routes }) => routes)).toEqual([baseline(more)]);
    expect(script.calls[0].options.start!.routes).toEqual(baseline(more));
  });

  it('is made a slice at a time, so that the page can stop the run meanwhile', async () => {
    const problem = randomProblem(xtwRules, (simple, better) => better < simple && better > 3);
    const script = scriptedEngine();
    // A slow device: every look at the clock is five milliseconds after the last one.
    const handle = createDrive({ engine: () => script.engine, now: () => (clock += 5) })(
      { problem, timeLimitMs: 10_000 },
      // Something else the page has to do. It gets its turn before the better plan is ready.
      { onAnswer: () => setImmediate(() => handle.stop()) }
    );
    const outcome = await handle.result;
    expect(outcome).toMatchObject({ status: 'stopped', steps: 0 });
    expect(outcome.answer?.routes).toEqual(baseline(problem));
    await wait();
    expect(script.calls).toEqual([]);
  });

  it('is not waited for longer than half of the budget', async () => {
    const problem = randomProblem(xtwRules, (simple, better) => better < simple && better > 3);
    const script = scriptedEngine();
    const answers: DriveAnswer[] = [];
    const handle = createDrive({ engine: () => script.engine, now: () => (clock += 5) })(
      { problem, timeLimitMs: 400 },
      { onAnswer: (answer) => answers.push(answer) }
    );
    await vi.waitFor(() => expect(script.calls).toHaveLength(1));
    expect(answers.map(({ routes }) => routes)).toEqual([baseline(problem)]);
    for (const route of script.calls[0].options.start!.routes) expect(baseline(problem)).toContainEqual(route);
    handle.stop();
  });
});

describe('where distance alone counts', () => {
  it('searches once, with all the vehicles there are', async () => {
    const script = scriptedEngine(upTo(1));
    const heard = drive(script.engine, { problem: easy(tenthsRules, 12) });
    await heard.handle.result;
    expect(phases(heard)).toEqual(['loading', 'start', 'distance']);
    expect(script.calls).toHaveLength(1);
    expect(script.calls[0].problem).toMatchObject({ vehicles: 12, search: 'distance', vehicleFixedCost: 0 });
    expect(script.calls[0].options.timeLimitMs).toBe(10_000);
  });

  it('first comes down to the vehicles there are when the start needs more', async () => {
    const free = randomProblem(tenthsRules, (simple, better) => better < simple && better > 3);
    const first = inserted(free);
    const problem: Problem = { ...free, vehicles: first.length - 2 };
    const script = scriptedEngine();
    const heard = drive(script.engine, { problem });
    await wait();
    expect(heard.answers).toEqual([]);
    expect(phases(heard)).toEqual(['loading', 'start', 'routes']);
    expect(script.calls[0].problem.vehicles).toBe(first.length - 1);
    // Without an answer the first search may have the whole budget: a quarter of it per try.
    expect(script.calls[0].options.timeLimitMs).toBe(2500);
    // A plan of one vehicle too many keeps every other rule: it is the next start, but no answer.
    script.calls[0].best([...first.slice(2), first.slice(0, 2).flat()]);
    script.calls[0].finish();
    await wait();
    expect(heard.answers).toEqual([]);
    expect(script.calls[1].problem.vehicles).toBe(first.length - 2);
    heard.handle.stop();
    expect((await heard.handle.result).answer).toBeNull();
  });

  it('gives the engine a fleet that is large enough when the rules know no limit', async () => {
    const free = easy(tenthsRules, 12);
    const script = scriptedEngine(upTo(1));
    await drive(script.engine, { problem: { ...free, vehicles: null }, start: cut(30) }).handle.result;
    await drive(script.engine, { problem: { ...free, vehicles: null } }).handle.result;
    expect(script.calls.map(({ problem }) => problem.vehicles)).toEqual([30, 6]);
  });
});

describe('a start that is given', () => {
  it('is what the run works on, also when the baseline is better', async () => {
    const script = scriptedEngine(upTo(9));
    const start = [...cut(9), []];
    const heard = drive(script.engine, { problem: easy(), start });
    await heard.handle.result;
    expect(heard.answers[0].routes).toEqual(cut(9));
    // The run has a copy: what the caller does with the start afterwards is the caller's business.
    start[0].length = 0;
    expect(heard.answers[0].routes).toEqual(cut(9));
  });

  it.each([
    ['somebody is missing', cut(4).slice(1)],
    ['somebody is visited twice', [...cut(4), [1]]],
    ['a vehicle carries too much', cut(2)],
    ['an entry is no customer', [...cut(4), [31]]],
    ['nothing is in it', []],
  ])('is left aside when %s, and the outcome says so', async (_, start) => {
    const script = scriptedEngine(upTo(3));
    const heard = drive(script.engine, { problem: easy(), start });
    const outcome = await heard.handle.result;
    expect(outcome.startRefused).toBe(true);
    expect(heard.answers[0].routes).toEqual(baseline(easy()));
    expect(outcome.status).toBe('finished');
  });
});

describe('an answer', () => {
  it('is handed over only when it is better by the rules of the set', async () => {
    const problem = easy();
    const script = scriptedEngine();
    const heard = drive(script.engine, { problem, start: cut(3) });
    await wait();
    const [call] = script.calls;
    const [first, second, third] = cut(3);
    const longer = [[...first].reverse(), [...second.slice(1), second[0]], third];
    call.best(longer);
    call.best(cut(3));
    expect(heard.answers).toHaveLength(1);
    // Each route out along one half of its customers and back along the other: the same length, which is no better.
    call.best([first, second, [...third].reverse()]);
    expect(heard.answers).toHaveLength(1);
    // Nobody left out, but too much on one vehicle; the engine would say so in its hard level.
    call.best([[...first, ...second], third], { hard: -10 });
    expect(heard.answers).toHaveLength(1);
    heard.handle.stop();
  });

  it('is counted by the checker, and belongs to whoever hears of it', async () => {
    const instance = parseInstance(writeXtw(randomSample('drive/count', 30)));
    const problem = buildProblem(instance, xtwRules);
    const script = scriptedEngine();
    const first: number[][] = [];
    const handle = createDrive({ engine: () => script.engine, now: () => clock })(
      { problem, timeLimitMs: 10_000, start: baseline(problem) },
      {
        onAnswer: ({ routes, distance }) => {
          const checked = check(instance, xtwRules, routes);
          expect(checked).toMatchObject({ feasible: true, distance, emptyRoutes: 0 });
          first.push(...routes.splice(0)); // the page takes it apart
        },
      }
    );
    await wait();
    expect(first).toEqual(baseline(problem));
    for (const route of script.calls[0].options.start!.routes) expect(first).toContainEqual(route);
    handle.stop();
    expect((await handle.result).answer?.routes).toEqual(first);
  });

  it('that the engine calls sound and the checker does not ends the run with an error', async () => {
    const script = scriptedEngine((call) => {
      call.best(cut(2));
      call.finish();
    });
    const heard = drive(script.engine, { problem: easy(), start: cut(3) });
    const outcome = await heard.handle.result;
    expect(outcome.status).toBe('error');
    expect(outcome.error?.message).toMatch(/checker/);
    expect(outcome.answer?.routes).toEqual(cut(3));
  });
});

describe('stopping', () => {
  const moments: [string, (script: ReturnType<typeof scriptedEngine>) => Promise<void>, number | null][] = [
    ['while the module loads', () => Promise.resolve(), null],
    ['in the first search, before its first plan', wait, 8],
    [
      'in the first search, with a plan that is late',
      async (script) => {
        await wait();
        script.calls[0].best(cut(7), { medium: -3 });
        script.calls[0].progress(50);
      },
      8,
    ],
    [
      'in the second search',
      async (script) => {
        await wait();
        script.calls[0].best(cut(7));
        script.calls[0].finish(70);
        await wait();
        script.calls[1].best(cut(6), { medium: -1 });
        clock = 6000; // no time left for fewer routes
        script.calls[1].finish(30);
        await wait();
        expect(script.calls[2].problem.search).toBe('distance');
      },
      7,
    ],
  ];

  it.each(moments)('ends the run at once %s', async (name, until, routes) => {
    const script = scriptedEngine();
    script.holdLoads = name === 'while the module loads';
    const heard = drive(script.engine, { problem: easy(), start: cut(8) });
    await until(script);
    clock += 777;
    heard.handle.stop();
    heard.handle.stop();
    const said = [heard.answers.length, heard.progress.length];
    const outcome = await heard.handle.result;
    expect(outcome).toMatchObject({ status: 'stopped', elapsedMs: routes === null ? 0 : clock });
    expect(outcome.answer?.routes.length ?? null).toBe(routes);
    // Nothing goes on: no solve is left, none begins, and nobody hears another word.
    script.loads.forEach(({ resolve }) => resolve());
    await wait();
    const asked = script.calls.length;
    const last = script.calls.at(-1);
    expect(script.calls.every(({ over }) => over)).toBe(true);
    if (last) expect(last.cancelled).toBe(true);
    last?.best(cut(3));
    last?.progress(1000);
    await wait();
    expect(script.calls).toHaveLength(asked);
    expect([heard.answers.length, heard.progress.length]).toEqual(said);
  });

  it.each(['loading', 'start', 'routes', 'distance'] as const)('works from inside a callback: %s', async (at) => {
    const script = scriptedEngine(upTo(6));
    const stopAt = ({ phase }: { phase: string }): void => {
      if (phase === at) handle.stop();
    };
    const handle = createDrive({ engine: () => script.engine, now: () => clock })(
      { problem: easy(), start: cut(8), timeLimitMs: 1000 },
      { onProgress: stopAt, onAnswer: stopAt }
    );
    expect((await handle.result).status).toBe('stopped');
    const asked = script.calls.length;
    expect(script.calls.every(({ over }) => over)).toBe(true);
    await wait();
    expect(script.calls).toHaveLength(asked);
  });

  it('changes nothing after the end', async () => {
    const script = scriptedEngine(upTo(3));
    const heard = drive(script.engine, { problem: easy(), start: cut(3) });
    const outcome = await heard.handle.result;
    heard.handle.stop();
    expect(await heard.handle.result).toBe(outcome);
    expect(outcome.status).toBe('finished');
  });
});

describe('what goes wrong', () => {
  it('is a module that does not load: no answer is handed over, not even the start', async () => {
    const script = scriptedEngine();
    script.holdLoads = true;
    const heard = drive(script.engine, { problem: easy() });
    await wait();
    const problem = new EngineError('the server answered 404', 'unavailable');
    script.loads[0].reject(problem);
    const outcome = await heard.handle.result;
    expect(outcome).toEqual({ status: 'error', answer: null, steps: 0, elapsedMs: 0, error: problem });
    expect(heard.answers).toEqual([]);
  });

  it('is an instance beyond the range of the engine: refused before anything is loaded', async () => {
    const nodes = Array.from({ length: 2001 }, (_, i) => ({
      x: i % 2 === 0 ? -1_000_000 : 1_000_000,
      y: i,
      demand: i === 0 ? 0 : 1,
      ready: 0,
      due: 100_000_000,
      service: 0,
    }));
    const text = writeXtw({ name: 'FAR', capacity: 100, vehicles: null, nodes });
    const script = scriptedEngine();
    script.holdLoads = true;
    const heard = drive(script.engine, { problem: buildProblem(parseInstance(text), xtwRules) });
    const outcome = await heard.handle.result;
    expect(outcome.status).toBe('error');
    expect(outcome.error).toBeInstanceOf(LabError);
    expect((outcome.error as LabError).code).toBe('engine-range');
    expect(script.loads).toHaveLength(0);
  });

  it('is an engine that dies on the way: the best answer stays', async () => {
    for (const dead of [0, 1, 2]) {
      const problem = new EngineError("The engine's worker stopped", 'unavailable');
      const script = scriptedEngine((call) => {
        if (script.calls.length > dead) call.fail(problem);
        else upTo(7)(call);
      });
      const heard = drive(script.engine, { problem: easy(), start: cut(8) });
      const outcome = await heard.handle.result;
      expect(outcome).toMatchObject({ status: 'error', error: problem });
      expect(outcome.answer).toEqual(heard.answers.at(-1));
      expect(outcome.answer?.routes).toHaveLength(dead === 0 ? 8 : 7);
      expect(script.calls).toHaveLength(dead + 1);
    }
  });

  it("is the page's own callback: the run ends with its error and leaves nothing running", async () => {
    for (const phase of ['loading', 'start', 'routes', 'distance']) {
      const script = scriptedEngine(upTo(6));
      const problem = new Error(`the page fell over in "${phase}"`);
      const outcome = await createDrive({ engine: () => script.engine, now: () => clock })(
        { problem: easy(), start: cut(8), timeLimitMs: 1000 },
        {
          onProgress(event) {
            if (event.phase === phase) throw problem;
          },
        }
      ).result;
      expect(outcome).toMatchObject({ status: 'error', error: problem });
      expect(script.calls.every(({ over }) => over)).toBe(true);
    }
  });
});

describe('an instance with numbers too large to count lateness in', () => {
  it('comes down with every rule kept, and stops each solve at its first complete plan', async () => {
    const script = scriptedEngine((call) => {
      if (call.problem.lateUnitsPerLeftOut !== undefined) return call.fail(new EngineError('too large', 'refused'));
      if (call.problem.search === 'distance') {
        call.best(call.options.start!.routes);
        return call.finish();
      }
      if (call.problem.vehicles < 6) {
        call.best(cut(5).slice(1), { medium: -6 });
        clock += 6000;
        return call.finish();
      }
      call.best(cut(call.problem.vehicles).slice(1), { medium: -5 });
      call.best(cut(call.problem.vehicles));
      return undefined;
    });
    const heard = drive(script.engine, { problem: easy(), start: cut(8) });
    const outcome = await heard.handle.result;
    // The first solve is refused, and nobody asks for lateness again.
    expect(script.calls.map(({ problem }) => problem.vehicles)).toEqual([7, 7, 6, 5, 6]);
    expect(script.calls.filter(({ problem }) => problem.lateUnitsPerLeftOut !== undefined)).toHaveLength(1);
    expect(script.calls.map(({ cancelled }) => cancelled)).toEqual([false, true, true, false, false]);
    expect(outcome).toMatchObject({ status: 'finished' });
    expect(outcome.answer?.routes).toHaveLength(6);
  });

  it('is not what every refusal means', async () => {
    const problem = new EngineError('problem.due[3] is -1', 'refused');
    const script = scriptedEngine((call) => call.fail(problem));
    const outcome = await drive(script.engine, { problem: easy(), start: cut(8) }).handle.result;
    expect(outcome).toMatchObject({ status: 'error', error: problem });
    expect(script.calls).toHaveLength(2);
  });
});

describe('progress', () => {
  it('is told about ten times a second while the engine is silent, and never after the end', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const script = scriptedEngine();
    const heard = drive(script.engine, { problem: easy(), start: cut(8) });
    await wait();
    const before = heard.progress.length;
    for (let k = 1; k <= 20; k++) {
      clock = k * 100;
      vi.advanceTimersByTime(100);
    }
    const told = heard.progress.slice(before);
    expect(told).toHaveLength(20);
    expect(told.map(({ elapsedMs }) => elapsedMs)).toEqual(Array.from({ length: 20 }, (_, k) => (k + 1) * 100));
    expect(told.every(({ phase, aim }) => phase === 'routes' && aim === 7)).toBe(true);

    // The engine reports by itself: the timer stays out of its way.
    for (let k = 1; k <= 20; k++) {
      clock = 2000 + k * 100;
      script.calls[0].progress(k * 10);
      vi.advanceTimersByTime(100);
    }
    expect(heard.progress.slice(before + 20)).toHaveLength(20);
    expect(heard.progress.at(-1)).toEqual({ phase: 'routes', steps: 200, elapsedMs: 4000, aim: 7 });

    heard.handle.stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(heard.progress).toHaveLength(before + 40);
  });

  it('adds up the steps of all solves', async () => {
    const script = scriptedEngine();
    const heard = drive(script.engine, { problem: easy(), start: cut(8) });
    await wait();
    script.calls[0].progress(40);
    script.calls[0].best(cut(7));
    script.calls[0].finish(55);
    await wait();
    script.calls[1].progress(10);
    expect(heard.progress.map(({ steps }) => steps)).toEqual([0, 0, 0, 40, 55, 65]);
    heard.handle.stop();
    expect((await heard.handle.result).steps).toBe(65);
  });
});
