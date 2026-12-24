// One attempt at one board, as a pure state machine. No clock, no storage, no engine in here: every action
// carries the time it happened and the facts it brings, so the whole life of an attempt can be replayed in a
// test. src/lib/play.ts drives it with the real engine, storage and clock.
//
//   building   the player makes a first complete, valid answer. Their own number is live; par is hidden.
//   polishing  the first try is recorded and the gap to par is live. Changes that give a complete valid
//              answer are counted; undo, redo and reset always work.
//   done       the attempt is over: the player asked for optimaru's answer, or tied or beat par. The result
//              is fixed. "Play again" starts a practice attempt at the same board.
//
// On the way the player may ask what comes out when their decisions stay and optimaru makes the rest ("Optimize from
// here", src/lib/fill.ts). The session keeps what is due to the result: how often that was, and which answers are not
// the player's alone, because the filled one was taken. Such an answer never ends the attempt by itself, and it is
// neither the first try nor the best one.
//
// Par may arrive at any moment (the engine runs in the background) or not at all (the engine cannot start):
// the board is playable in every case.
import type { DateKey } from '@/lib/daily';
import { isDateKey } from '@/lib/daily';
import type { Evaluation, GameModel } from '@/lib/game';
import type { EngineFacts, PlayResult } from '@/lib/result';
import { isPlayResult } from '@/lib/result';
import type { Gap } from '@/lib/scoring';
import { atLeastAsGood, gapTo, strictlyBetter } from '@/lib/scoring';

export type Phase = 'building' | 'polishing' | 'done';

/** One of the engine's new-best answers on its way to par, for the replay. */
export interface ParFrame<Answer> {
  step: number;
  /** Milliseconds into the solve, measured inside the engine. */
  elapsedMs: number;
  /** The frame's number; null when that intermediate answer was not complete and valid yet. */
  value: number | null;
  answer: Answer;
}

/** The engine's answer to a board: the best one, where the level asks for several solves (Level.parSeeds). */
export interface Par<Answer> {
  value: number;
  answer: Answer;
  /** The new-best answers of the solve that found it, in order; the last one is `answer`. */
  frames: ParFrame<Answer>[];
  engine: EngineFacts;
}

/**
 * Why there is no par.
 * - 'unavailable': the engine could not start or failed on this device.
 * - 'mismatch': the engine answered, but its score and the game's own disagree, so nothing is shown.
 */
export type ParFailure = 'unavailable' | 'mismatch';

export type ParState<Answer> =
  { status: 'pending' } | { status: 'ready'; par: Par<Answer> } | { status: 'failed'; reason: ParFailure };

/** The engine's second go with more steps, after the player beat par. */
export type RematchState<Answer> =
  | { status: 'idle' }
  | {
      status: 'running';
      /** Of all its solves together, like the figures of EngineFacts. */
      stepLimit: number;
      /** The engine's best so far, as it reports it. */
      best: { value: number | null; step: number; elapsedMs: number } | null;
    }
  | { status: 'ready'; par: Par<Answer> }
  | { status: 'failed' };

export interface Clock {
  /** Milliseconds of play counted so far. */
  activeMs: number;
  /** When the clock was last started; null while it is stopped. */
  since: number | null;
  /** True from the player's first move. */
  started: boolean;
}

export interface SessionState<Answer> {
  phase: Phase;
  /** The undo history: answers[cursor] is the answer on the board. */
  answers: readonly Answer[];
  cursor: number;
  /** For each of `answers` whether optimaru filled in a part of it, or of one it was made from. */
  joint: readonly boolean[];
  /** evaluate() of the answer on the board. */
  evaluation: Evaluation;
  /** The first complete valid answer of this attempt that is the player's own. */
  first: { value: number; timeMs: number } | null;
  /** The best complete valid answer of the player's own: what the result is about, unless it is a joint one. */
  best: { value: number; answer: Answer } | null;
  /** Changes after the first try that gave a complete valid answer. */
  edits: number;
  /** The answers the player asked optimaru to fill in before the end, each of them once. */
  asked: readonly Answer[];
  clock: Clock;
  par: ParState<Answer>;
  /** Set when the attempt is done. */
  result: PlayResult | null;
  rematch: RematchState<Answer>;
  /** False on the first attempt at the board. Practice attempts are never recorded. */
  practice: boolean;
  /** The visitor's date when the board was first opened on this device. */
  startedOn: DateKey;
}

