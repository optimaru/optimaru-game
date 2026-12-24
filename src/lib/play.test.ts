import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoundTripAnswer, RoundTripInstance } from '@/games/round-trip/model';
import { loopLength, model, nearestFirst, tidy } from '@/games/round-trip/model';
import type { BoardRef } from './board';
import { boardKey, dailyBoard, freeBoard } from './board';
import type { Play, PlayDeps } from './play';
import { ENGINE_VERSION, PAR_TIME_LIMIT_MS, startPlay } from './play';
import { REMATCH_FACTOR, currentAnswer, elapsedMs, liveGap } from './session';
import type { StorageLike, Store } from './storage';
import { STORAGE_KEY, bestOf, createStore, currentStreak, dayRecord, parKey, progressKey } from './storage';
import type { FakeEngineOptions, FakeSolver } from './testing/fakeEngine';
import { createFakeEngine, fakeRouting } from './testing/fakeEngine';

const TODAY = '2026-12-24';
type RoundTrip = Play<RoundTripInstance, RoundTripAnswer>;

/** A page: storage that outlives a board, a clock the test moves, and an engine that answers when told. */
function setUp(options: FakeEngineOptions = {}, today = TODAY) {
  let text: string | null = null;
  const writes = { count: 0 };
  const backend: StorageLike = {
    getItem: (key) => (key === STORAGE_KEY ? text : null),
    setItem: (_key, value) => {
      writes.count += 1;
      text = value;
    },
  };
  const clock = { at: 1_000_000 };
  const problems: unknown[] = [];
  const waiting = new Set<() => void>();
  const fake = createFakeEngine({ solvers: { routing: fakeRouting }, version: ENGINE_VERSION, hold: true, ...options });
  const store: Store = createStore(backend, () => today);
  const deps: PlayDeps = {
    engine: () => fake.engine,
    store,
    now: () => clock.at,
    today: () => today,
    later: (run) => {
      waiting.add(run);
      return () => waiting.delete(run);
    },
    report: (problem) => problems.push(problem),
  };
  return {
    ...fake,
    store,
    clock,
    problems,
    writes,
    deps,
    open: (board: BoardRef = dailyBoard(model, today), more: Partial<PlayDeps> = {}): RoundTrip =>
      startPlay(model, board, { ...deps, ...more }),
    /** Lets the engine answer and everything that waits for it run. */
    async answer() {
      fake.release();
      await settled();
    },
    /** What a timer would do a moment later. */
    aMomentLater() {
      for (const run of [...waiting]) {
        waiting.delete(run);
        run();
      }
    },
  };
}

async function settled(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

const greedy = (play: RoundTrip): RoundTripAnswer => ({ order: nearestFirst(play.instance) });
const good = (play: RoundTrip): RoundTripAnswer => ({ order: tidy(play.instance, nearestFirst(play.instance)) });

/** An engine whose answer is the plain nearest-first loop, worse than what `good` finds. */
const lazy: FakeSolver<'routing'> = (problem, options) => fakeRouting(problem, { ...options, timeLimitMs: 0 });

afterEach(() => {
  vi.useRealTimers();
});

describe('par', () => {
  it('is asked for at once, from seed 0, with the level\u2019s step limit', async () => {
    const page = setUp();
    const play = page.open();
    expect(page.calls).toHaveLength(1);
    expect(page.calls[0]).toMatchObject({
      module: 'routing',
      options: { seed: 0, stepLimit: play.level.parSteps, timeLimitMs: PAR_TIME_LIMIT_MS },
    });
    // Nobody waits for it: the board takes moves while the engine is at work.
    play.edit({ order: [3] });
    expect(play.getState()).toMatchObject({ phase: 'building', par: { status: 'pending' } });
    expect(play.getState().evaluation.value).toBeGreaterThan(0);
    await page.answer();
    const { par } = play.getState();
    if (par.status !== 'ready') throw new Error('There is no par.');
    expect(par.par.value).toBe(loopLength(play.instance, par.par.answer.order));
    expect(par.par.frames.at(-1)).toMatchObject({ value: par.par.value, answer: par.par.answer });
    expect(par.par.engine).toMatchObject({ version: ENGINE_VERSION, limitedByTime: false });
    expect(page.problems).toEqual([]);
  });

  it('is computed once for a board and read from storage after that', async () => {
    const page = setUp();
    const first = page.open();
    await page.answer();
    first.dispose();
    const second = page.open();
    expect(page.calls).toHaveLength(1);
    expect(second.getState().par).toEqual(first.getState().par);
    // Another board, and the same board under another engine, are not the same par.
    page.open(freeBoard(model, '10', 'x'));
    page.open(undefined, { engineVersion: '9.9.9' });
    expect(page.calls).toHaveLength(3);
  });

  it('is computed again when the stored one does not add up', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    play.dispose();
    const key = parKey(model.id, boardKey(play.board), ENGINE_VERSION, play.level.parSteps);
    const change = (alter: (par: Record<string, unknown>) => void): void =>
      page.store.update((data) => alter(data.pars[key]!.value as Record<string, unknown>));
    change((par) => (par.value = 1));
    page.open().dispose();
    expect(page.calls).toHaveLength(2);
    page.store.update((data) => (data.pars[key]!.value = 'nonsense'));
    page.open().dispose();
    expect(page.calls).toHaveLength(3);
  });

  it('says when the time limit ended the solve', async () => {
    const page = setUp({
      solvers: { routing: (problem, options) => ({ ...fakeRouting(problem, options), limitedByTime: true }) },
    });
    const play = page.open();
    await page.answer();
    expect(play.getState().par).toMatchObject({ status: 'ready', par: { engine: { limitedByTime: true } } });
  });
});

