// The supervisor (sandbox/supervisor.js) with made-up workers and a made-up clock: what a program's worker may say, how
// much of it is passed on, and when the worker is killed. The real thing runs in /code-check/.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HINTS } from './hints.ts';
import { LIMITS } from './limits.ts';
import { readMessage } from './messages.ts';
import type { End, FromSandbox, News } from './messages.ts';
import script from './sandbox/supervisor.js?raw';

/** A worker as the supervisor sees it. The test speaks for it. */
class ProgramWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: Record<string, unknown>) => void) | null = null;
  readonly heard: Record<string, unknown>[] = [];
  killed = false;

  postMessage(message: Record<string, unknown>): void {
    this.heard.push(message);
  }
  terminate(): void {
    this.killed = true;
  }
  say(data: unknown): void {
    if (!this.killed) this.onmessage?.({ data });
  }
  ready(): Promise<void> {
    this.say({ type: 'ready' });
    return settled();
  }
  /** The run this worker got, if it got one. */
  get program(): unknown {
    return this.heard.find(({ type }) => type === 'run')?.source;
  }
}

/** Lets promises run their course; the clock stands still. */
const settled = async (): Promise<void> => void (await vi.advanceTimersByTimeAsync(0));

function startSupervisor() {
  const workers: ProgramWorker[] = [];
  const said: FromSandbox[] = [];
  const self = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    postMessage(message: unknown): void {
      // Both sides of the wall must agree on the shapes: whatever the supervisor says, the page can read.
      const read = readMessage(structuredClone(message));
      if (read === null) throw new Error(`the page cannot read ${JSON.stringify(message)}`);
      said.push(read);
    },
  };
  const Worker = function () {
    const worker = new ProgramWorker();
    workers.push(worker);
    return worker;
  };
  const evaluate = new Function('self', 'Worker', 'URL', script) as (...platform: unknown[]) => void;
  evaluate(self, Worker, { createObjectURL: () => 'blob:program' });
  const tell = (message: Record<string, unknown>): void => self.onmessage?.({ data: message });
  tell({ type: 'setup', scripts: { program: '', python: '', bridge: '' }, limits: LIMITS });

  const news = (): News[] => said.filter((message) => message.type === 'news');
  return {
    workers,
    said,
    tell,
    news,
    lines: () => news().flatMap(({ lines }) => lines),
    end: () => said.find((message): message is End => message.type === 'end'),
    /** Starts a program and brings it to its first statement. */
    async run(source = 'program', timeLimitMs = 1_000): Promise<ProgramWorker> {
      tell({
        type: 'run',
        run: source,
        language: 'javascript',
        source,
        timeLimitMs,
        limits: { ...LIMITS, maxCells: 10 },
      });
      const worker = workers.find(({ killed, program }) => !killed && program === undefined) as ProgramWorker;
      await worker.ready();
      worker.say({ type: 'running' });
      return worker;
    },
  };
}

const routes = (...cells: number[]): Int32Array => Int32Array.from(cells);

beforeEach(
  () => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] })
);
afterEach(() => void vi.useRealTimers());