export type SessionAction<Answer> =
  /** The board committed a new answer. */
  | { type: 'edit'; answer: Answer; at: number }
  | { type: 'undo'; at: number }
  | { type: 'redo'; at: number }
  /** Back to the empty answer (one undo step, like any change). */
  | { type: 'reset'; at: number }
  /** The player was told what comes out when `answer` stays as it is and optimaru makes the rest. */
  | { type: 'asked'; answer: Answer }
  /** The player takes the answer that optimaru filled in (one undo step). */
  | { type: 'take'; answer: Answer; at: number }
  | { type: 'par'; par: Par<Answer>; at: number }
  | { type: 'parFailed'; reason: ParFailure }
  /** "Show optimaru's answer" (or "Finish" when there is no par). */
  | { type: 'reveal'; at: number }
  /** A practice attempt at the same board. */
  | { type: 'again' }
  /** The page was hidden or shown: the player's clock stops and starts. */
  | { type: 'pause'; at: number }
  | { type: 'resume'; at: number }
  | { type: 'rematchStart'; stepLimit: number }
  | { type: 'rematchBest'; value: number | null; step: number; elapsedMs: number }
  | { type: 'rematchDone'; par: Par<Answer> }
  | { type: 'rematchFailed' };

/** How many answers the undo history keeps. */
export const HISTORY_LIMIT = 200;

/** The steps of a rematch: ten times the level's par steps. */
export const REMATCH_FACTOR = 10;

export interface Session<Answer> {
  initial(startedOn: DateKey): SessionState<Answer>;
  reduce(state: SessionState<Answer>, action: SessionAction<Answer>): SessionState<Answer>;
  /** The state as plain data for storage. */
  snapshot(state: SessionState<Answer>, at: number): SessionSnapshot;
  /** A stored snapshot as a state, or null when it is not one of this board. Par is not stored with it. */
  restore(raw: unknown): SessionState<Answer> | null;
}

/** What is stored of an attempt in progress. */
export interface SessionSnapshot {
  v: 1;
  phase: Phase;
  answers: unknown[];
  cursor: number;
  first: { value: number; timeMs: number } | null;
  best: { value: number; answer: unknown } | null;
  edits: number;
  activeMs: number;
  result: PlayResult | null;
  practice: boolean;
  startedOn: DateKey;
  /** Only where there is something to say: optimaru was asked, a filled answer was taken. */
  asked?: unknown[];
  joint?: boolean[];
}

