// The result of one attempt at a board: what the result card shows, what the share text says and what is
// kept in local storage. Plain data that survives JSON.
import type { Rank } from '@/lib/scoring';

/**
 * How an attempt ended.
 * - 'beat', 'tie', 'behind': the player's final answer against par.
 * - 'joint': optimaru filled in a part of the final answer ("Optimize from here", taken), so it earns no rank.
 * - 'unfinished': the player asked for optimaru's answer before finishing an answer of their own.
 * - 'solo': the engine could not run on this device, so there is no par and no comparison.
 */
export type ResultOutcome = 'beat' | 'tie' | 'behind' | 'joint' | 'unfinished' | 'solo';

/**
 * What the engine did for the par of a board, measured on this device. Where par is the best of several solves
 * (Level.parSeeds), the figures are those of all of them together.
 */
export interface EngineFacts {
  /** Search steps done. */
  steps: number;
  /** The step limit it was given. */
  stepLimit: number;
  /** Milliseconds inside the engine's solve calls, added up as if they had run one after the other. */
  elapsedMs: number;
  /** True when the time cap stopped a solve before its step limit: par is then this device's own. */
  limitedByTime: boolean;
  /** The optimaru release of the engine module. */
  version: string;
  /** How many solves par is the best of, and the seed of the one whose answer it is. Absent: a single one, seed 0. */
  solves?: number;
  seed?: number;
}

export interface FirstTry {
  /** The number of the first complete valid answer that is the player's own. */
  value: number;
  /** Its gap to par, (value - par) / |par|; null without a par. */
  gap: number | null;
  rank: Rank | 0;
  /** The player's time until it, in milliseconds. */
  timeMs: number;
}

export interface PlayResult {
  outcome: ResultOutcome;
  /** The final number, the player's or (when 'joint') the one of both; null when 'unfinished'. */
  value: number | null;
  /** Par; null when 'solo'. */
  par: number | null;
  /** (value - par) / |par|; null without both numbers. */
  gap: number | null;
  /** 0 when there is nothing to rank ('joint', 'unfinished', 'solo'). */
  rank: Rank | 0;
  first: FirstTry | null;
  /** Changes that gave a complete valid answer after the first try. */
  edits: number;
  /** The player's time from the first move to the end, in milliseconds, while the page was visible. */
  timeMs: number;
  engine: EngineFacts | null;
  /** How often the player asked "Optimize from here" before the end, each answer counted once. Absent: never. */
  asked?: number;
}

const outcomes: readonly string[] = ['beat', 'tie', 'behind', 'joint', 'unfinished', 'solo'];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isNumberOrNull(value: unknown): value is number | null {
  return value === null || typeof value === 'number';
}

function isSafeOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value));
}

export function isRank(value: unknown): value is Rank | 0 {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 5;
}

export function isEngineFacts(value: unknown): value is EngineFacts {
  return (
    isRecord(value) &&
    isCount(value.steps) &&
    isCount(value.stepLimit) &&
    isCount(value.elapsedMs) &&
    typeof value.limitedByTime === 'boolean' &&
    typeof value.version === 'string' &&
    (value.solves === undefined || isCount(value.solves)) &&
    (value.seed === undefined || isCount(value.seed))
  );
}

function isFirstTry(value: unknown): value is FirstTry {
  return (
    isRecord(value) &&
    typeof value.value === 'number' &&
    Number.isSafeInteger(value.value) &&
    isNumberOrNull(value.gap) &&
    isRank(value.rank) &&
    isCount(value.timeMs)
  );
}

/** True for a result read back from storage that has every field in its place. */
export function isPlayResult(value: unknown): value is PlayResult {
  return (
    isRecord(value) &&
    typeof value.outcome === 'string' &&
    outcomes.includes(value.outcome) &&
    isSafeOrNull(value.value) &&
    isSafeOrNull(value.par) &&
    isNumberOrNull(value.gap) &&
    isRank(value.rank) &&
    (value.first === null || isFirstTry(value.first)) &&
    isCount(value.edits) &&
    isCount(value.timeMs) &&
    (value.engine === null || isEngineFacts(value.engine)) &&
    (value.asked === undefined || isCount(value.asked))
  );
}
