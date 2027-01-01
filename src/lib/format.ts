// How times and counts are written on the site, in both languages.
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';

/** A player's time: "0:07", "1:12", "1:02:03". Whole seconds, rounded down. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = total % 60;
  const minutes = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${ss}`;
  return `${minutes}:${ss}`;
}

/**
 * An engine time: "0.4 ms", "38 ms", "1.2 s". The unit is spelled the same in both languages. A time
 * under a tenth of a millisecond is "<0.1 ms": the engine's clock is not finer than that in a browser.
 */
export function formatEngineTime(ms: number, lang: Lang): string {
  if (!(ms >= 0)) return `${formatNumber(lang, 0)} ms`;
  if (ms < 0.05) return `<${formatNumber(lang, 0.1, 1)} ms`;
  if (ms < 9.95) return `${formatNumber(lang, ms, 1)} ms`;
  if (ms < 999.5) return `${formatNumber(lang, ms)} ms`;
  if (ms < 99_950) return `${formatNumber(lang, ms / 1000, 1)} s`;
  return `${formatNumber(lang, ms / 1000)} s`;
}

/** A whole number with thousands separators: "20,000". */
export function formatCount(value: number, lang: Lang): string {
  return formatNumber(lang, value);
}

/** A gain or a loss, a whole number: "+3", "\u22122", "\u00b10". */
export function signed(value: number): string {
  return value > 0 ? `+${value}` : value < 0 ? `\u2212${-value}` : '\u00b10';
}

/**
 * How many times longer the player took than the engine, as a round figure for a sentence: 72,000 ms
 * against 38 ms is 1,900. Null when either time is missing or the ratio would say nothing (under 2).
 */
export function timeRatio(playerMs: number, engineMs: number): number | null {
  if (!(playerMs > 0) || !(engineMs > 0)) return null;
  const ratio = playerMs / engineMs;
  if (ratio < 2) return null;
  // Two significant digits: 1,894 reads as 1,900.
  const magnitude = Math.pow(10, Math.max(0, Math.floor(Math.log10(ratio)) - 1));
  return Math.round(ratio / magnitude) * magnitude;
}
