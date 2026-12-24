// The gap between two numbers of a game and the rank it earns. Both numbers are exact integers from the
// game's `evaluate`, so a tie is a tie and never a rounding accident: the rank is decided with integer
// arithmetic, and only the percentage that is shown is a rounded number.
import type { Lang, Text } from '@/i18n';
import { formatNumber } from '@/i18n';

export type Better = 'lower' | 'higher';

/** 5: tied or better. 4: within 2%. 3: within 5%. 2: within 10%. 1: beyond. */
export type Rank = 1 | 2 | 3 | 4 | 5;

/** The percentages that bound ranks 5, 4, 3 and 2: a gap of exactly 2% is still "within 2%". */
export const RANK_LIMITS = [0, 2, 5, 10] as const;

export type Outcome = 'beat' | 'tie' | 'behind';

export interface Gap {
  outcome: Outcome;
  rank: Rank;
  /**
   * (value - par) / |par|, the way the two numbers read: with 'lower' a positive gap is behind par, with
   * 'higher' a negative one is. Infinity (with a sign) when par is 0 and the value is not.
   */
  ratio: number;
  /** How far behind par, as a ratio that is never negative for 'behind' and never positive for 'beat'. */
  behind: number;
}

/** Compares a complete valid answer's number with par. Both must be integers. */
export function gapTo(value: number, par: number, better: Better): Gap {
  const delta = value - par;
  // How many units behind par the value is: positive is worse, whichever way the game counts.
  const short = better === 'lower' ? delta : -delta;
  const size = Math.abs(par);
  const ratio = delta === 0 ? 0 : size === 0 ? Math.sign(delta) * Infinity : delta / size;
  const behind = better === 'lower' ? ratio : -ratio;
  let rank: Rank = 1;
  if (short <= 0) rank = 5;
  else if (short * 100 <= RANK_LIMITS[1] * size) rank = 4;
  else if (short * 100 <= RANK_LIMITS[2] * size) rank = 3;
  else if (short * 100 <= RANK_LIMITS[3] * size) rank = 2;
  return {
    outcome: short < 0 ? 'beat' : short === 0 ? 'tie' : 'behind',
    rank,
    ratio,
    behind: behind === 0 ? 0 : behind,
  };
}

/**
 * A share of par without a sign: "11.8%", "0.0%". "0.0%" is only ever nothing: a share too small for one
 * decimal is written "<0.1%", so the page never shows a tie that is not one.
 */
export function formatPercent(ratio: number, lang: Lang): string {
  const size = Math.abs(ratio);
  if (size === 0) return `${formatNumber(lang, 0, 1)}%`;
  if (!Number.isFinite(size)) return '\u221e';
  const percent = size * 100;
  if (percent < 0.05) return `<${formatNumber(lang, 0.1, 1)}%`;
  return `${formatNumber(lang, percent, 1)}%`;
}

/** A gap as a percentage with its sign: "+11.8%", "\u22120.4%", "0.0%", "+<0.1%". */
export function formatGap(ratio: number, lang: Lang): string {
  if (ratio === 0) return formatPercent(0, lang);
  return `${ratio > 0 ? '+' : '\u2212'}${formatPercent(ratio, lang)}`;
}

/** Five squares, filled up to the rank: "■■■□□". Rank 0 (no rank) is five empty squares. */
export function squares(rank: Rank | 0): string {
  return '\u25a0'.repeat(rank) + '\u25a1'.repeat(5 - rank);
}

const rankWords: Record<Rank, Text> = {
  5: { en: 'Tied optimaru', ko: 'optimaru와 동점' },
  4: { en: 'Within 2%', ko: '2% 이내' },
  3: { en: 'Within 5%', ko: '5% 이내' },
  2: { en: 'Within 10%', ko: '10% 이내' },
  1: { en: 'Over 10%', ko: '10% 초과' },
};

const beatWords: Text = { en: "Beat optimaru's answer", ko: 'optimaru의 답을 이김' };

/** The rank in words. Squares never stand alone: these go next to them. */
export function rankName(gap: Pick<Gap, 'rank' | 'outcome'>, lang: Lang): string {
  if (gap.outcome === 'beat') return beatWords[lang];
  return rankWords[gap.rank][lang];
}

/** The better of two ranks; 0 means "no rank yet". */
export function bestRank(a: Rank | 0, b: Rank | 0): Rank | 0 {
  return a >= b ? a : b;
}

/** True when `value` is at least as good as `other`. */
export function atLeastAsGood(value: number, other: number, better: Better): boolean {
  return better === 'lower' ? value <= other : value >= other;
}

/** True when `value` is strictly better than `other`. */
export function strictlyBetter(value: number, other: number, better: Better): boolean {
  return better === 'lower' ? value < other : value > other;
}

/** Where the best of several numbers stands in their list; the first of equals. -1 for an empty list. */
export function bestIndex(values: readonly number[], better: Better): number {
  let best = -1;
  values.forEach((value, i) => {
    if (best < 0 || strictlyBetter(value, values[best] as number, better)) best = i;
  });
  return best;
}
