import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoundTripAnswer, RoundTripInstance } from '@/games/round-trip/model';
import { model as roundTrip, tidy } from '@/games/round-trip/model';
import { loopLength, nearestFirst } from '@/lib/loop';
import type { BoardRef } from './board';
import { boardKey, dailyBoard, freeBoard } from './board';
import { bestKeeping, costs, nextQuestion } from './fill';
import type { Play, PlayDeps } from './play';
import { ENGINE_VERSION, PAR_TIME_LIMIT_MS, startPlay } from './play';
import { REMATCH_FACTOR, currentAnswer, elapsedMs, liveGap } from './session';
import type { StorageLike, Store } from './storage';
import { STORAGE_KEY, bestOf, createStore, currentStreak, dayRecord, parKey, progressKey } from './storage';
import type { FakeEngineOptions, FakeSolver } from './testing/fakeEngine';
import { createFakeEngine, fakeRouting } from './testing/fakeEngine';

const TODAY = '2026-12-24';
type RoundTrip = Play<RoundTripInstance, RoundTripAnswer>;

/** Round Trip with a par of its own: what the game chose for its levels is not tested here. */
const withPar = (parSeeds: number): typeof roundTrip => ({
  ...roundTrip,
  levels: roundTrip.levels.map((level) => ({ ...level, parSteps: 20_000, parSeeds })),
});
const model = withPar(1);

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
    /** The same board where par is the best of several solves. */
    openWith: (parSeeds: number, more: Partial<PlayDeps> = {}): RoundTrip =>
      startPlay(withPar(parSeeds), dailyBoard(model, today), { ...deps, ...more }),
    /** Lets the engine answer (or only one of its solves) and everything that waits for it run. */
    async answer(index?: number) {
      fake.release(index);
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
  for (let i = 0; i < 20; i++) await Promise.resolve();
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

describe('par as the best of several solves', () => {
  /** Seed 0 is lazy, 1 and 2 do as well as each other, each its own way round. */
  const bySeed: FakeSolver<'routing'> = (problem, options) => {
    const solved = (options.seed === 0 ? lazy : fakeRouting)(problem, options);
    if (options.seed !== 2) return solved;
    const turned = solved.bests.map((best) => ({
      ...best,
      solution: { ...best.solution, routes: [[...best.solution.routes[0]!].reverse()] },
    }));
    return { ...solved, bests: turned };
  };
  const parOf = (play: RoundTrip) => {
    const { par } = play.getState();
    if (par.status !== 'ready') throw new Error('There is no par.');
    return par.par;
  };

  it('asks for all of them at once, and takes the best', async () => {
    const page = setUp({ solvers: { routing: bySeed } });
    const play = page.openWith(3);
    expect(page.calls.map((call) => call.options.seed)).toEqual([0, 1, 2]);
    expect(new Set(page.calls.map((call) => call.options.stepLimit))).toEqual(new Set([play.level.parSteps]));
    // The last seed is done first: of equal answers the lower seed's is par all the same.
    await page.answer(2);
    await page.answer(1);
    expect(play.getState().par.status).toBe('pending');
    await page.answer(0);

    const alone = [0, 1, 2].map((seed) =>
      bySeed(model.toProblem(play.instance), { timeLimitMs: 1, stepLimit: play.level.parSteps, seed })
    );
    const par = parOf(play);
    expect(par.answer.order).toEqual(alone[1]!.bests.at(-1)!.solution.routes[0]);
    expect(par.value).toBe(loopLength(play.instance, par.answer.order));
    expect(par.value).toBeLessThan(loopLength(play.instance, nearestFirst(play.instance)));
    // The replay is the solve that found it; what the engine did is all of them together.
    expect(par.frames.map((frame) => frame.step)).toEqual(alone[1]!.bests.map((best) => best.step));
    expect(par.engine).toEqual({
      steps: alone.reduce((sum, solved) => sum + solved.steps, 0),
      stepLimit: 3 * play.level.parSteps,
      elapsedMs: alone.reduce((sum, solved) => sum + solved.elapsedMs, 0),
      limitedByTime: false,
      version: ENGINE_VERSION,
      solves: 3,
      seed: 1,
    });
  });

  it('is stored for what it is: another number of solves is another par', async () => {
    const page = setUp({ solvers: { routing: bySeed } });
    const first = page.openWith(3);
    await page.answer();
    first.dispose();
    expect(parOf(page.openWith(3))).toEqual(parOf(first));
    expect(page.calls).toHaveLength(3);
    page.openWith(1);
    expect(page.calls).toHaveLength(4);
  });

  it('is all of the solves or none', async () => {
    const page = setUp({
      solvers: {
        routing: (problem, options) => {
          if (options.seed === 1) throw new Error('This one broke.');
          return fakeRouting(problem, options);
        },
      },
    });
    const play = page.openWith(4);
    await page.answer(0);
    await page.answer(1);
    expect(play.getState().par).toEqual({ status: 'failed', reason: 'unavailable' });
    expect(page.calls.slice(2).map((call) => call.cancelled)).toEqual([true, true]);
    expect(page.store.read().pars).toEqual({});
    expect(page.problems).toHaveLength(1);
  });

  it('leaves out a solve that found no whole answer', async () => {
    const nothing: FakeSolver<'routing'> = (problem) => {
      const { bests } = lazy(problem, { timeLimitMs: 0 });
      const best = bests[0]!;
      const [route] = best.solution.routes;
      const solution = { routes: [route!.slice(1)], unassigned: [route![0]!] };
      return { bests: [{ ...best, solution, score: { hard: 0, medium: -1, soft: 0 } }], steps: 1, elapsedMs: 1 };
    };
    const page = setUp({
      solvers: { routing: (problem, options) => (options.seed === 0 ? nothing : lazy)(problem, options) },
    });
    const play = page.openWith(2);
    await page.answer();
    expect(parOf(play)).toMatchObject({ value: loopLength(play.instance, nearestFirst(play.instance)) });
    expect(parOf(play).engine).toMatchObject({ solves: 2, seed: 1 });
    // Where none has one there is no par.
    const none = page.openWith(1, { store: createStore(null, () => TODAY) });
    await page.answer();
    expect(none.getState().par.status).toBe('failed');
  });

  it('stops them all when the board leaves the page', async () => {
    const page = setUp();
    const play = page.openWith(3);
    await page.answer(0);
    play.dispose();
    expect(page.calls.map((call) => call.cancelled)).toEqual([false, true, true]);
    await page.answer();
    expect(play.getState().par.status).toBe('pending');
    expect(page.problems).toEqual([]);
  });

  it('waits for as long as one solve after the other ends', async () => {
    vi.useFakeTimers();
    const page = setUp();
    const play = page.openWith(3, { parTimeLimitMs: 1_000 });
    await vi.advanceTimersByTimeAsync(15_900);
    page.release(0);
    await vi.advanceTimersByTimeAsync(15_900);
    expect(play.getState().par.status).toBe('pending');
    await vi.advanceTimersByTimeAsync(200);
    expect(play.getState().par).toEqual({ status: 'failed', reason: 'unavailable' });
    expect(page.calls.map((call) => call.cancelled)).toEqual([false, true, true]);
  });

  it('has a rematch with ten times the steps for each, told as one search', async () => {
    const page = setUp({
      solvers: {
        routing: (problem, options) =>
          (options.stepLimit === 20_000 || options.seed === 0 ? lazy : fakeRouting)(problem, options),
      },
    });
    const play = page.openWith(2);
    await page.answer();
    play.edit(good(play));
    expect(play.getState().result?.outcome).toBe('beat');
    play.rematch();
    expect(page.calls.slice(2).map(({ options }) => [options.seed, options.stepLimit])).toEqual([
      [0, 200_000],
      [1, 200_000],
    ]);
    expect(play.getState().rematch).toMatchObject({ status: 'running', stepLimit: 400_000 });
    const told: number[] = [];
    play.subscribe(() => {
      const { rematch } = play.getState();
      if (rematch.status === 'running' && rematch.best) told.push(rematch.best.value!);
    });
    // The better one speaks first: the other has nothing to add.
    await page.answer(3);
    const count = told.length;
    expect(told).toEqual([...told].sort((a, b) => b - a));
    expect(count).toBeGreaterThan(1);
    await page.answer(2);
    expect(told).toHaveLength(count);
    expect(play.getState().rematch).toMatchObject({ status: 'ready', par: { engine: { solves: 2, seed: 1 } } });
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

describe('"Optimize from here"', () => {
  /** What the engine makes of the first k stops of an order. */
  const filledIn = (play: RoundTrip, order: readonly number[], k: number): number => {
    const problem = model.toProblem(play.instance, { order: order.slice(0, k) });
    const { bests } = fakeRouting(problem, { timeLimitMs: 1, stepLimit: play.level.parSteps });
    return loopLength(play.instance, bests.at(-1)!.solution.routes[0]!);
  };
  /** Lets the engine answer until it is asked nothing more. */
  const toTheEnd = async (page: ReturnType<typeof setUp>, play: RoundTrip): Promise<void> => {
    for (let i = 0; i < 30 && play.getFill() && nextQuestion(play.getFill()!, 'lower') !== null; i++) {
      await page.answer();
    }
  };

  it('keeps what the player has decided and has the engine make the rest, the way par is made', async () => {
    const page = setUp();
    const play = page.openWith(2);
    await page.answer();
    const { order } = greedy(play);
    play.edit({ order: order.slice(0, 7) });
    play.ask();
    expect(page.calls.slice(2).map(({ options }) => options)).toEqual(page.calls.slice(0, 2).map((c) => c.options));
    expect(play.getFill()).toMatchObject({ base: { order: order.slice(0, 7) }, count: 7, keep: 7, finished: false });
    // Closed before it is there, it was no help.
    expect(play.getState().asked).toEqual([]);
    await page.answer();
    const found = bestKeeping(play.getFill()!, 7, 'lower')!;
    expect(found.answer.order.slice(0, 7)).toEqual(order.slice(0, 7));
    expect(found.answer.order).toHaveLength(18);
    expect(found.value).toBe(loopLength(play.instance, found.answer.order));
    expect(found.value).toBe(filledIn(play, order, 7));
    expect(play.getState()).toMatchObject({ phase: 'building', asked: [{ order: order.slice(0, 7) }] });

    // Back: the board is as it was. The same question again is neither solved nor counted again.
    play.back();
    expect(play.getFill()).toBeNull();
    expect(currentAnswer(play.getState())).toEqual({ order: order.slice(0, 7) });
    play.ask();
    expect(bestKeeping(play.getFill()!, 7, 'lower')).toEqual(found);
    expect(page.calls).toHaveLength(4);
    expect(play.getState().asked).toHaveLength(1);
  });

  it('is taken as one undo step, and the result says so', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    const { order } = greedy(play);
    play.edit({ order: order.slice(0, 7) });
    play.ask();
    // Nothing to take yet.
    play.take();
    expect(play.getFill()).not.toBeNull();
    await page.answer();
    play.take();
    expect(play.getFill()).toBeNull();
    expect(play.getState()).toMatchObject({ phase: 'polishing', cursor: 2, joint: [false, false, true] });
    play.undo();
    expect(currentAnswer(play.getState())).toEqual({ order: order.slice(0, 7) });
    play.redo();
    play.reveal();
    expect(play.getState().result).toMatchObject({ outcome: 'joint', rank: 0, asked: 1, first: null });
    // Filed for the day, with no share of the streak or of the best ranks.
    expect(dayRecord(page.store.read(), 'round-trip', TODAY)?.result.outcome).toBe('joint');
    expect(currentStreak(page.store.read(), TODAY)).toBe(0);
    expect(bestOf(page.store.read(), 'round-trip', '18')).toBe(0);
  });

  it('tells of a finished answer what each decision cost', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    const { order } = greedy(play);
    play.edit({ order });
    const own = loopLength(play.instance, order);
    play.ask();
    expect(play.getFill()).toMatchObject({ count: 18, keep: 9, finished: true });
    // What is known without the engine: the player's own number, and par.
    const known = () => [...play.getFill()!.known].map(([k, found]) => [k, found?.value]);
    const { par } = play.getState();
    expect(known()).toEqual([
      [18, own],
      [0, par.status === 'ready' && par.par.value],
    ]);
    await toTheEnd(page, play);
    expect(nextQuestion(play.getFill()!, 'lower')).toBeNull();
    const list = costs(play.getFill()!, 'lower') as number[];
    expect(list).toHaveLength(18);
    expect(Math.min(...list)).toBeGreaterThanOrEqual(0);
    expect(list.reduce((sum, cost) => sum + cost, 0)).toBe(own - (known()[1]![1] as number));
    // Looking at it from every side is one question.
    play.keepOnly(3);
    expect(play.getFill()!.keep).toBe(3);
    play.keepOnly(99);
    expect(play.getFill()!.keep).toBe(18);
    expect(play.getState().asked).toHaveLength(1);
    // Taken with all of it kept, it is the player's own answer: nothing happens.
    play.take();
    expect(play.getState()).toMatchObject({ cursor: 1, joint: [false, false] });
  });

  it('asks about what the player looks at before the rest', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    play.edit(greedy(play));
    play.ask();
    play.keepOnly(5);
    play.keepOnly(4);
    await page.answer();
    await page.answer();
    const fill = play.getFill()!;
    expect([...fill.known.keys()].slice(0, 4)).toEqual([18, 0, 9, 4]);
    expect(bestKeeping(fill, 4, 'lower')!.value).toBeLessThanOrEqual(filledIn(play, greedy(play).order, 4));
  });

  it('looks back after the end, which counts for nothing', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    play.edit(greedy(play));
    play.reveal();
    const { result } = play.getState();
    play.ask();
    await toTheEnd(page, play);
    expect(costs(play.getFill()!, 'lower')).not.toContain(null);
    play.take();
    play.back();
    expect(play.getState()).toMatchObject({ phase: 'done', asked: [], result });
  });

  it('gets par when it comes late', async () => {
    const page = setUp();
    const play = page.open();
    play.edit(greedy(play));
    play.ask();
    expect(page.calls).toHaveLength(2);
    await page.answer(1);
    expect([...play.getFill()!.known.keys()]).toEqual([18, 9]);
    // Nothing more to ask before the other end is known.
    expect(page.calls).toHaveLength(2);
    await page.answer(0);
    expect(play.getFill()!.known.has(0)).toBe(true);
    expect(page.calls).toHaveLength(3);
  });

  it('is closed by any move, and its solves are called off', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    const { order } = greedy(play);
    play.edit({ order: order.slice(0, 3) });
    play.ask();
    play.edit({ order: order.slice(0, 4) });
    expect(play.getFill()).toBeNull();
    expect(page.calls[1]?.cancelled).toBe(true);
    await page.answer();
    expect(play.getState().asked).toEqual([]);
    play.ask();
    play.dispose();
    expect(page.calls[2]?.cancelled).toBe(true);
    expect(page.problems).toEqual([]);
  });

  it('is not there without a decision, with a broken rule or for a game that has none', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    play.ask();
    expect(play.getFill()).toBeNull();
    play.edit({ order: [1, 1] });
    play.ask();
    expect(play.getFill()).toBeNull();
    const { decisions: _none, ...plain } = model;
    const other = startPlay(plain, dailyBoard(model, TODAY), page.deps);
    other.edit({ order: [1, 2] });
    other.ask();
    expect(other.getFill()).toBeNull();
    expect(page.calls).toHaveLength(1);
  });

  it('fills up an answer that counts as complete with something left to decide', async () => {
    const page = setUp();
    // A game that is complete from the third stop on, as a truck is after the first try.
    const early = {
      ...model,
      evaluate: (instance: RoundTripInstance, answer: RoundTripAnswer) => ({
        ...model.evaluate(instance, answer),
        complete: answer.order.length > 2,
      }),
      decisions: {
        ...model.decisions!,
        isOpen: (instance: RoundTripInstance, answer: RoundTripAnswer) => answer.order.length < instance.stops,
      },
    };
    // Par is still on its way: five stops would beat it.
    const play = startPlay(early, dailyBoard(model, TODAY), page.deps);
    const { order } = greedy(play);
    play.edit({ order: order.slice(0, 5) });
    play.ask();
    expect(play.getFill()).toMatchObject({ count: 5, keep: 5, finished: false });
    await page.answer(1);
    expect(bestKeeping(play.getFill()!, 5, 'lower')?.answer.order).toHaveLength(18);
    play.back();
    play.edit({ order });
    play.ask();
    expect(play.getFill()).toMatchObject({ count: 18, finished: true });
  });

  it('tells the game what stayed, for answers that carry an order of their own', async () => {
    const page = setUp();
    const told: (RoundTripAnswer | undefined)[] = [];
    const listening: typeof model = {
      ...model,
      fromSolution(instance, solution, keep) {
        told.push(keep);
        return model.fromSolution(instance, solution);
      },
    };
    const play = startPlay(listening, dailyBoard(model, TODAY), page.deps);
    await page.answer();
    expect(new Set(told)).toEqual(new Set([undefined]));
    told.length = 0;
    const begun = { order: greedy(play).order.slice(0, 4) };
    play.edit(begun);
    play.ask();
    await page.answer();
    expect(told).toEqual([begun]);
  });

  it('says when there is no way on, and when the engine does not answer', async () => {
    const nobody: FakeSolver<'routing'> = (problem, options) => {
      if (!problem.fixed) return fakeRouting(problem, options);
      const routes = [[...(problem.fixed[0] as number[])]];
      const score = { hard: 0, medium: -5, soft: -1 };
      return {
        bests: [{ step: 0, elapsedMs: 0, score, solution: { routes, unassigned: [] } }],
        steps: 9,
        elapsedMs: 1,
      };
    };
    const page = setUp({ solvers: { routing: nobody } });
    let { engine } = page;
    const play = page.open(undefined, { engine: () => engine });
    await page.answer();
    play.edit({ order: [1, 2] });
    play.ask();
    await page.answer();
    expect(play.getFill()!.known.get(2)).toBeNull();
    expect(play.getState().asked).toHaveLength(1);
    play.take();
    expect(currentAnswer(play.getState())).toEqual({ order: [1, 2] });
    play.back();

    ({ engine } = createFakeEngine({ broken: true }));
    play.edit({ order: [1, 2, 3] });
    play.ask();
    await settled();
    expect(play.getFill()).toMatchObject({ failed: true });
    expect(page.problems).toHaveLength(1);
    expect(play.getState().asked).toHaveLength(1);
  });

  it('is remembered over a reload: what was asked, and what was taken', async () => {
    const page = setUp();
    const play = page.open();
    await page.answer();
    const { order } = greedy(play);
    play.edit({ order: order.slice(0, 7) });
    play.ask();
    await page.answer();
    play.take();
    play.dispose();
    const back = page.open();
    expect(back.getFill()).toBeNull();
    expect(back.getState()).toMatchObject({
      phase: 'polishing',
      joint: [false, false, true],
      asked: [{ order: order.slice(0, 7) }],
    });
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
