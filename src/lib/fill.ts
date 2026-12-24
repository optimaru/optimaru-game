// "Optimize from here": what the player has decided stays, optimaru decides the rest. Of an answer that is not finished
// there is one question: what comes out when all of it stays? Of a finished one the player says how many of its first
// decisions stay, and the difference that each of them makes to the number shows where the gap to par came from.
//
// This is the arithmetic of it: which question to put to the engine next, and what its answers say together.
// src/lib/play.ts asks them, with the seeds and the step limit of par.
import type { Better } from '@/lib/scoring';
import { strictlyBetter } from '@/lib/scoring';

/** A complete and valid answer with its number. */
export interface Scored<Answer> {
  value: number;
  answer: Answer;
}

export interface Fill<Answer> {
  /** The answer on the player's board. */
  base: Answer;
  /** How many decisions it holds. */
  count: number;
  /** Whether nothing is left to decide: then every number of kept decisions is a question, and else only `count`. */
  finished: boolean;
  /** How many of the decisions stay on the board that is shown, from the first on. */
  keep: number;
  /**
   * What is known, by the number of decisions kept. Null: the engine found no answer that breaks no rule. Of a finished
   * answer the player's own is there from the start, at `count` (unless something could still be added to it), and par
   * at 0 as soon as there is one.
   */
  known: ReadonlyMap<number, Scored<Answer> | null>;
  /** The engine did not answer: nothing more will be known. */
  failed: boolean;
}

/**
 * The best known answer that keeps the first k decisions. One that keeps more of them keeps these too, so the number
 * never gets worse with fewer decisions kept. Among equals it is the one that keeps the most.
 */
export function bestKeeping<Answer>(fill: Fill<Answer>, k: number, better: Better): Scored<Answer> | null {
  let best: Scored<Answer> | null = null;
  for (const [, found] of [...fill.known].filter(([kept]) => kept >= k).sort(([a], [b]) => b - a)) {
    if (found !== null && (best === null || strictlyBetter(found.value, best.value, better))) best = found;
  }
  return best;
}

/** The numbers of kept decisions that something is known about, in order. */
function answered(fill: Fill<unknown>): number[] {
  return [...fill.known.keys()].sort((a, b) => a - b);
}

/**
 * Whether there is nothing more to ask about k. Between two numbers of kept decisions that come to the same value
 * nothing else can come out, so what is in between need not be asked.
 */
export function isSettled(fill: Fill<unknown>, k: number, better: Better): boolean {
  if (fill.known.has(k)) return true;
  const around = answered(fill);
  const below = around.filter((kept) => kept < k).at(-1);
  const above = around.find((kept) => kept > k);
  if (below === undefined || above === undefined) return false;
  return bestKeeping(fill, below, better)?.value === bestKeeping(fill, above, better)?.value;
}

/**
 * The next question for the engine, as the number of decisions to keep: the one the player is looking at, then the
 * middle of the widest stretch that is still open. Null when there is none, or none that can be asked yet.
 */
export function nextQuestion(fill: Fill<unknown>, better: Better): number | null {
  if (fill.failed) return null;
  // Keeping nothing is par, which has its own solves.
  if (fill.keep > 0 && !isSettled(fill, fill.keep, better)) return fill.keep;
  if (!fill.finished || !fill.known.has(0)) return null;
  if (!fill.known.has(fill.count)) return fill.count;
  const around = answered(fill);
  let next: number | null = null;
  let widest = 1;
  for (let i = 1; i < around.length; i++) {
    const [from, to] = [around[i - 1] as number, around[i] as number];
    if (to - from <= widest || isSettled(fill, from + 1, better)) continue;
    next = (from + to) >> 1;
    widest = to - from;
  }
  return next;
}

/**
 * By how much each decision made the number worse, in order; null for one that is not known yet. The first is what is
 * lost when the first decision stays, compared with par.
 */
export function costs(fill: Fill<unknown>, better: Better): (number | null)[] {
  const values = Array.from({ length: fill.count + 1 }, (_, k) =>
    isSettled(fill, k, better) ? (bestKeeping(fill, k, better)?.value ?? null) : null
  );
  return values.slice(1).map((value, i) => {
    const before = values[i] as number | null;
    if (value === null || before === null) return null;
    return better === 'lower' ? value - before : before - value;
  });
}

/** The decision that cost the most, counted from 1, and the first of equals. Null while one is unknown, and if none did. */
export function costliest(list: readonly (number | null)[]): { decision: number; cost: number } | null {
  let most = 0;
  let decision = 0;
  for (const [i, cost] of list.entries()) {
    if (cost === null) return null;
    if (cost > most) [most, decision] = [cost, i + 1];
  }
  return decision === 0 ? null : { decision, cost: most };
}
