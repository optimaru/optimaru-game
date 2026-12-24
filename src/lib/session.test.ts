import { describe, expect, it } from 'vitest';
import type { Evaluation } from './game';
import type { Par, SessionAction, SessionState } from './session';
import {
  HISTORY_LIMIT,
  canRedo,
  canReveal,
  canUndo,
  createSession,
  currentAnswer,
  elapsedMs,
  isJoint,
  liveGap,
} from './session';

// A game small enough to read: write three different numbers, the smallest sum wins.
type Numbers = readonly number[];

const toy = {
  better: 'lower' as const,
  emptyAnswer: (): Numbers => [],
  readAnswer: (size: number, raw: unknown): Numbers | null =>
    Array.isArray(raw) && raw.length <= size && raw.every((n) => Number.isInteger(n)) ? (raw as number[]) : null,
  evaluate: (size: number, answer: Numbers): Evaluation => {
    const twice = new Set(answer).size !== answer.length;
    return {
      complete: answer.length === size,
      valid: !twice,
      value: twice ? null : answer.reduce((sum, n) => sum + n, 0),
      broken: twice
        ? [{ rule: 'twice', text: { en: 'A number is there twice.', ko: '같은 수가 두 번 있습니다.' } }]
        : [],
    };
  },
};

const session = createSession(toy, 3);
const TODAY = '2026-12-24';

function par(value: number, answer: Numbers = [value - 3, 1, 2]): Par<Numbers> {
  return {
    value,
    answer,
    frames: [{ step: 0, elapsedMs: 0.1, value, answer }],
    engine: { steps: 100, stepLimit: 100, elapsedMs: 4, limitedByTime: false, version: '0.20.0' },
  };
}

/** Runs actions one after the other from a fresh board. */
function run(...actions: Array<SessionAction<Numbers>>): SessionState<Numbers> {
  return actions.reduce(session.reduce, session.initial(TODAY));
}
const edit = (at: number, ...answer: number[]): SessionAction<Numbers> => ({ type: 'edit', answer, at });
const arrives = (value: number, at = 0): SessionAction<Numbers> => ({ type: 'par', par: par(value), at });
const asks = (...answer: number[]): SessionAction<Numbers> => ({ type: 'asked', answer });
const takes = (at: number, ...answer: number[]): SessionAction<Numbers> => ({ type: 'take', answer, at });
const reveal = (at: number): SessionAction<Numbers> => ({ type: 'reveal', at });
const undo = (at: number): SessionAction<Numbers> => ({ type: 'undo', at });

describe('building', () => {
  it('starts with an empty board and a clock that has not started', () => {
    const state = session.initial(TODAY);
    expect(state).toMatchObject({
      phase: 'building',
      edits: 0,
      first: null,
      best: null,
      result: null,
      practice: false,
    });
    expect(currentAnswer(state)).toEqual([]);
    expect(elapsedMs(state, 99_999)).toBe(0);
    expect(canUndo(state) || canRedo(state) || canReveal(state)).toBe(false);
  });

  it('keeps the player\u2019s number live and says nothing of par', () => {
    const state = run(arrives(6), edit(1_000, 5), edit(2_000, 5, 1));
    expect(state.phase).toBe('building');
    expect(state.evaluation).toMatchObject({ complete: false, valid: true, value: 6 });
    expect(state.par.status).toBe('ready');
    expect(liveGap(state, 'lower')).toBeNull();
    expect(state.first).toBeNull();
  });

  it('is not over with an answer that breaks a rule', () => {
    const state = run(edit(0, 5, 5, 1));
    expect(state.phase).toBe('building');
    expect(state.best).toBeNull();
    expect(state.evaluation.broken).toHaveLength(1);
  });

  it('ignores an edit that changes nothing', () => {
    const state = run(edit(0, 5));
    expect(session.reduce(state, edit(10, 5))).toBe(state);
    const fresh = session.initial(TODAY);
    expect(session.reduce(fresh, { type: 'reset', at: 5 })).toBe(fresh);
    expect(session.reduce(fresh, edit(5))).toBe(fresh);
  });
});