describe('an attempt', () => {
  it('goes from the first try to the reveal, and is filed for the day', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    const seen = vi.fn();
    play.subscribe(seen);
    const start = greedy(play);
    play.edit({ order: start.order.slice(0, 5) });
    page.clock.at += 20_000;
    play.edit(start);
    expect(play.getState()).toMatchObject({ phase: 'polishing', first: { timeMs: 20_000 } });
    expect(liveGap(play.getState(), 'lower')?.outcome).toBe('behind');
    expect(seen).toHaveBeenCalledTimes(2);
    expect(dayRecord(page.store.read(), 'round-trip', TODAY)).toBeNull();

    page.clock.at += 5_000;
    play.reveal();
    const { result } = play.getState();
    expect(result).toMatchObject({ outcome: 'behind', timeMs: 25_000, edits: 0 });
    expect(dayRecord(page.store.read(), 'round-trip', TODAY)).toEqual({
      level: '18',
      playedOn: TODAY,
      counted: true,
      result,
    });
    expect(currentStreak(page.store.read(), TODAY)).toBe(1);
    expect(bestOf(page.store.read(), 'round-trip', '18')).toBe(result!.rank);
  });

  it('ends by itself on a tie', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    const { par } = play.getState();
    if (par.status !== 'ready') throw new Error('There is no par.');
    // The other way round is the same loop.
    play.edit({ order: [...par.par.answer.order].reverse() });
    expect(play.getState()).toMatchObject({ phase: 'done', result: { outcome: 'tie', rank: 5 } });
  });

  it('is practice the second time, and practice is not filed', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    play.edit(greedy(play));
    play.reveal();
    const filed = dayRecord(page.store.read(), 'round-trip', TODAY);
    play.again();
    expect(play.getState()).toMatchObject({ phase: 'building', practice: true });
    play.edit(good(play));
    play.reveal();
    expect(play.getState().phase).toBe('done');
    expect(dayRecord(page.store.read(), 'round-trip', TODAY)).toEqual(filed);
  });

  it('at a past day\u2019s board is filed but does not count for the streak', async () => {
    const page = setUp({}, '2026-12-30');
    const play = page.open(dailyBoard(model, '2026-12-26'));
    await page.answer();
    play.edit(greedy(play));
    play.reveal();
    expect(dayRecord(page.store.read(), 'round-trip', '2026-12-26')).toMatchObject({ counted: false });
    expect(currentStreak(page.store.read(), '2026-12-30')).toBe(0);
  });

  it('in free play leaves no day behind, only the best rank of the size', async () => {
    const page = setUp();
    const play = page.open(freeBoard(model, '10', 'abc'));
    await page.answer();
    play.edit(greedy(play));
    play.reveal();
    expect(page.store.read().days).toEqual({});
    expect(bestOf(page.store.read(), 'round-trip', '10')).toBeGreaterThan(0);
  });
});