function sameAnswer(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function isScored(evaluation: Evaluation): evaluation is Evaluation & { value: number } {
  return evaluation.complete && evaluation.valid && evaluation.value !== null;
}

/** The player's time so far, in milliseconds. */
export function elapsedMs(state: { clock: Clock }, at: number): number {
  const { activeMs, since } = state.clock;
  return activeMs + (since === null ? 0 : Math.max(0, at - since));
}

/** The answer on the board. */
export function currentAnswer<Answer>(state: SessionState<Answer>): Answer {
  return state.answers[state.cursor] as Answer;
}

/** Whether optimaru filled in a part of the answer on the board. */
export function isJoint(state: SessionState<unknown>): boolean {
  return state.joint[state.cursor] === true;
}

export function canUndo(state: SessionState<unknown>): boolean {
  return state.phase !== 'done' && state.cursor > 0;
}

export function canRedo(state: SessionState<unknown>): boolean {
  return state.phase !== 'done' && state.cursor < state.answers.length - 1;
}

/**
 * The gap of the answer on the board to par, once it may be shown: after the first try, with a par, for a
 * complete valid answer.
 */
export function liveGap(state: SessionState<unknown>, better: 'lower' | 'higher'): Gap | null {
  if (state.phase === 'building' || state.par.status !== 'ready' || !isScored(state.evaluation)) return null;
  return gapTo(state.evaluation.value, state.par.par.value, better);
}

/** Whether "show optimaru's answer" (or "finish") can be pressed now. */
export function canReveal(state: SessionState<unknown>): boolean {
  if (state.phase === 'done') return false;
  if (state.par.status === 'pending') return false;
  // Without a par there is something to finish only once there is an answer.
  if (state.par.status === 'failed') return state.best !== null || (isJoint(state) && isScored(state.evaluation));
  return true;
}

export function createSession<Instance, Answer>(
  model: Pick<GameModel<Instance, Answer>, 'evaluate' | 'emptyAnswer' | 'readAnswer' | 'better'>,
  instance: Instance
): Session<Answer> {
  const empty = model.emptyAnswer(instance);

  function initial(startedOn: DateKey): SessionState<Answer> {
    return {
      phase: 'building',
      answers: [empty],
      cursor: 0,
      joint: [false],
      evaluation: model.evaluate(instance, empty),
      first: null,
      best: null,
      edits: 0,
      asked: [],
      clock: { activeMs: 0, since: null, started: false },
      par: { status: 'pending' },
      result: null,
      rematch: { status: 'idle' },
      practice: false,
      startedOn,
    };
  }

  function running(clock: Clock, at: number): Clock {
    return clock.since === null ? { ...clock, since: at, started: true } : clock;
  }

  function stopped(clock: Clock, at: number): Clock {
    return clock.since === null
      ? clock
      : { ...clock, activeMs: clock.activeMs + Math.max(0, at - clock.since), since: null };
  }

  /** Puts `answer` on the board as a new history entry and scores it. */
  function place(state: SessionState<Answer>, answer: Answer, at: number, shared: boolean): SessionState<Answer> {
    const answers = [...state.answers.slice(0, state.cursor + 1), answer].slice(-HISTORY_LIMIT);
    const joint = [...state.joint.slice(0, state.cursor + 1), shared].slice(-HISTORY_LIMIT);
    const clock = running(state.clock, at);
    const evaluation = model.evaluate(instance, answer);
    let { phase, first, best, edits } = state;
    if (isScored(evaluation)) {
      phase = 'polishing';
      if (!shared) {
        if (first === null) first = { value: evaluation.value, timeMs: elapsedMs({ clock }, at) };
        else edits += 1;
        if (best === null || strictlyBetter(evaluation.value, best.value, model.better)) {
          best = { value: evaluation.value, answer };
        }
      }
    }
    return { ...state, answers, joint, cursor: answers.length - 1, evaluation, phase, first, best, edits, clock };
  }

  /** Moves along the history without changing it. */
  function show(state: SessionState<Answer>, cursor: number, at: number): SessionState<Answer> {
    const answer = state.answers[cursor] as Answer;
    return { ...state, cursor, evaluation: model.evaluate(instance, answer), clock: running(state.clock, at) };
  }

  /**
   * The answer the attempt comes to: the player's best. With a joint one on the board it is the best of those made since
   * the filled answer was taken, unless the player's own is as good. One that was undone does not count.
   */
  function finalOf(state: SessionState<Answer>): { value: number; answer: Answer; shared: boolean } | null {
    let final = state.best && { ...state.best, shared: false };
    for (let i = state.cursor; i >= 0 && state.joint[i]; i--) {
      const answer = state.answers[i] as Answer;
      const evaluation = model.evaluate(instance, answer);
      if (!isScored(evaluation)) continue;
      if (final === null || strictlyBetter(evaluation.value, final.value, model.better)) {
        final = { value: evaluation.value, answer, shared: true };
      }
    }
    return final;
  }

  function finish(state: SessionState<Answer>, at: number): SessionState<Answer> {
    const par = state.par.status === 'ready' ? state.par.par : null;
    const { first } = state;
    const final = finalOf(state);
    const shared = final?.shared === true;
    const gap = final && par ? gapTo(final.value, par.value, model.better) : null;
    const firstGap = first && par ? gapTo(first.value, par.value, model.better) : null;
    const clock = stopped(state.clock, at);
    const result: PlayResult = {
      outcome: shared ? 'joint' : par === null ? 'solo' : gap === null ? 'unfinished' : gap.outcome,
      value: final ? final.value : null,
      par: par ? par.value : null,
      gap: gap ? gap.ratio : null,
      rank: gap && !shared ? gap.rank : 0,
      first: first
        ? {
            value: first.value,
            gap: firstGap ? firstGap.ratio : null,
            rank: firstGap ? firstGap.rank : 0,
            timeMs: first.timeMs,
          }
        : null,
      edits: state.edits,
      timeMs: clock.activeMs,
      engine: par ? par.engine : null,
      ...(state.asked.length > 0 && { asked: state.asked.length }),
    };
    // The board ends on the answer the result is about.
    let { answers, joint, cursor, evaluation } = state;
    if (final && !sameAnswer(answers[cursor], final.answer)) {
      answers = [...answers.slice(0, cursor + 1), final.answer].slice(-HISTORY_LIMIT);
      joint = [...joint.slice(0, cursor + 1), shared].slice(-HISTORY_LIMIT);
      cursor = answers.length - 1;
      evaluation = model.evaluate(instance, final.answer);
    }
    return { ...state, phase: 'done', answers, joint, cursor, evaluation, clock, result };
  }

  /** Tying or beating par ends the attempt by itself. */
  function settle(state: SessionState<Answer>, at: number): SessionState<Answer> {
    if (state.phase !== 'polishing' || state.par.status !== 'ready' || state.best === null) return state;
    return atLeastAsGood(state.best.value, state.par.par.value, model.better) ? finish(state, at) : state;
  }

  function reduce(state: SessionState<Answer>, action: SessionAction<Answer>): SessionState<Answer> {
    switch (action.type) {
      case 'edit': {
        if (state.phase === 'done' || sameAnswer(currentAnswer(state), action.answer)) return state;
        // What is made of a joint answer is one too, until nothing of it is left.
        const shared = isJoint(state) && !sameAnswer(action.answer, empty);
        return settle(place(state, action.answer, action.at, shared), action.at);
      }
      case 'reset': {
        if (state.phase === 'done' || sameAnswer(currentAnswer(state), empty)) return state;
        return place(state, empty, action.at, false);
      }
      case 'asked': {
        // Looking back after the end is no help, and the same question twice is one.
        if (state.phase === 'done' || state.asked.some((answer) => sameAnswer(answer, action.answer))) return state;
        return { ...state, asked: [...state.asked, action.answer] };
      }
      case 'take': {
        if (state.phase === 'done' || sameAnswer(currentAnswer(state), action.answer)) return state;
        return place(state, action.answer, action.at, true);
      }
      case 'undo':
        return canUndo(state) ? show(state, state.cursor - 1, action.at) : state;
      case 'redo':
        return canRedo(state) ? show(state, state.cursor + 1, action.at) : state;
      case 'par': {
        if (state.par.status === 'ready') return state;
        return settle({ ...state, par: { status: 'ready', par: action.par } }, action.at);
      }
      case 'parFailed':
        return state.par.status === 'ready' ? state : { ...state, par: { status: 'failed', reason: action.reason } };
      case 'reveal':
        return canReveal(state) ? finish(state, action.at) : state;
      case 'again': {
        if (state.phase !== 'done') return state;
        return { ...initial(state.startedOn), par: state.par, practice: true };
      }
      case 'pause':
        return { ...state, clock: stopped(state.clock, action.at) };
      case 'resume': {
        if (state.phase === 'done' || !state.clock.started) return state;
        return { ...state, clock: running(state.clock, action.at) };
      }
      case 'rematchStart': {
        if (state.phase !== 'done' || state.rematch.status === 'running') return state;
        return { ...state, rematch: { status: 'running', stepLimit: action.stepLimit, best: null } };
      }
      case 'rematchBest': {
        if (state.rematch.status !== 'running') return state;
        const best = { value: action.value, step: action.step, elapsedMs: action.elapsedMs };
        return { ...state, rematch: { ...state.rematch, best } };
      }
      case 'rematchDone':
        return state.rematch.status === 'running' ? { ...state, rematch: { status: 'ready', par: action.par } } : state;
      case 'rematchFailed':
        return state.rematch.status === 'running' ? { ...state, rematch: { status: 'failed' } } : state;
    }
  }

  function snapshot(state: SessionState<Answer>, at: number): SessionSnapshot {
    return {
      v: 1,
      phase: state.phase,
      answers: [...state.answers],
      cursor: state.cursor,
      first: state.first,
      best: state.best,
      edits: state.edits,
      activeMs: elapsedMs(state, at),
      result: state.result,
      practice: state.practice,
      startedOn: state.startedOn,
      ...(state.asked.length > 0 && { asked: [...state.asked] }),
      ...(state.joint.includes(true) && { joint: [...state.joint] }),
    };
  }

  function restore(raw: unknown): SessionState<Answer> | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const snap = raw as Partial<SessionSnapshot>;
    if (snap.v !== 1 || !Array.isArray(snap.answers) || snap.answers.length === 0) return null;
    if (snap.phase !== 'building' && snap.phase !== 'polishing' && snap.phase !== 'done') return null;
    if (snap.answers.length > HISTORY_LIMIT) return null;
    const read = (list: readonly unknown[]): Answer[] | null => {
      const all: Answer[] = [];
      for (const item of list) {
        const answer = model.readAnswer(instance, item);
        if (answer === null) return null;
        all.push(answer);
      }
      return all;
    };
    const answers = read(snap.answers);
    const asked = read(Array.isArray(snap.asked) ? snap.asked : []);
    if (answers === null || asked === null) return null;
    const joint: unknown = snap.joint ?? answers.map(() => false);
    if (!Array.isArray(joint) || joint.length !== answers.length) return null;
    if (!joint.every((one): one is boolean => typeof one === 'boolean')) return null;
    const cursor = snap.cursor;
    if (typeof cursor !== 'number' || !Number.isInteger(cursor) || cursor < 0 || cursor >= answers.length) return null;
    if (!isDateKey(snap.startedOn) || typeof snap.practice !== 'boolean') return null;
    if (typeof snap.edits !== 'number' || !Number.isInteger(snap.edits) || snap.edits < 0) return null;
    if (typeof snap.activeMs !== 'number' || !Number.isFinite(snap.activeMs) || snap.activeMs < 0) return null;

    // The first try and the best answer are scored again, so nothing stored is trusted for a number.
    let first: SessionState<Answer>['first'] = null;
    if (snap.first !== null && snap.first !== undefined) {
      const { value, timeMs } = snap.first;
      if (!Number.isSafeInteger(value) || typeof timeMs !== 'number' || !Number.isFinite(timeMs) || timeMs < 0) {
        return null;
      }
      first = { value, timeMs };
    }
    let best: SessionState<Answer>['best'] = null;
    if (snap.best !== null && snap.best !== undefined) {
      const answer = model.readAnswer(instance, snap.best.answer);
      if (answer === null) return null;
      const evaluation = model.evaluate(instance, answer);
      if (!isScored(evaluation) || evaluation.value !== snap.best.value) return null;
      best = { value: evaluation.value, answer };
    }
    // A first try and a best answer come and go together, and the phase follows them. Polishing without a first try is
    // that of a filled answer, and nobody gets one without asking.
    if ((first === null) !== (best === null)) return null;
    if (snap.phase === 'building' && first !== null) return null;
    if (snap.phase === 'polishing' && first === null && asked.length === 0) return null;
    const evaluation = model.evaluate(instance, answers[cursor] as Answer);
    let result: PlayResult | null = null;
    if (snap.phase === 'done') {
      if (!isPlayResult(snap.result)) return null;
      result = snap.result;
      const value = result.outcome === 'joint' ? evaluation.value : best && best.value;
      if (result.value !== value) return null;
    }
    return {
      phase: snap.phase,
      answers,
      cursor,
      joint,
      evaluation,
      first,
      best,
      edits: snap.edits,
      asked,
      clock: { activeMs: snap.activeMs, since: null, started: snap.activeMs > 0 || answers.length > 1 },
      par: { status: 'pending' },
      result,
      rematch: { status: 'idle' },
      practice: snap.practice,
      startedOn: snap.startedOn,
    };
  }

  return { initial, reduce, snapshot, restore };
}