describe('the first try', () => {
  const first = run(edit(1_000, 9), edit(3_000, 9, 1), arrives(6), edit(8_000, 9, 1, 2));

  it('is the first complete valid answer, with the time it took', () => {
    expect(first).toMatchObject({ phase: 'polishing', first: { value: 12, timeMs: 7_000 }, edits: 0 });
    expect(first.best).toEqual({ value: 12, answer: [9, 1, 2] });
  });

  it('lets the gap appear', () => {
    expect(liveGap(first, 'lower')).toMatchObject({ outcome: 'behind', ratio: 1, rank: 1 });
  });

  it('stays what it was while the player improves', () => {
    const better = session.reduce(first, edit(9_000, 8, 1, 2));
    expect(better.first).toEqual({ value: 12, timeMs: 7_000 });
    expect(better.best?.value).toBe(11);
  });
});

describe('polishing', () => {
  const start = run(arrives(6), edit(0, 9, 1, 2));

  it('counts the changes that give a complete valid answer', () => {
    let state = session.reduce(start, edit(1, 9, 2, 1));
    state = session.reduce(state, edit(2, 9, 2));
    state = session.reduce(state, edit(3, 9, 2, 2));
    expect(state.edits).toBe(1);
    expect(liveGap(state, 'lower')).toBeNull();
    state = session.reduce(state, edit(4, 7, 2, 1));
    expect(state.edits).toBe(2);
    expect(liveGap(state, 'lower')?.ratio).toBeCloseTo(10 / 6 - 1);
  });

  it('undoes and redoes without losing the best answer or counting an edit', () => {
    let state = session.reduce(start, edit(1, 5, 1, 2));
    state = session.reduce(state, { type: 'undo', at: 2 });
    expect(currentAnswer(state)).toEqual([9, 1, 2]);
    expect(state.evaluation.value).toBe(12);
    expect(state.best?.value).toBe(8);
    expect(state.edits).toBe(1);
    state = session.reduce(state, { type: 'redo', at: 3 });
    expect(currentAnswer(state)).toEqual([5, 1, 2]);
    expect(state.edits).toBe(1);
    expect(canRedo(state)).toBe(false);
    expect(session.reduce(state, { type: 'redo', at: 4 })).toBe(state);
  });

  it('starts over in one step that can be undone', () => {
    const state = session.reduce(start, { type: 'reset', at: 1 });
    expect(currentAnswer(state)).toEqual([]);
    expect(state.phase).toBe('polishing');
    expect(currentAnswer(session.reduce(state, { type: 'undo', at: 2 }))).toEqual([9, 1, 2]);
  });

  it('forgets what was undone when something new is done', () => {
    let state = session.reduce(start, edit(1, 5, 1, 2));
    state = session.reduce(state, { type: 'undo', at: 2 });
    state = session.reduce(state, edit(3, 7, 1, 2));
    expect(canRedo(state)).toBe(false);
    expect(state.answers).toEqual([[], [9, 1, 2], [7, 1, 2]]);
  });

  it('keeps a long history short', () => {
    let state = session.initial(TODAY);
    for (let i = 0; i < HISTORY_LIMIT + 50; i++) state = session.reduce(state, edit(i, i));
    expect(state.answers).toHaveLength(HISTORY_LIMIT);
    expect(currentAnswer(state)).toEqual([HISTORY_LIMIT + 49]);
    let steps = 0;
    while (canUndo(state)) {
      state = session.reduce(state, { type: 'undo', at: 0 });
      steps += 1;
    }
    expect(steps).toBe(HISTORY_LIMIT - 1);
  });

  it('does not alter the answers it was given', () => {
    const answer = Object.freeze([9, 1, 2]);
    const state = run({ type: 'edit', answer, at: 0 }, edit(1, 8, 1, 2), { type: 'undo', at: 2 });
    expect(currentAnswer(state)).toBe(answer);
  });
});

