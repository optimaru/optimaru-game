// The daily puzzle: which day it is for the visitor, the number of that day's board, and its seed.
//
// A day is the visitor's local calendar date, written YYYY-MM-DD (a DateKey). Everything after that is
// arithmetic on the three numbers of the key, done in UTC so that no time zone or daylight-saving rule can
// move it: two visitors who both read "2026-12-24" on their wall calendar play the same board.
import type { GameId } from '@/games/catalog';
import type { Lang } from '@/i18n';
import { htmlLang } from '@/i18n';

/** A calendar date, YYYY-MM-DD. */
export type DateKey = string;

/** The day of daily board #1. */
export const DAILY_EPOCH: DateKey = '2026-12-24';

const MS_PER_DAY = 86_400_000;

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

function parts(date: DateKey): [number, number, number] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Date.UTC rolls an impossible date over (02-30 becomes 03-02): reading it back catches that.
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) return null;
  return [year, month, day];
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isDateKey(value: unknown): value is DateKey {
  return typeof value === 'string' && parts(value) !== null;
}

/** Days since 1970-01-01 of a date. Throws on a string that is not a date. */
export function dayIndex(date: DateKey): number {
  const p = parts(date);
  if (!p) throw new RangeError(`Not a date: ${date}`);
  return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / MS_PER_DAY);
}

/** The date of a day index. */
export function dateOfIndex(index: number): DateKey {
  const utc = new Date(index * MS_PER_DAY);
  return `${pad(utc.getUTCFullYear(), 4)}-${pad(utc.getUTCMonth() + 1, 2)}-${pad(utc.getUTCDate(), 2)}`;
}

export function addDays(date: DateKey, days: number): DateKey {
  return dateOfIndex(dayIndex(date) + days);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: DateKey, to: DateKey): number {
  return dayIndex(to) - dayIndex(from);
}

/** 0 is Sunday, 6 is Saturday. */
export function weekday(date: DateKey): number {
  // 1970-01-01 was a Thursday.
  return (((dayIndex(date) + 4) % 7) + 7) % 7;
}

/**
 * The calendar date at an instant: the visitor's local date, or the date in `timeZone` (an IANA name) when
 * one is given. The visitor's own zone is the default, read from the clock of the device.
 */
export function localDateKey(now: Date, timeZone?: string): DateKey {
  if (timeZone === undefined) {
    return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`;
  }
  const found: Record<string, string> = {};
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  for (const part of format.formatToParts(now)) found[part.type] = part.value;
  return `${pad(Number(found.year), 4)}-${pad(Number(found.month), 2)}-${pad(Number(found.day), 2)}`;
}

/** The number of a day's board: 1 on DAILY_EPOCH, 2 the day after. Zero or less before the first board. */
export function dailyNumber(date: DateKey): number {
  return daysBetween(DAILY_EPOCH, date) + 1;
}

/** The date of board #n. */
export function dateOfDaily(number: number): DateKey {
  return addDays(DAILY_EPOCH, number - 1);
}

/** The seed of a game's board of a day. The same for everyone whose calendar shows that date. */
export function dailySeed(game: GameId, date: DateKey): string {
  return `${game}:${date}`;
}

/**
 * A date a visitor may open as a daily board: a real date, not before the first board and at most one day
 * after today. The one day is for a link from a friend whose calendar is already on tomorrow: time zones are
 * never more than a day apart. Returns null for anything else (the page then opens today's board).
 */
export function openableDaily(value: unknown, today: DateKey): DateKey | null {
  if (!isDateKey(value)) return null;
  if (dayIndex(value) < dayIndex(DAILY_EPOCH) || dayIndex(value) > dayIndex(today) + 1) return null;
  return value;
}

/**
 * The game featured on the home page on a day: it changes with the weekday among the live games, in catalog
 * order. With seven live games each weekday has its own; with one, it is that one. Null when none is live.
 */
export function featuredGame(date: DateKey, live: readonly GameId[]): GameId | null {
  if (live.length === 0) return null;
  return live[weekday(date) % live.length] ?? null;
}

/** "Dec 24" / "12월 24일": the date of a board, in the page language (no weekday, no year). */
export function formatDay(date: DateKey, lang: Lang): string {
  const p = parts(date);
  if (!p) return date;
  return new Intl.DateTimeFormat(htmlLang[lang], { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(p[0], p[1] - 1, p[2]))
  );
}