describe('a win', () => {
  async function win() {
    const page = setUp({
      solvers: {
        // Lazy for par, awake for the rematch.
        routing: (problem, options) =>
          (options.stepLimit === 20_000 ? lazy : fakeRouting)(problem, { ...options, stepLimit: 0 }),
      },
    });
    const play = page.open();
    await page.answer();
    play.edit(good(play));
    return { page, play };
  }

  it('is a win, and offers a rematch with ten times the steps', async () => {
    const { page, play } = await win();
    expect(play.getState()).toMatchObject({ phase: 'done', result: { outcome: 'beat', rank: 5 } });
    play.rematch();
    expect(play.getState().rematch).toMatchObject({ status: 'running' });
    play.rematch();
    expect(page.calls).toHaveLength(2);
    expect(page.calls[1]?.options.stepLimit).toBe(play.level.parSteps * REMATCH_FACTOR);
    await page.answer();
    const { rematch, result } = play.getState();
    if (rematch.status !== 'ready') throw new Error('There was no rematch.');
    expect(rematch.par.value).toBeLessThan(result!.par!);
    // The win stays a win.
    expect(result?.outcome).toBe('beat');
  });

  it('has its rematch computed once', async () => {
    const { page, play } = await win();
    play.rematch();
    await page.answer();
    play.again();
    play.edit(good(play));
    play.rematch();
    expect(page.calls).toHaveLength(2);
    expect(play.getState().rematch.status).toBe('ready');
  });

  it('does not lose anything when the rematch cannot run', async () => {
    const { page, play } = await win();
    const broken = createFakeEngine({ broken: true });
    page.deps.engine = () => broken.engine;
    const again = startPlay(model, play.board, page.deps);
    expect(again.getState()).toMatchObject({ phase: 'done', result: { outcome: 'beat' } });
    again.rematch();
    await settled();
    expect(again.getState()).toMatchObject({ rematch: { status: 'failed' }, result: { outcome: 'beat' } });
  });
});

describe('without an engine', () => {
  const engines: Record<string, Partial<PlayDeps>> = {
    'that breaks': { engine: () => createFakeEngine({ broken: true }).engine },
    'that cannot be had': {
      engine: () => {
        throw new Error('No WebAssembly here.');
      },
    },
  };

  for (const [name, more] of Object.entries(engines)) {
    it(`the board is played to its end: an engine ${name}`, async () => {
      const page = setUp();
      const play = page.open(undefined, more);
      play.edit({ order: [1, 2] });
      await settled();
      expect(play.getState().par).toEqual({ status: 'failed', reason: 'unavailable' });
      expect(page.problems).toHaveLength(1);
      play.edit(greedy(play));
      play.reveal();
      expect(play.getState().result).toMatchObject({ outcome: 'solo', par: null, rank: 0 });
      expect(dayRecord(page.store.read(), 'round-trip', TODAY)).toMatchObject({ counted: true });
      expect(currentStreak(page.store.read(), TODAY)).toBe(1);
    });
  }

  it('that agrees with the game\u2019s own number, no answer is shown', async () => {
    const page = setUp({
      solvers: {
        routing: (problem, options) => {
          const solved = fakeRouting(problem, options);
          const bests = solved.bests.map((best) => ({ ...best, score: { ...best.score, soft: best.score.soft + 1 } }));
          return { ...solved, bests };
        },
      },
    });
    const play = page.open();
    await page.answer();
    expect(play.getState().par).toEqual({ status: 'failed', reason: 'mismatch' });
    expect(page.store.read().pars).toEqual({});
    expect(String(page.problems[0])).toContain('scores it');
  });

  it('that ever answers, the page stops waiting', async () => {
    vi.useFakeTimers();
    const page = setUp();
    const play = page.open(undefined, { parTimeLimitMs: 1_000 });
    await vi.advanceTimersByTimeAsync(15_900);
    expect(play.getState().par.status).toBe('pending');
    await vi.advanceTimersByTimeAsync(200);
    expect(play.getState().par).toEqual({ status: 'failed', reason: 'unavailable' });
    expect(page.calls[0]?.cancelled).toBe(true);
  });
});