describe('the end', () => {
  it('comes by itself when the player ties par', () => {
    const state = run(arrives(6), edit(0, 9, 1, 2), edit(30_000, 3, 1, 2));
    expect(state.phase).toBe('done');
    expect(state.result).toMatchObject({
      outcome: 'tie',
      value: 6,
      par: 6,
      gap: 0,
      rank: 5,
      edits: 1,
      timeMs: 30_000,
      first: { value: 12, gap: 1, rank: 1, timeMs: 0 },
    });
  });

  it('comes by itself when the player beats par, on the first try too', () => {
    const state = run(arrives(10), edit(0, 1), edit(4_000, 1, 2, 3));
    expect(state).toMatchObject({ phase: 'done', edits: 0 });
    expect(state.result).toMatchObject({ outcome: 'beat', value: 6, par: 10, gap: -0.4, rank: 5, timeMs: 4_000 });
  });

  it('comes when a par arrives late that was tied already', () => {
    const state = run(edit(0, 1), edit(5_000, 1, 2, 3), edit(6_000, 1, 2, 7), arrives(6, 9_000));
    expect(state).toMatchObject({ phase: 'done' });
    expect(state.result).toMatchObject({ outcome: 'tie', value: 6, edits: 1 });
    // The board shows the answer the result is about, not the worse one that was on it.
    expect(currentAnswer(state)).toEqual([1, 2, 3]);
    expect(state.evaluation.value).toBe(6);
  });

  it('comes when the player asks for optimaru\u2019s answer, with their best answer', () => {
    const state = run(arrives(6), edit(0, 9, 1, 2), edit(1, 5, 1, 2), edit(2, 8, 1, 2), { type: 'reveal', at: 10_000 });
    expect(state.result).toMatchObject({ outcome: 'behind', value: 8, rank: 1, edits: 2, timeMs: 10_000 });
    expect(currentAnswer(state)).toEqual([5, 1, 2]);
  });

  it('has nothing to compare when the player had no answer yet', () => {
    const state = run(arrives(6), edit(0, 9), { type: 'reveal', at: 5_000 });
    expect(state.result).toMatchObject({ outcome: 'unfinished', value: null, par: 6, gap: null, rank: 0, first: null });
    expect(currentAnswer(state)).toEqual([9]);
  });

  it('waits for a par that is on its way', () => {
    const state = run(edit(0, 9, 1, 2));
    expect(canReveal(state)).toBe(false);
    expect(session.reduce(state, { type: 'reveal', at: 1 })).toBe(state);
  });

  it('is final: nothing on the board moves any more', () => {
    const state = run(arrives(6), edit(0, 9, 1, 2), { type: 'reveal', at: 1 });
    expect(session.reduce(state, edit(2, 3, 1, 2))).toBe(state);
    expect(session.reduce(state, { type: 'undo', at: 2 })).toBe(state);
    expect(session.reduce(state, { type: 'reset', at: 2 })).toBe(state);
    expect(session.reduce(state, { type: 'reveal', at: 2 })).toBe(state);
    expect(elapsedMs(session.reduce(state, { type: 'resume', at: 50_000 }), 90_000)).toBe(1);
  });
});

describe('asking optimaru to fill in the rest', () => {
  it('is counted once for every answer asked about', () => {
    const state = run(arrives(6), edit(0, 9), asks(9), asks(9), edit(1, 9, 2), asks(9, 2), undo(2), asks(9));
    expect(state.asked).toEqual([[9], [9, 2]]);
    expect(state).toMatchObject({ phase: 'building', first: null, best: null });
    const done = [edit(3, 9, 1, 2), reveal(4)].reduce(session.reduce, state);
    // It was help on the way: the rank is the player's own all the same.
    expect(done.result).toMatchObject({ outcome: 'behind', value: 12, rank: 1, asked: 2 });
    // Looking back afterwards is not.
    expect(session.reduce(done, asks(9, 1, 2))).toBe(done);
  });

  it('is not mentioned where nobody asked', () => {
    expect(run(arrives(6), edit(0, 9, 1, 2), reveal(1)).result).not.toHaveProperty('asked');
  });
});