describe('the supervisor', () => {
  it('passes a flood of reports on in at most one message every flushMs, always with the latest', async () => {
    const { run, news, end } = startSupervisor();
    const worker = await run('flood', 60_000);
    let sent = 0;
    for (let time = 0; time < 1_000; time++) {
      for (let k = 0; k < 20; k++) worker.say({ type: 'report', data: routes(1, sent++) });
      vi.advanceTimersByTime(1);
      const latest = news().at(-1);
      // What the page has is never older than flushMs.
      expect(latest?.report?.data[1]).toBeGreaterThanOrEqual(sent - 20 * (LIMITS.flushMs + 1));
    }
    expect(news().length).toBeLessThanOrEqual(1_000 / LIMITS.flushMs + 1);
    worker.say({ type: 'done', data: routes(1, 1) });
    expect(news().at(-1)?.report?.data).toEqual(routes(1, sent - 1));
    expect(end()).toMatchObject({ status: 'finished', reports: sent, data: routes(1, 1) });
  });

  it('stamps reports with its own clock', async () => {
    const { run, news } = startSupervisor();
    const worker = await run('clock', 60_000);
    vi.advanceTimersByTime(400);
    worker.say({ type: 'report', data: routes(1, 1), elapsedMs: 1e6 });
    expect(news().map(({ report }) => report?.elapsedMs)).toEqual([400]);
  });

  it('cuts output off at a number of lines, once, and says so', async () => {
    const { run, lines } = startSupervisor();
    const worker = await run('lines', 60_000);
    for (let k = 0; k < 3 * LIMITS.logLines; k++) worker.say({ type: 'log', level: 'log', text: `line ${k}` });
    vi.advanceTimersByTime(1_000);
    expect(lines()).toHaveLength(LIMITS.logLines + 1);
    expect(lines().filter(({ cut }) => cut)).toEqual([
      { level: 'warn', text: 'Output cut off after 1,000 lines.', cut: true },
    ]);
    expect(lines().at(-1)?.cut).toBe(true);
  });

  it('cuts output off at an amount of text, and long lines before that', async () => {
    const { run, lines } = startSupervisor();
    const worker = await run('text', 60_000);
    for (let k = 0; k < 200; k++) worker.say({ type: 'log', level: 'warn', text: 'x'.repeat(1e6) });
    vi.advanceTimersByTime(1_000);
    const text = lines().map((line) => line.text);
    expect(Math.max(...text.map(({ length }) => length))).toBe(LIMITS.logLineChars + 3);
    expect(text.join('').length).toBeLessThan(LIMITS.logChars + 2 * LIMITS.logLineChars);
    expect(lines().at(-1)?.cut).toBe(true);
  });

  it('shuts its ears to anything that has no shape', async () => {
    const { run, said, end } = startSupervisor();
    const worker = await run('garbage', 60_000);
    const before = said.length;
    const garbage: unknown[] = [
      null,
      undefined,
      1,
      'done',
      [],
      {},
      { type: 'end' },
      { type: 'alive', run: 'garbage' },
      { type: 'ready' },
    ];
    for (const data of [null, [1, 1], routes(...Array(11).fill(0)), Float64Array.of(1, 1), 'x']) {
      garbage.push({ type: 'report', data });
    }
    garbage.push({ type: 'log', level: 'log', text: { toString: 'no' } });
    for (const data of garbage) worker.say(data);
    await vi.advanceTimersByTimeAsync(500);
    expect(said).toHaveLength(before);
    worker.say({ type: 'failed', error: { message: 7, line: '3', column: NaN, hint: {} } });
    expect(end()).toMatchObject({ status: 'error', reports: 0, error: { message: 'the program failed' } });
  });

  it('counts an answer that is none as an error', async () => {
    const { run, end } = startSupervisor();
    (await run('answer')).say({ type: 'done', data: [[1]] });
    expect(end()).toMatchObject({ status: 'error', data: null });
  });

  it('hears nothing before the program has begun', async () => {
    const { tell, workers, said } = startSupervisor();
    tell({
      type: 'run',
      run: 'early',
      language: 'javascript',
      timeLimitMs: 1_000,
      limits: { ...LIMITS, maxCells: 10 },
    });
    await workers[0].ready();
    workers[0].say({ type: 'report', data: routes(1, 1) });
    workers[0].say({ type: 'done', data: routes(1, 1) });
    vi.advanceTimersByTime(500);
    expect(said.map(({ type }) => type)).toEqual(['supervisor']);
  });

  it('kills a program that does not come back at its limit and the grace', async () => {
    const { run, end } = startSupervisor();
    const worker = await run('endless', 1_000);
    worker.say({ type: 'report', data: routes(1, 7) });
    vi.advanceTimersByTime(1_000 + LIMITS.graceMs);
    expect(worker.killed).toBe(false);
    vi.advanceTimersByTime(20);
    expect(worker.killed).toBe(true);
    expect(end()).toMatchObject({ status: 'time-limit', data: null, reports: 1, elapsedMs: 1_520, error: null });
  });

  it('takes the answer of a program that comes back in the grace', async () => {
    const { run, end } = startSupervisor();
    const worker = await run('late', 1_000);
    vi.advanceTimersByTime(1_000 + LIMITS.graceMs - 1);
    worker.say({ type: 'done', data: routes(1, 1) });
    expect(end()).toMatchObject({ status: 'finished', elapsedMs: 1_499 });
  });

  it('kills at once on stop, and only the run that is meant', async () => {
    const { run, tell, end } = startSupervisor();
    const worker = await run('mine');
    tell({ type: 'stop', run: 'another' });
    expect(worker.killed).toBe(false);
    tell({ type: 'stop', run: 'mine' });
    expect(worker.killed).toBe(true);
    expect(end()).toMatchObject({ run: 'mine', status: 'stopped' });
  });

  it('gives every program a worker of its own, one of them always ready', async () => {
    const { run, workers } = startSupervisor();
    const seen = new Set<ProgramWorker>();
    for (const source of ['a', 'b', 'c']) {
      expect(workers.filter(({ killed, program }) => !killed && program === undefined)).toHaveLength(1);
      const worker = await run(source);
      expect(seen.has(worker)).toBe(false);
      seen.add(worker);
      worker.say({ type: 'done', data: routes() });
      vi.advanceTimersByTime(1_000);
      expect(worker.killed).toBe(true);
    }
  });

  it('gives a sign of life every second, and none after the end', async () => {
    const { run, said } = startSupervisor();
    const worker = await run('alive', 60_000);
    vi.advanceTimersByTime(3_000);
    expect(said.filter(({ type }) => type === 'alive')).toHaveLength(3);
    worker.say({ type: 'done', data: routes() });
    const count = said.length;
    vi.advanceTimersByTime(60_000);
    expect(said).toHaveLength(count);
  });

  it('says so when a worker does not start, or does not begin', async () => {
    const first = startSupervisor();
    first.tell({ type: 'run', run: 'a', language: 'javascript', timeLimitMs: 1_000, limits: LIMITS });
    first.workers[0].say({ type: 'unready', message: 'no memory' });
    await settled();
    expect(first.end()).toMatchObject({ status: 'error', error: { message: 'no memory', hint: HINTS['not-loaded'] } });

    const second = startSupervisor();
    second.tell({ type: 'run', run: 'b', language: 'javascript', timeLimitMs: 1_000, limits: LIMITS });
    await second.workers[0].ready();
    vi.advanceTimersByTime(LIMITS.startMs);
    expect(second.end()).toMatchObject({
      status: 'error',
      elapsedMs: 0,
      error: { message: expect.stringMatching(/did not load/) },
    });
  });

  it('hears of an error that the program’s worker never saw', async () => {
    const { run, end } = startSupervisor();
    const worker = await run('recursion');
    const event = { message: 'InternalError: too much recursion', lineno: 3, preventDefault: vi.fn() };
    worker.onerror?.(event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(end()).toMatchObject({
      status: 'error',
      error: { message: event.message, line: 3, hint: HINTS['too-deep'] },
    });
  });
});