describe('leaving and coming back', () => {
  it('stops the engine and changes nothing afterwards', async () => {
    const page = setUp();
    const play = page.open();
    const seen = vi.fn();
    play.subscribe(seen);
    play.dispose();
    play.dispose();
    expect(page.calls[0]?.cancelled).toBe(true);
    await page.answer();
    expect(seen).not.toHaveBeenCalled();
    expect(play.getState().par.status).toBe('pending');
    expect(page.problems).toEqual([]);
  });

  it('restores the board, its undo history and its time', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    const { order } = greedy(play);
    play.edit({ order: order.slice(0, 1) });
    page.clock.at += 4_000;
    play.edit({ order: order.slice(0, 2) });
    play.undo();
    page.clock.at += 1_000;
    play.dispose();

    page.clock.at += 3_600_000;
    const back = page.open();
    expect(currentAnswer(back.getState())).toEqual({ order: order.slice(0, 1) });
    expect(elapsedMs(back.getState(), page.clock.at)).toBe(5_000);
    back.redo();
    expect(currentAnswer(back.getState())).toEqual({ order: order.slice(0, 2) });
  });

  it('stores a hidden page at once, and moves a moment later', () => {
    const page = setUp();
    const play = page.open();
    const stored = () => page.store.read().progress[progressKey(model.id, boardKey(play.board))];
    play.edit({ order: [1] });
    play.edit({ order: [1, 2] });
    play.edit({ order: [1, 2, 3] });
    expect(page.writes.count).toBe(0);
    page.aMomentLater();
    expect(page.writes.count).toBe(1);
    expect(stored()).toBeDefined();
    play.edit({ order: [1, 2, 3, 4] });
    play.pause();
    expect(page.writes.count).toBe(2);
    expect(stored()?.value).toMatchObject({ cursor: 4 });
    // Nothing is left for the timer.
    page.aMomentLater();
    expect(page.writes.count).toBe(2);
  });

  it('writes nothing for a board that was only looked at', () => {
    const page = setUp();
    const play = page.open();
    play.pause();
    play.resume();
    play.dispose();
    expect(page.writes.count).toBe(0);
  });

  it('starts fresh from a stored board that makes no sense', () => {
    const page = setUp();
    const board = dailyBoard(model, TODAY);
    const key = progressKey(model.id, boardKey(board));
    for (const value of [
      'nonsense',
      { v: 1, phase: 'done' },
      { v: 1, phase: 'building', answers: [{ order: [99] }] },
    ]) {
      page.store.update((data) => (data.progress[key] = { at: 1, value }));
      const play = page.open(board);
      expect(play.getState()).toMatchObject({ phase: 'building', cursor: 0 });
      play.dispose();
    }
  });

  it('files an attempt that turns out to tie a par found meanwhile', async () => {
    // The player finishes and leaves before the engine is done; another tab gets the par of the same board.
    const page = setUp();
    const here = page.open();
    const there = page.open();
    const answer = {
      order: fakeRouting(model.toProblem(here.instance), { timeLimitMs: 1 }).bests.at(-1)!.solution.routes[0]!,
    };
    here.edit(answer);
    expect(here.getState().phase).toBe('polishing');
    here.dispose();
    await page.answer();
    expect(there.getState().par.status).toBe('ready');

    const back = page.open();
    expect(back.getState()).toMatchObject({ phase: 'done', result: { outcome: 'tie' } });
    expect(dayRecord(page.store.read(), 'round-trip', TODAY)?.result.outcome).toBe('tie');
    expect(currentStreak(page.store.read(), TODAY)).toBe(1);
  });

  it('keeps a finished board finished', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    play.edit(greedy(play));
    play.reveal();
    const { result } = play.getState();
    play.dispose();
    const back = page.open();
    expect(back.getState()).toMatchObject({ phase: 'done', result });
    expect(back.getState().par.status).toBe('ready');
  });
});