describe('taking what optimaru filled in', () => {
  it('is one undo step, and neither a first try nor a best answer', () => {
    const own = run(arrives(6), edit(0, 9), asks(9));
    const state = session.reduce(own, takes(5_000, 9, 1, 2));
    expect(currentAnswer(state)).toEqual([9, 1, 2]);
    expect(isJoint(state)).toBe(true);
    expect(state).toMatchObject({ phase: 'polishing', first: null, best: null, edits: 0 });
    expect(liveGap(state, 'lower')?.outcome).toBe('behind');
    const back = session.reduce(state, undo(6_000));
    expect(currentAnswer(back)).toEqual([9]);
    expect(isJoint(back)).toBe(false);
    // The number is out now, and so is par.
    expect(back.phase).toBe('polishing');
    // Goes on alone: the first try is the player's, and so is the result.
    const alone = [edit(7_000, 9, 1), edit(9_000, 9, 1, 3), reveal(9_500)].reduce(session.reduce, back);
    expect(alone.first).toEqual({ value: 13, timeMs: 9_000 });
    expect(alone.result).toMatchObject({ outcome: 'behind', value: 13, asked: 1 });
  });

  it('makes a joint result: no rank, and what was the player\u2019s own beside it', () => {
    const state = run(
      arrives(6),
      edit(0, 9, 1, 2),
      asks(9, 1, 2),
      takes(1_000, 5, 1, 2),
      edit(2_000, 5, 1, 3),
      edit(4_000, 7, 1, 3)
    );
    expect(isJoint(state)).toBe(true);
    const { result, answers, cursor } = session.reduce(state, reveal(5_000));
    expect(result).toMatchObject({
      outcome: 'joint',
      value: 8,
      gap: 2 / 6,
      rank: 0,
      first: { value: 12, rank: 1 },
      edits: 0,
      asked: 1,
    });
    // Its best, not its last.
    expect(answers[cursor]).toEqual([5, 1, 2]);
  });

  it('never ends the attempt by itself, even at par: the player may still undo it', () => {
    const taken = run(edit(0, 1), asks(1), takes(1, 1, 2, 3), arrives(6));
    expect(taken).toMatchObject({ phase: 'polishing', result: null });
    expect(session.reduce(taken, reveal(2)).result).toMatchObject({ outcome: 'joint', gap: 0, rank: 0, first: null });
    const alone = [undo(2), edit(3, 1, 2), edit(4, 1, 2, 3)].reduce(session.reduce, taken);
    expect(alone.result).toMatchObject({ outcome: 'tie', rank: 5, asked: 1 });
  });

  it('does not count when it was undone or started over', () => {
    const taken = run(arrives(6), edit(0, 9, 1, 2), asks(9, 1, 2), takes(1, 5, 1, 2));
    expect([undo(2), reveal(3)].reduce(session.reduce, taken).result).toMatchObject({ outcome: 'behind', value: 12 });
    const over = session.reduce(taken, { type: 'reset', at: 2 });
    expect(isJoint(over)).toBe(false);
    expect([edit(3, 8, 1, 2), reveal(4)].reduce(session.reduce, over).result).toMatchObject({
      outcome: 'behind',
      value: 11,
    });
    // Taken apart by hand down to nothing is starting over as well.
    expect(isJoint([edit(3, 5), edit(4)].reduce(session.reduce, taken))).toBe(false);
  });

  it('gives way to an answer of the player\u2019s own that is as good', () => {
    const state = run(arrives(6), edit(0, 5, 1, 2), edit(1, 9, 1, 2), asks(9, 1, 2), takes(2, 1, 2, 5), reveal(3));
    expect(state.result).toMatchObject({ outcome: 'behind', value: 8, edits: 1 });
    expect(currentAnswer(state)).toEqual([5, 1, 2]);
    expect(isJoint(state)).toBe(false);
  });

  it('is nothing when it is the answer on the board', () => {
    const state = run(arrives(6), edit(0, 9, 1, 2), asks(9, 1, 2));
    expect(session.reduce(state, takes(1, 9, 1, 2))).toBe(state);
  });

  it('is over with the attempt', () => {
    const done = run(arrives(6), edit(0, 9, 1, 2), reveal(1));
    expect(session.reduce(done, takes(2, 5, 1, 2))).toBe(done);
    const again = [{ type: 'again' } as const, edit(3, 4)].reduce(session.reduce, done);
    expect(again).toMatchObject({ asked: [], practice: true });
  });

  it('can be finished when the engine is gone after a reload', () => {
    const taken = run(edit(0, 9), asks(9), takes(1, 9, 1, 2), { type: 'parFailed', reason: 'unavailable' });
    expect(canReveal(taken)).toBe(true);
    expect(session.reduce(taken, reveal(2)).result).toMatchObject({
      outcome: 'joint',
      value: 12,
      par: null,
      gap: null,
    });
    expect(canReveal(session.reduce(taken, undo(2)))).toBe(false);
  });

  it('keeps its place in a long history', () => {
    let state = run(arrives(6), edit(0, 9), asks(9), takes(1, 9, 1, 2));
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) state = session.reduce(state, edit(i, i + 10));
    expect(state.joint).toHaveLength(HISTORY_LIMIT);
    expect(isJoint(state)).toBe(true);
  });
});

