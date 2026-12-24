// The runner with a made-up sandbox and a made-up clock: `result` resolves in every case, with an outcome of the right
// shape, and a sandbox that lies, falls silent or does not obey is removed. The real sandbox runs in /code-check/.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildProblem, parseInstance, xtwRules } from '../index.ts';
import { randomSample, writeXtw } from '../testing/samples.ts';
import { HINTS } from './hints.ts';
import { LIMITS, maxCells } from './limits.ts';
import type { FromSandbox } from './messages.ts';
import { createCodeRunner } from './runner.ts';
import type { CodeEvents, CodeHandle, CodeOutcome, CodeRequest } from './types.ts';

/** A sandbox as the runner sees it. The test speaks for it. */
class Box {
  readonly sent: Record<string, unknown>[] = [];
  removed = false;
  ready: Promise<void> = Promise.resolve();

  constructor(
    readonly say: (message: FromSandbox) => void,
    readonly garble: () => void
  ) {}

  send(message: Record<string, unknown>): void {
    this.sent.push(message);
  }
  remove(): void {
    this.removed = true;
  }
  /** The token of the run it was given last. */
  get run(): string {
    return this.sent.findLast(({ type }) => type === 'run')?.run as string;
  }
}

const boxes: Box[] = [];
let nextReady: Promise<void> = Promise.resolve();
const download = vi.fn();

vi.mock('./frame.ts', () => ({
  openSandbox(say: (message: FromSandbox) => void, garble: () => void) {
    const box = new Box(say, garble);
    box.ready = nextReady;
    box.ready.catch(() => {});
    boxes.push(box);
    return box;
  },
}));
vi.mock('./python-files.ts', () => ({ pythonFiles: (onProgress: (share: number) => void) => download(onProgress) }));

const problem = buildProblem(parseInstance(writeXtw(randomSample('runner', 6))), xtwRules);
const request: CodeRequest = { language: 'javascript', source: 'the program', problem, timeLimitMs: 1_000 };

/** Lets promises run their course; the clock stands still. */
const settled = async (): Promise<void> => void (await vi.advanceTimersByTimeAsync(0));

const box = (): Box => boxes.at(-1) as Box;
const routes = (...cells: number[]): Int32Array => Int32Array.from(cells);
const end = (run: string, more: Partial<Extract<FromSandbox, { type: 'end' }>> = {}): FromSandbox => ({
  type: 'end',
  run,
  status: 'finished',
  data: routes(1, 1),
  elapsedMs: 0,
  reports: 0,
  error: null,
  ...more,
});

/** The outcome, as soon as there is one. */
function follow(handle: CodeHandle): { outcome: CodeOutcome | null } {
  const seen: { outcome: CodeOutcome | null } = { outcome: null };
  void handle.result.then((outcome) => (seen.outcome = outcome));
  return seen;
}

