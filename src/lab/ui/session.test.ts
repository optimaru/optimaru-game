import { beforeEach, describe, expect, it } from 'vitest';
import { LabError, baseline, buildProblem, check, formatSolution, parseInstance, xtwRules } from '@/lab';
import type { Problem } from '@/lab';
import type { DriveEngine, DriveEvents, DriveOutcome, DriveRequest } from '../drive/types.ts';
import type { CodeEvents, CodeOutcome, CodeRequest, CodeRunner } from '../run/types.ts';
import { randomSample, writeXtw } from '../testing/samples.ts';
import { isRunning, openSession } from './session';
import type { Answer, CodeRun, Session, SessionOptions } from './session';

const instance = parseInstance(writeXtw(randomSample('session', 12)));
const problem = buildProblem(instance, xtwRules);
const first = baseline(problem);
const matrix = problem.matrix;

/** Every customer on a route of their own: feasible, and worse than the baseline. */
const alone = Array.from({ length: instance.n }, (_, i) => [i + 1]);
/** The baseline's routes with the last two of them taken apart: between the two. */
const between = [...first.slice(0, -1), ...(first.at(-1) as number[]).map((customer) => [customer])];
/** The baseline with one customer left out. */
const broken = first.map((route, r) => (r === 0 ? route.slice(1) : route)).filter((route) => route.length > 0);

const distanceOf = (routes: number[][]): number => check(instance, xtwRules, routes, { matrix }).distance;

interface Drive {
  request: DriveRequest;
  events: DriveEvents;
  stopped: number;
  finish(outcome: Partial<DriveOutcome>): Promise<void>;
}

interface Code {
  request: CodeRequest;
  events: CodeEvents;
  stopped: number;
  finish(outcome: Partial<CodeOutcome>): Promise<void>;
}

let drives: Drive[] = [];
let codes: Code[] = [];
let frames: (() => void)[] = [];
let ticking: ((sinceMs: number) => void)[] = [];

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const nextFrame = (): void => {
  const due = frames;
  frames = [];
  for (const call of due) call();
};

const drive: DriveEngine = (request, events = {}) => {
  let resolve: (outcome: DriveOutcome) => void = () => {};
  const result = new Promise<DriveOutcome>((done) => (resolve = done));
  const handle: Drive = {
    request,
    events,
    stopped: 0,
    async finish(outcome) {
      resolve({ status: 'finished', answer: null, steps: 0, elapsedMs: 0, ...outcome });
      await settle();
    },
  };
  drives.push(handle);
  return {
    result,
    stop() {
      handle.stopped += 1;
      resolve({ status: 'stopped', answer: null, steps: 0, elapsedMs: 0 });
    },
  };
};

const runner: CodeRunner = {
  preload: async () => {},
  dispose: () => {},
  run(request, events = {}) {
    let resolve: (outcome: CodeOutcome) => void = () => {};
    const result = new Promise<CodeOutcome>((done) => (resolve = done));
    const handle: Code = {
      request,
      events,
      stopped: 0,
      async finish(outcome) {
        resolve({ status: 'finished', routes: null, elapsedMs: 0, reports: 0, ...outcome });
        await settle();
      },
    };
    codes.push(handle);
    return {
      result,
      stop() {
        handle.stopped += 1;
        resolve({ status: 'stopped', routes: null, elapsedMs: 0, reports: 0 });
      },
    };
  },
};

const open = (more: Partial<SessionOptions> = {}): Session =>
  openSession({
    instance,
    rules: xtwRules,
    problem,
    baseline: first,
    drive: async () => drive,
    runner: async () => runner,
    later(call) {
      frames.push(call);
      return () => (frames = frames.filter((each) => each !== call));
    },
    ticks(call) {
      ticking.push(call);
      return () => (ticking = ticking.filter((each) => each !== call));
    },
    ...more,
  });

const engineRun = { limitMs: 1000, seed: 1, start: null };
const codeRun: CodeRun = {
  limitMs: 1000,
  seed: 2,
  start: null,
  language: 'javascript',
  source: 'function solve() {}',
  program: 'mine',
};

const answers = (session: Session): readonly Answer[] => session.getState().answers;
const last = (session: Session): Answer => answers(session).at(-1) as Answer;

const report = (handle: Drive, routes: number[][], elapsedMs: number): void =>
  handle.events.onAnswer?.({ routes, distance: distanceOf(routes), elapsedMs, phase: 'distance' });