describe('without an engine', () => {
  const failed: SessionAction<Numbers> = { type: 'parFailed', reason: 'unavailable' };

  it('the board is played and finished all the same', () => {
    let state = run(edit(0, 9), failed);
    expect(canReveal(state)).toBe(false);
    state = session.reduce(state, edit(1_000, 9, 1, 2));
    expect(state.phase).toBe('polishing');
    expect(liveGap(state, 'lower')).toBeNull();
    expect(canReveal(state)).toBe(true);
    state = session.reduce(state, { type: 'reveal', at: 2_000 });
    expect(state.result).toMatchObject({ outcome: 'solo', value: 12, par: null, gap: null, rank: 0, engine: null });
    expect(state.result?.first).toMatchObject({ value: 12, gap: null, rank: 0 });
  });

  it('a failure after the answer changes nothing', () => {
    const state = run(arrives(6));
    expect(session.reduce(state, failed)).toBe(state);
  });
});

describe('the clock', () => {
  it('runs from the first move and only while the page is seen', () => {
    let state = run({ type: 'resume', at: 1_000 });
    expect(state.clock.since).toBeNull();
    state = session.reduce(state, edit(5_000, 9));
    expect(elapsedMs(state, 8_000)).toBe(3_000);
    state = session.reduce(state, { type: 'pause', at: 8_000 });
    expect(elapsedMs(state, 60_000)).toBe(3_000);
    state = session.reduce(state, { type: 'resume', at: 60_000 });
    state = session.reduce(state, edit(62_000, 9, 1, 2));
    expect(state.first?.timeMs).toBe(5_000);
  });

  it('starts again with a move made while it was stopped, and never runs backwards', () => {
    let state = run(edit(10_000, 9), { type: 'pause', at: 11_000 }, edit(20_000, 9, 1));
    expect(elapsedMs(state, 21_000)).toBe(2_000);
    state = session.reduce(state, { type: 'pause', at: 5_000 });
    expect(elapsedMs(state, 0)).toBe(1_000);
  });
});

describe('another go', () => {
  it('is practice on the same board, with the par that is known', () => {
    const done = run(arrives(6), edit(0, 9, 1, 2), { type: 'reveal', at: 1 });
    const state = session.reduce(done, { type: 'again' });
    expect(state).toMatchObject({ phase: 'building', practice: true, first: null, result: null, startedOn: TODAY });
    expect(state.par).toBe(done.par);
    expect(currentAnswer(state)).toEqual([]);
  });

  it('is offered only at the end', () => {
    const state = run(edit(0, 9));
    expect(session.reduce(state, { type: 'again' })).toBe(state);
  });
});

describe('a rematch', () => {
  const won = run(arrives(10), edit(0, 1, 2, 3));
  const started = session.reduce(won, { type: 'rematchStart', stepLimit: 1_000 });

  it('follows the engine\u2019s best on its way', () => {
    expect(started.rematch).toEqual({ status: 'running', stepLimit: 1_000, best: null });
    const best = session.reduce(started, { type: 'rematchBest', value: 9, step: 120, elapsedMs: 3 });
    expect(best.rematch).toMatchObject({ best: { value: 9, step: 120, elapsedMs: 3 } });
    const ready = session.reduce(best, { type: 'rematchDone', par: par(5) });
    expect(ready.rematch).toMatchObject({ status: 'ready', par: { value: 5 } });
    // The result stays: it was won against par.
    expect(ready.result).toBe(won.result);
  });

  it('may fail, and is not started twice at once', () => {
    expect(session.reduce(started, { type: 'rematchStart', stepLimit: 5 })).toBe(started);
    expect(session.reduce(started, { type: 'rematchFailed' }).rematch).toEqual({ status: 'failed' });
  });

  it('is only for a finished board, and its late answer does not reach the next attempt', () => {
    const playing = run(edit(0, 9));
    expect(session.reduce(playing, { type: 'rematchStart', stepLimit: 5 })).toBe(playing);
    const again = session.reduce(started, { type: 'again' });
    expect(again.rematch).toEqual({ status: 'idle' });
    for (const late of [
      { type: 'rematchBest', value: 5, step: 1, elapsedMs: 1 },
      { type: 'rematchDone', par: par(5) },
      { type: 'rematchFailed' },
    ] as const) {
      expect(session.reduce(again, late)).toBe(again);
    }
  });
});

describe('a game where more is better', () => {
  const upwards = createSession({ ...toy, better: 'higher' as const }, 3);
  const go = (...actions: Array<SessionAction<Numbers>>) => actions.reduce(upwards.reduce, upwards.initial(TODAY));

  it('ties and wins the other way round', () => {
    expect(go(arrives(10), edit(0, 1, 2, 3)).phase).toBe('polishing');
    expect(go(arrives(10), edit(0, 1, 2, 7)).result?.outcome).toBe('tie');
    expect(go(arrives(10), edit(0, 1, 2, 9)).result).toMatchObject({ outcome: 'beat', gap: 0.2 });
    const state = go(arrives(10), edit(0, 1, 2, 5), edit(1, 1, 2, 4), { type: 'reveal', at: 2 });
    expect(state.result).toMatchObject({ outcome: 'behind', value: 8, gap: -0.2 });
  });
});

