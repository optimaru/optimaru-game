// The result of one attempt at a board: what the result card shows, what the share text says and what is
// kept in local storage. Plain data that survives JSON.
import type { Rank } from '@/lib/scoring';

/**
 * How an attempt ended.
 * - 'beat', 'tie', 'behind': the player's final answer against par.
 * - 'unfinished': the player asked for optimaru's answer before finishing an answer of their own.
 * - 'solo': the engine could not run on this device, so there is no par and no comparison.
 */
export type ResultOutcome = 'beat' | 'tie' | 'behind' | 'unfinished' | 'solo';

/** What the engine did for the par of a board, measured on this device. */
export interface EngineFacts {
  /** Search steps done. */
  steps: number;
  /** The step limit it was given. */
  stepLimit: number;
  /** Milliseconds inside the engine's solve call. */
  elapsedMs: number;
  /** True when the time cap stopped the solve before the step limit: par is then this device's own. */
  limitedByTime: boolean;
  /** The optimaru release of the engine module. */
  version: string;
}

export interface FirstTry {
  /** The number of the first complete valid answer. */
  value: number;
  /** Its gap to par, (value - par) / |par|; null without a par. */
  gap: number | null;
  rank: Rank | 0;
  /** The player's time until it, in milliseconds. */
  timeMs: number;
}

export interface PlayResult {
  outcome: ResultOutcome;
  /** The player's final number; null when 'unfinished'. */
  value: number | null;
  /** Par; null when 'solo'. */
  par: number | null;
  /** (value - par) / |par|; null without both numbers. */
  gap: number | null;
  /** 0 when there is nothing to rank ('unfinished', 'solo'). */
  rank: Rank | 0;
  first: FirstTry | null;
  /** Changes that gave a complete valid answer after the first try. */
  edits: number;
  /** The player's time from the first move to the end, in milliseconds, while the page was visible. */
  timeMs: number;
  engine: EngineFacts | null;
}

const outcomes: readonly string[] = ['beat', 'tie', 'behind', 'unfinished', 'solo'];

function isRecord(value: unknown): value is Record<string, unknown> {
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

function isEngineFacts(value: unknown): value is EngineFacts {
  return (
    isRecord(value) &&
    isCount(value.steps) &&
    isCount(value.stepLimit) &&
    isCount(value.elapsedMs) &&
    typeof value.limitedByTime === 'boolean' &&
    typeof value.version === 'string'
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
    (value.engine === null || isEngineFacts(value.engine))
  );
}