/** A run that has been handed to the sandbox and has begun there. */
async function begun(runner = createCodeRunner(), events?: CodeEvents, more: Partial<CodeRequest> = {}) {
  const handle = runner.run({ ...request, ...more }, events);
  const seen = follow(handle);
  await settled();
  const mine = box();
  const run = mine.run;
  mine.say({ type: 'running', run });
  return { runner, handle, seen, box: mine, run };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  vi.stubGlobal('reportError', vi.fn());
  boxes.length = 0;
  nextReady = Promise.resolve();
  download.mockReset().mockResolvedValue({ files: { wasm: new ArrayBuffer(8) }, lock: {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a run', () => {
  it('goes from the request to the outcome', async () => {
    const onPhase = vi.fn();
    const onReport = vi.fn();
    const onLog = vi.fn();
    const { box, run, seen } = await begun(undefined, { onPhase, onReport, onLog }, { seed: 3, start: [[2], []] });
    expect(run).toMatch(/^[0-9a-f]{32}$/);
    expect(box.sent.at(-1)).toMatchObject({
      type: 'run',
      language: 'javascript',
      source: 'the program',
      seed: 3,
      start: routes(1, 2, 0),
      timeLimitMs: 1_000,
      limits: { ...LIMITS, maxCells: maxCells(6) },
    });
    vi.advanceTimersByTime(300);
    const line = { level: 'log' as const, text: 'a' };
    box.say({ type: 'news', run, report: { data: routes(2, 1, 2), elapsedMs: 250 }, reports: 4, lines: [line] });
    box.say(end(run, { data: routes(1, 1, 0), elapsedMs: 300, reports: 5 }));
    await settled();
    expect(seen.outcome).toEqual({ status: 'finished', routes: [[1], []], elapsedMs: 300, reports: 5 });
    expect(onPhase.mock.calls).toEqual([[{ name: 'running' }]]);
    expect(onReport.mock.calls).toEqual([[{ routes: [[1, 2]], elapsedMs: 250 }]]);
    expect(onLog.mock.calls).toEqual([[line]]);
  });

  it('ends with the last report when it was stopped or failed', async () => {
    for (const status of ['time-limit', 'stopped', 'error'] as const) {
      const { box, run, seen } = await begun();
      box.say({ type: 'news', run, report: { data: routes(1, 4), elapsedMs: 0 }, reports: 1, lines: [] });
      box.say(end(run, { status, data: null, reports: 1, error: status === 'error' ? { message: 'no' } : null }));
      await settled();
      expect(seen.outcome).toMatchObject({ status, routes: [[4]] });
      expect('error' in (seen.outcome as CodeOutcome)).toBe(status === 'error');
    }
  });

  it('keeps its answer to itself: what the page does with a report changes nothing', async () => {
    const onReport = (report: { routes: number[][] }): void => void report.routes[0].push(9);
    const { box, run, seen } = await begun(undefined, { onReport });
    box.say({ type: 'news', run, report: { data: routes(1, 4), elapsedMs: 0 }, reports: 1, lines: [] });
    box.say(end(run, { status: 'stopped', data: null }));
    await settled();
    expect(seen.outcome?.routes).toEqual([[4]]);
  });

  it('goes on when a listener of the page throws', async () => {
    const fail = (): never => {
      throw new Error('the page’s own');
    };
    const { box, run, seen } = await begun(undefined, { onPhase: fail, onReport: fail, onLog: fail });
    const lines = [{ level: 'log' as const, text: 'a' }];
    box.say({ type: 'news', run, report: { data: routes(1, 4), elapsedMs: 0 }, reports: 1, lines });
    box.say(end(run));
    await settled();
    expect(seen.outcome?.status).toBe('finished');
    expect(reportError).toHaveBeenCalledTimes(3);
  });

  it('believes no clock but its own', async () => {
    const onReport = vi.fn();
    const { box, run, seen } = await begun(undefined, { onReport });
    vi.advanceTimersByTime(100);
    box.say({ type: 'news', run, report: { data: routes(1, 4), elapsedMs: 1e8 }, reports: 1, lines: [] });
    box.say(end(run, { elapsedMs: 1e8 }));
    await settled();
    expect(onReport.mock.calls[0][0].elapsedMs).toBe(100);
    expect(seen.outcome?.elapsedMs).toBe(100);
  });

  it('is deaf to every other token, and after its end', async () => {
    const onReport = vi.fn();
    const { box, run, seen } = await begun(undefined, { onReport });
    const report = { data: routes(1, 4), elapsedMs: 0 };
    box.say({ type: 'news', run: 'another', report, reports: 1, lines: [] });
    box.say(end('another'));
    await settled();
    expect(seen.outcome).toBeNull();
    box.say(end(run));
    box.say({ type: 'news', run, report, reports: 1, lines: [] });
    box.say(end(run, { status: 'error', data: null, error: { message: 'late' } }));
    await settled();
    expect(seen.outcome?.status).toBe('finished');
    expect(onReport).not.toHaveBeenCalled();
    expect(box.removed).toBe(false);
  });

  it.each<[string, Partial<CodeRequest>, RegExp]>([
    ['a text without end', { source: 'x'.repeat(LIMITS.sourceChars + 1) }, /longer than 1,000,000 characters/],
    ['no time', { timeLimitMs: 0 }, /time limit cannot be 0 ms/],
    ['a time that is no number', { timeLimitMs: NaN }, /time limit cannot be NaN ms/],
    ['more than an hour', { timeLimitMs: LIMITS.longestMs + 1 }, /time limit cannot be/],
    ['a matrix that does not fit', { problem: { ...problem, matrix: new Int32Array(3) } }, /no full distance matrix/],
    ['a start that is no list of routes', { start: [[0.5]] }, /answer to start from is not a list of routes/],
  ])('is refused with %s, and never reaches the sandbox', async (_, more, message) => {
    const seen = follow(createCodeRunner().run({ ...request, ...more }));
    await settled();
    expect(seen.outcome).toMatchObject({ status: 'error', routes: null, elapsedMs: 0 });
    expect(seen.outcome?.error?.message).toMatch(message);
    expect(boxes).toHaveLength(0);
  });
});

describe('one program at a time', () => {
  it('stops the one before, and waits for its end', async () => {
    const first = await begun();
    const second = follow(first.runner.run({ ...request, source: 'the second' }));
    const third = follow(first.runner.run({ ...request, source: 'the third' }));
    await settled();
    // The second never started: it was stopped while it waited.
    expect(second.outcome).toEqual({ status: 'stopped', routes: null, elapsedMs: 0, reports: 0 });
    expect(first.box.sent.at(-1)).toEqual({ type: 'stop', run: first.run });
    first.box.say(end(first.run, { status: 'stopped', data: null }));
    await settled();
    expect(first.seen.outcome?.status).toBe('stopped');
    expect(first.box.sent.at(-1)).toMatchObject({ type: 'run', source: 'the third' });
    first.box.say(end(first.box.run));
    await settled();
    expect(third.outcome?.status).toBe('finished');
    expect(boxes).toHaveLength(1);
  });

  it('can be stopped at any moment, and more than once', async () => {
    const handle = createCodeRunner().run(request);
    const waiting = follow(handle);
    handle.stop();
    await settled();
    expect(waiting.outcome?.status).toBe('stopped');
    const { handle: running, seen, box, run } = await begun();
    running.stop();
    running.stop();
    expect(box.sent.filter(({ type }) => type === 'stop')).toHaveLength(1);
    box.say(end(run, { status: 'stopped', data: null }));
    running.stop();
    await settled();
    expect(seen.outcome?.status).toBe('stopped');
    expect(box.sent.filter(({ type }) => type === 'stop')).toHaveLength(1);
  });
});

describe('a sandbox that does not do its part', () => {
  it('is removed when it does not confirm a stop within a second', async () => {
    const { runner, handle, seen, box } = await begun();
    handle.stop();
    await vi.advanceTimersByTimeAsync(LIMITS.killMs - 1);
    expect(box.removed).toBe(false);
    await vi.advanceTimersByTimeAsync(50);
    expect(box.removed).toBe(true);
    expect(seen.outcome?.status).toBe('stopped');
    // The next program gets a new one.
    await begun(runner);
    expect(boxes).toHaveLength(2);
  });

  it('is removed when it lets a program run on beyond its limit', async () => {
    const { seen, box, run } = await begun();
    box.say({ type: 'news', run, report: { data: routes(1, 4), elapsedMs: 0 }, reports: 1, lines: [] });
    await vi.advanceTimersByTimeAsync(1_000 + LIMITS.graceMs + LIMITS.killMs + 50);
    expect(box.removed).toBe(true);
    expect(seen.outcome).toMatchObject({ status: 'time-limit', routes: [[4]], reports: 1 });
  });

  it('is removed when it falls silent, which is what running out of memory looks like', async () => {
    const { seen, box, run } = await begun(undefined, undefined, { timeLimitMs: 60_000 });
    for (let second = 0; second < 5; second++) {
      await vi.advanceTimersByTimeAsync(1_000);
      box.say({ type: 'alive', run });
    }
    await vi.advanceTimersByTimeAsync(LIMITS.silenceMs - 1_000);
    expect(box.removed).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(box.removed).toBe(true);
    expect(seen.outcome).toMatchObject({ status: 'error', error: { hint: HINTS.crashed } });
  });

  it('is not blamed for a page that was asleep', async () => {
    const { seen, box, run } = await begun(undefined, undefined, { timeLimitMs: 3_000_000 });
    // A closed laptop: no timer runs, and the clock is ten minutes further when they run again.
    vi.spyOn(performance, 'now').mockReturnValue(600_000);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(box.removed).toBe(false);
    box.say(end(run));
    await settled();
    expect(seen.outcome?.status).toBe('finished');
  });

  it('is removed when it says something that is no message', async () => {
    const { runner, seen, box } = await begun();
    box.garble();
    await settled();
    expect(box.removed).toBe(true);
    expect(seen.outcome).toMatchObject({ status: 'error', error: { message: expect.stringMatching(/unexpected/) } });
    await begun(runner);
    expect(boxes).toHaveLength(2);
  });

  it('is removed when its answer cannot be read', async () => {
    for (const data of [routes(5, 1), new Int32Array(maxCells(6) + 1)]) {
      const { seen, box, run } = await begun();
      box.say(end(run, { data }));
      await settled();
      expect(box.removed).toBe(true);
      expect(seen.outcome).toMatchObject({ status: 'error', routes: null });
    }
  });

  it.each(['javascript', 'python'] as const)(
    'is given up when it does not start, and tried again (%s)',
    async (language) => {
      nextReady = Promise.reject(new Error('blocked'));
      nextReady.catch(() => {});
      const runner = createCodeRunner();
      const seen = follow(runner.run({ ...request, language }));
      await settled();
      const what = language === 'python' ? 'Python' : 'the sandbox';
      expect(seen.outcome).toMatchObject({
        status: 'error',
        error: { message: `${what} could not be loaded: blocked`, hint: HINTS['not-loaded'] },
      });
      expect(box().removed).toBe(true);

      nextReady = Promise.resolve();
      const next = follow(runner.run({ ...request, language }));
      await settled();
      expect(boxes).toHaveLength(2);
      box().say({ type: 'prepared' });
      await settled();
      box().say(end(box().run));
      await settled();
      expect(next.outcome?.status).toBe('finished');
    }
  );
});

describe('Python', () => {
  const python: Partial<CodeRequest> = { language: 'python' };

  it('is loaded once, before the first program, and the page can follow it', async () => {
    let show: (share: number) => void = () => {};
    let arrive: (files: unknown) => void = () => {};
    download.mockImplementation((onProgress) => {
      show = onProgress;
      return new Promise((resolve) => (arrive = resolve));
    });
    const runner = createCodeRunner();
    const early: (number | null)[] = [];
    void runner.preload('python', (progress) => early.push(progress));
    const phases: unknown[] = [];
    const seen = follow(runner.run({ ...request, ...python }, { onPhase: (phase) => phases.push(phase) }));
    await settled();
    show(0.5);
    show(1);
    const files = { wasm: new ArrayBuffer(8), asm: new ArrayBuffer(8) };
    arrive({ files, lock: {} });
    await settled();
    expect(box().sent).toEqual([{ type: 'python', files, lock: {} }]);
    box().say({ type: 'prepared' });
    await settled();
    box().say({ type: 'running', run: box().run });
    box().say(end(box().run));
    await settled();
    expect(seen.outcome?.status).toBe('finished');
    expect(early).toEqual([0, 0.5, 1, null]);
    const loading = (progress: number | null): unknown => ({ name: 'loading', progress });
    expect(phases).toEqual([loading(0), loading(0.5), loading(1), loading(null), { name: 'running' }]);

    const again = vi.fn();
    const next = follow(runner.run({ ...request, ...python }, { onPhase: again }));
    await settled();
    box().say(end(box().run));
    await settled();
    expect(next.outcome?.status).toBe('finished');
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('that cannot be loaded is an error with a hint, and is tried again by the next run', async () => {
    download.mockRejectedValueOnce(new Error('pyodide.asm.wasm: HTTP 404'));
    const runner = createCodeRunner();
    const failed = follow(runner.run({ ...request, ...python }));
    await settled();
    expect(failed.outcome).toEqual({
      status: 'error',
      routes: null,
      elapsedMs: 0,
      reports: 0,
      error: {
        message: 'Python could not be loaded: pyodide.asm.wasm: HTTP 404',
        hint: HINTS['not-loaded'],
      },
    });
    const refused = follow(runner.run({ ...request, ...python }));
    await settled();
    box().say({ type: 'unprepared', message: 'no memory' });
    await settled();
    expect(refused.outcome?.error?.message).toBe('Python could not be loaded: no memory');
    const fine = follow(runner.run({ ...request, ...python }));
    await settled();
    box().say({ type: 'prepared' });
    await settled();
    box().say(end(box().run));
    await settled();
    expect(fine.outcome?.status).toBe('finished');
  });

  it('is loaded anew into a new sandbox, for the run that was waiting for it', async () => {
    const { runner, handle, box: first } = await begun();
    const seen = follow(runner.run({ ...request, ...python }));
    await vi.advanceTimersByTimeAsync(LIMITS.killMs + 50);
    // The first program was killed with its sandbox.
    expect(first.removed).toBe(true);
    expect((await handle.result).status).toBe('stopped');
    expect(boxes).toHaveLength(2);
    box().say({ type: 'prepared' });
    await settled();
    box().say(end(box().run));
    await settled();
    expect(seen.outcome?.status).toBe('finished');
  });

  it('never makes preload fail', async () => {
    download.mockRejectedValue(new Error('no'));
    await expect(createCodeRunner().preload('python')).resolves.toBeUndefined();
  });
});

describe('a runner that is disposed of', () => {
  it('ends its run, removes the frame, and can still be used', async () => {
    const { runner, seen, box: first } = await begun();
    const waiting = follow(runner.run(request));
    runner.dispose();
    runner.dispose();
    await settled();
    expect(first.removed).toBe(true);
    expect(seen.outcome?.status).toBe('stopped');
    expect(waiting.outcome?.status).toBe('stopped');
    expect(boxes).toHaveLength(1);
    const { box: second, run, seen: again } = await begun(runner);
    second.say(end(run));
    await settled();
    expect(again.outcome?.status).toBe('finished');
    expect(boxes).toHaveLength(2);
  });
});