describe('a stored attempt', () => {
  const states: Record<string, SessionState<Numbers>> = {
    fresh: session.initial(TODAY),
    building: run(edit(0, 9), edit(1_000, 9, 1)),
    polishing: run(edit(0, 9, 1, 2), edit(1_000, 8, 1, 2), { type: 'undo', at: 2_000 }),
    'started over': run(edit(0, 9, 1, 2), { type: 'reset', at: 1_000 }),
    done: run(arrives(6), edit(0, 9, 1, 2), { type: 'reveal', at: 1_000 }),
    'looked at': run(arrives(6), edit(0, 9), { type: 'reveal', at: 1_000 }),
    practice: run(arrives(6), edit(0, 9, 1, 2), { type: 'reveal', at: 1 }, { type: 'again' }, edit(5, 4)),
    asked: run(edit(0, 9), asks(9), edit(1_000, 9, 1)),
    taken: run(edit(0, 9), asks(9), takes(1_000, 9, 1, 2)),
    'taken and undone': run(edit(0, 9), asks(9), takes(1_000, 9, 1, 2), undo(2_000), edit(2_500, 9, 1)),
    'finished together': run(arrives(6), edit(0, 9), asks(9), takes(1_000, 9, 1, 2), reveal(2_000)),
    'finished together, after a first try': run(
      arrives(6),
      edit(0, 9, 1, 2),
      asks(9, 1, 2),
      takes(1_000, 5, 1, 2),
      reveal(2_000)
    ),
  };

  for (const [name, state] of Object.entries(states)) {
    it(`comes back as it was: ${name}`, () => {
      const stored: unknown = JSON.parse(JSON.stringify(session.snapshot(state, 3_000)));
      const back = session.restore(stored);
      expect(back).not.toBeNull();
      const { par: _par, clock: _clock, rematch: _rematch, ...rest } = state;
      expect(back).toMatchObject(rest);
      expect(elapsedMs(back!, 777_777)).toBe(elapsedMs(state, 3_000));
      expect(back!.clock.since).toBeNull();
      expect(back!.par).toEqual({ status: 'pending' });
    });
  }

  it('is refused when it is not one of this board', () => {
    const good = session.snapshot(states.polishing!, 3_000);
    const wrong: Array<Record<string, unknown>> = [
      { v: 2 },
      { phase: 'over' },
      { answers: [] },
      { answers: [[1, 2, 3, 4]] },
      { answers: 'none' },
      { answers: Array.from({ length: HISTORY_LIMIT + 1 }, () => []) },
      { cursor: 9 },
      { cursor: 0.5 },
      { edits: -1 },
      { activeMs: 'long' },
      { startedOn: 'today' },
      { practice: 1 },
      { first: null },
      { best: null },
      { phase: 'building' },
      { phase: 'done', result: null },
      // Numbers are scored again: a stored one that is better than its answer is a hand edit.
      { best: { value: 1, answer: [8, 1, 2] } },
      { best: { value: 11, answer: [8, 1] } },
      { joint: [true] },
      { joint: [0, 0, 1] },
      { asked: [[1, 2, 3, 4]] },
    ];
    for (const change of wrong) expect(session.restore({ ...good, ...change }), JSON.stringify(change)).toBeNull();
    for (const other of [null, undefined, 5, 'x', [], {}]) expect(session.restore(other)).toBeNull();
    expect(session.restore(good)).not.toBeNull();
    // Nor is a joint result whose number is not that of its answer.
    const together = session.snapshot(states['finished together']!, 3_000);
    expect(session.restore({ ...together, result: { ...together.result, value: 1 } })).toBeNull();
    // A board without a first try is polished only after a filled answer was taken.
    const taken = session.snapshot(states.taken!, 3_000);
    expect(session.restore({ ...taken, asked: undefined })).toBeNull();
  });

  it('of a visit before there was anything to ask comes back too', () => {
    const { asked, joint, ...before } = session.snapshot(states.polishing!, 3_000);
    expect([asked, joint]).toEqual([undefined, undefined]);
    expect(session.restore(before)).toMatchObject({ asked: [], joint: [false, false, false] });
  });
});