beforeEach(() => {
  drives = [];
  codes = [];
  frames = [];
  ticking = [];
});

describe('an open instance', () => {
  it('starts with the baseline, checked, and nothing on the map', () => {
    const state = open().getState();
    expect(state.answers).toHaveLength(1);
    expect(state.answers[0]).toMatchObject({ number: 0, source: { kind: 'baseline' }, state: 'done', valid: true });
    expect(state.answers[0]?.outcome).toEqual({ routes: first.length, distance: distanceOf(first) });
    expect(state).toMatchObject({ shown: null, recent: [], engineRun: null, codeRun: null });
  });

  it('follows a run of the engine from loading to its end', async () => {
    const session = open();
    session.runEngine({ ...engineRun, limitMs: 10_000, seed: 7 });
    const run = last(session);
    expect(run).toMatchObject({ number: 1, state: 'loading', routes: null, startedFrom: null });
    expect(run.source).toEqual({ kind: 'engine', limitMs: 10_000, seed: 7 });
    expect(session.getState()).toMatchObject({ recent: [run.id], engineRun: run.id });
    await settle();
    const [handle] = drives as [Drive];
    expect(handle.request).toEqual({ problem, timeLimitMs: 10_000, seed: 7 });

    handle.events.onProgress?.({ phase: 'routes', steps: 120, elapsedMs: 90, aim: 3 });
    report(handle, alone, 100);
    report(handle, between, 200);
    nextFrame();
    expect(last(session)).toMatchObject({ state: 'running', valid: true, foundMs: 200, elapsedMs: 200 });
    expect(last(session).engine).toMatchObject({ phase: 'routes', steps: 120, aim: 3 });
    expect(last(session).points.map(({ ms, routes }) => [ms, routes])).toEqual([
      [100, alone.length],
      [200, between.length],
    ]);

    await handle.finish({
      status: 'finished',
      answer: { routes: first, distance: distanceOf(first), elapsedMs: 9000, phase: 'distance' },
      steps: 5000,
      elapsedMs: 10_001,
    });
    expect(last(session)).toMatchObject({ state: 'done', elapsedMs: 10_001, foundMs: 9000, routes: first });
    expect(last(session).engine).toMatchObject({ steps: 5000, aim: null, error: null });
    expect(last(session).points).toHaveLength(3);
  });

  it('tells the page once a frame, however many answers come', async () => {
    const session = open();
    session.runEngine(engineRun);
    await settle();
    let told = 0;
    session.subscribe(() => (told += 1));
    const before = session.getState();
    for (let i = 0; i < 300; i++) report(drives[0] as Drive, i % 2 ? between : alone, i);
    expect(told).toBe(0);
    expect(session.getState()).toBe(before);
    expect(frames).toHaveLength(1);
    nextFrame();
    expect(told).toBe(1);
    expect(last(session).points).toHaveLength(300);
    // The answers that did not change keep their identity: React leaves their rows alone.
    expect(answers(session)[0]).toBe(before.answers[0]);
  });

  it('a route keeps its colour from answer to answer, and from the answer a run starts from', async () => {
    const session = open();
    const [base] = answers(session) as [Answer];
    expect(new Set(base.slots?.routes).size).toBe(first.length);
    session.runEngine({ ...engineRun, start: base.id });
    await settle();
    // The same routes in another order: the colours go with them.
    report(drives[0] as Drive, [...first].reverse(), 5);
    nextFrame();
    expect(last(session).slots?.routes).toEqual([...(base.slots?.routes ?? [])].reverse());
  });

  it('starts from any answer of the visit', async () => {
    const session = open();
    session.addSolution(formatSolution(between, xtwRules, distanceOf(between)), 'mine.sol');
    const file = last(session);
    session.runEngine({ ...engineRun, start: file.id });
    session.runCode({ ...codeRun, start: file.id });
    await settle();
    expect(drives[0]?.request.start).toEqual(between);
    expect(codes[0]?.request.start).toEqual(between);
    expect(last(session).startedFrom).toBe(file.number);
    await drives[0]?.finish({ startRefused: true });
    expect(answers(session).find((answer) => answer.engine)?.engine?.startRefused).toBe(true);
  });

  it('checks what a program says and keeps its best valid answer', async () => {
    const session = open();
    session.runCode(codeRun);
    await settle();
    const [handle] = codes as [Code];
    expect(handle.request).toMatchObject({ language: 'javascript', source: 'function solve() {}', seed: 2 });
    handle.events.onPhase?.({ name: 'loading', progress: 0.5 });
    nextFrame();
    expect(last(session).code?.loading).toBe(0.5);
    expect(ticking).toHaveLength(0);
    handle.events.onPhase?.({ name: 'running' });
    // The clock of a program that says nothing runs on the page's own time.
    ticking[0]?.(4);
    nextFrame();
    expect(last(session)).toMatchObject({ state: 'running', elapsedMs: 4, routes: null });
    // Only a broken answer so far: it is shown, and called broken.
    handle.events.onReport?.({ routes: broken, elapsedMs: 5 });
    nextFrame();
    expect(last(session)).toMatchObject({ state: 'running', valid: false, routes: broken, points: [] });
    handle.events.onReport?.({ routes: between, elapsedMs: 10 });
    handle.events.onReport?.({ routes: alone, elapsedMs: 20 });
    handle.events.onReport?.({ routes: broken, elapsedMs: 30 });
    handle.events.onLog?.({ level: 'log', text: 'hello' });
    nextFrame();
    expect(last(session)).toMatchObject({ valid: true, routes: between, foundMs: 10 });
    expect(last(session).code).toMatchObject({ checked: 4, broken: 2, fellBack: true });
    expect(last(session).code?.log).toEqual([{ level: 'log', text: 'hello' }]);
    await handle.finish({ routes: first, elapsedMs: 40 });
    expect(last(session)).toMatchObject({ state: 'done', valid: true, routes: first, foundMs: 40, elapsedMs: 40 });
    expect(last(session).code?.fellBack).toBe(false);
    expect(ticking).toHaveLength(0);
  });

  it('keeps the answer of a program that fails or runs out of time', async () => {
    const session = open();
    session.runCode(codeRun);
    await settle();
    codes[0]?.events.onReport?.({ routes: between, elapsedMs: 10 });
    await codes[0]?.finish({
      status: 'error',
      routes: between,
      elapsedMs: 11,
      error: { message: 'Error: no', line: 3 },
    });
    expect(last(session)).toMatchObject({ state: 'error', valid: true, routes: between, foundMs: 10 });
    expect(last(session).code).toMatchObject({ checked: 1, error: { message: 'Error: no', line: 3 } });
    session.runCode(codeRun);
    await settle();
    await codes[1]?.finish({ status: 'time-limit', elapsedMs: 1000 });
    expect(last(session)).toMatchObject({ state: 'time-limit', routes: null });
  });

  it('runs both at once, and one after the other of the same kind', async () => {
    const session = open();
    session.race(engineRun, codeRun);
    await settle();
    const { recent, engineRun: engine, codeRun: code } = session.getState();
    expect(recent).toEqual([engine, code]);
    expect(answers(session).filter(isRunning)).toHaveLength(2);
    report(drives[0] as Drive, between, 5);
    session.runEngine(engineRun);
    await settle();
    expect(drives[0]?.stopped).toBe(1);
    // The program goes on, and the map shows it beside the new run.
    expect(codes[0]?.stopped).toBe(0);
    expect(session.getState().recent).toEqual([session.getState().engineRun, code]);
    expect(answers(session).find((answer) => answer.id === engine)).toMatchObject({ state: 'stopped', valid: true });
  });

  it('a run that was stopped before its first answer leaves nothing behind', async () => {
    const session = open();
    session.runEngine(engineRun);
    // Before the driver is even there ...
    session.stop('engine');
    expect(answers(session)).toHaveLength(1);
    await settle();
    expect(drives).toHaveLength(0);
    // ... and after it has begun.
    session.runEngine(engineRun);
    await settle();
    session.stop();
    await settle();
    expect(drives[0]?.stopped).toBe(1);
    expect(answers(session)).toHaveLength(1);
    expect(session.getState()).toMatchObject({ recent: [], engineRun: null });
  });

  it('says why an engine or a runner could not be had', async () => {
    const session = open({
      drive: () => Promise.reject(new Error('offline')),
      runner: async () => {
        throw new Error('no frame');
      },
    });
    session.runEngine(engineRun);
    session.runCode(codeRun);
    await settle();
    expect(answers(session).map((answer) => answer.state)).toEqual(['done', 'error', 'error']);
    expect(answers(session)[1]?.engine?.error?.message).toBe('offline');
    expect(answers(session)[2]?.code).toMatchObject({ failed: { message: 'no frame' }, error: null });
  });

  it('a driver that throws is an error of the run, not of the page', async () => {
    const session = open({
      drive: async () => () => {
        throw new LabError('engine-range', 'too big', { what: 'cost', value: 1, max: 0 });
      },
    });
    session.runEngine(engineRun);
    await settle();
    expect(last(session).state).toBe('error');
    expect(last(session).engine?.error).toBeInstanceOf(LabError);
  });

  it('checks a solution file: labels, cost and violations', () => {
    const session = open();
    const text = `Route #5: ${(broken[0] as number[]).join(' ')}\n${broken
      .slice(1)
      .map((route, r) => `Route #${r + 6}: ${route.join(' ')}`)
      .join('\n')}\nCost 1\n`;
    const answer = session.addSolution(text, 'mine.sol');
    expect(answer).toMatchObject({ number: 1, valid: false, source: { kind: 'file', name: 'mine.sol' } });
    expect(answer.file?.labels[0]).toBe(5);
    expect(answer.file?.agreement).toEqual({ status: 'differs', stated: 1 });
    expect(session.report(answer)?.violations.map(({ code }) => code)).toEqual(['customer-missing']);
    expect(session.getState().recent).toEqual([answer.id]);
    expect(() => session.addSolution('hello', '')).toThrow(LabError);
    expect(answers(session)).toHaveLength(2);
  });

  it('shows what is asked for, and what happens next when nothing is', async () => {
    const session = open();
    const file = session.addSolution(formatSolution(between, xtwRules, 0), '');
    session.show(file.id);
    expect(session.getState().shown).toBe(file.id);
    session.show('nonsense');
    expect(session.getState().shown).toBeNull();
    session.show(file.id);
    session.runEngine(engineRun);
    expect(session.getState().shown).toBeNull();
    // A file that arrives while a run goes on is looked at; the run stays where it was.
    const second = session.addSolution(formatSolution(alone, xtwRules, 0), '');
    expect(session.getState()).toMatchObject({ shown: second.id, recent: [session.getState().engineRun] });
  });

  it('takes answers off the board, but not the baseline', async () => {
    const session = open();
    session.remove(answers(session)[0]?.id as string);
    expect(answers(session)).toHaveLength(1);
    session.runEngine(engineRun);
    await settle();
    report(drives[0] as Drive, between, 5);
    session.show(last(session).id);
    session.remove(last(session).id);
    expect(drives[0]?.stopped).toBe(1);
    expect(answers(session)).toHaveLength(1);
    expect(session.getState()).toMatchObject({ shown: null, recent: [], engineRun: null });
    await settle();
    expect(answers(session)).toHaveLength(1);
  });

  it('closes: runs end, their answers are kept for the next look', async () => {
    const session = open();
    session.race(engineRun, codeRun);
    await settle();
    report(drives[0] as Drive, first, 5);
    let told = 0;
    session.subscribe(() => (told += 1));
    session.close();
    expect(drives[0]?.stopped).toBe(1);
    expect(codes[0]?.stopped).toBe(1);
    const kept = answers(session);
    expect(kept.map((answer) => [answer.source.kind, answer.state])).toEqual([
      ['baseline', 'done'],
      ['engine', 'stopped'],
    ]);
    await settle();
    expect(told).toBe(0);

    const again = open({ kept });
    expect(answers(again)).toEqual(kept);
    expect(again.getState().recent).toEqual([kept[1]?.id]);
    again.runEngine(engineRun);
    expect(last(again).number).toBe(2);
    expect(new Set(answers(again).map((answer) => answer.id)).size).toBe(3);
  });

  it('an instance without a matrix can check solutions and runs nothing', () => {
    const session = open({ problem: null, baseline: null });
    expect(answers(session)).toEqual([]);
    session.runEngine(engineRun);
    session.runCode(codeRun);
    expect(answers(session)).toEqual([]);
    expect(session.addSolution(formatSolution(first, xtwRules, 0), '').outcome?.distance).toBe(distanceOf(first));
  });
});

// The problem is what the runner and the driver get: the same object, so nothing is copied before it is posted.
it('hands over the problem itself', async () => {
  const session = open();
  session.race(engineRun, codeRun);
  await settle();
  const given: Problem[] = [drives[0]?.request.problem as Problem, codes[0]?.request.problem as Problem];
  for (const each of given) expect(each).toBe(problem);
});
