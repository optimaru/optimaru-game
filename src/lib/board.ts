// A board is (game, level, seed): enough to make the same puzzle anywhere. This file names boards and
// carries them in the page address, so any board can be sent to a friend:
//
//   /<lang>/<game>/                      today's daily board
//   /<lang>/<game>/?d=2026-12-24         the daily board of a day (a past one does not count for the streak)
//   /<lang>/<game>/?seed=k3x9qf&level=25 a free-play board
//   ...&vs=4127                          the sender's final number, for "a friend finished at ..."
import type { GameId } from '@/games/catalog';
import type { DateKey } from '@/lib/daily';
import { dailyNumber, dailySeed, openableDaily } from '@/lib/daily';
import type { Level } from '@/lib/game';
import { levelOf } from '@/lib/game';

export interface BoardRef {
  game: GameId;
  /** A level id of the game. */
  level: string;
  /** The seed the game's generator gets. */
  seed: string;
  /** Set on a daily board: its day and its number. */
  daily: { date: DateKey; number: number } | null;
  /** Set on a free-play board: the seed as the address writes it. */
  free: string | null;
}

/** What a game must say for a board to be named: its id, its levels, its daily level. */
export interface BoardSource {
  id: GameId;
  levels: readonly Level[];
  dailyLevel: string;
}

/** The daily board of a day. */
export function dailyBoard(source: BoardSource, date: DateKey): BoardRef {
  return {
    game: source.id,
    level: source.dailyLevel,
    seed: dailySeed(source.id, date),
    daily: { date, number: dailyNumber(date) },
    free: null,
  };
}

/** Free-play seeds are short and safe to put in an address: lowercase letters, digits and hyphens. */
export function cleanSeed(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const clean = value
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 24);
  return clean === '' ? null : clean;
}

/** A free-play board. The slash keeps its seed apart from every daily seed ("<game>:<date>"). */
export function freeBoard(source: BoardSource, levelId: string | null, seedText: string): BoardRef {
  const level = levelOf(source, levelId);
  const free = cleanSeed(seedText) ?? '0';
  return { game: source.id, level: level.id, seed: `${source.id}/${free}`, daily: null, free };
}

/** A new free-play seed, six characters. `random` gives uniform 32-bit integers (crypto in the page). */
export function randomSeed(random: () => number = cryptoRandom): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let seed = '';
  for (let i = 0; i < 6; i++) seed += alphabet[random() % alphabet.length];
  return seed;
}

// Not a puzzle draw: this only picks which seed to play next. The puzzle itself comes from src/lib/rng.ts.
function cryptoRandom(): number {
  const box = new Uint32Array(1);
  globalThis.crypto.getRandomValues(box);
  return box[0] ?? 0;
}

/** The key of a board in storage: results in progress and cached pars are filed under it. */
export function boardKey(board: BoardRef): string {
  return `${board.level}|${board.seed}`;
}

export interface BoardLink {
  board: BoardRef;
  /** The sender's final number, when the link carries one. */
  vs: number | null;
}

/** A whole non-negative number that a double holds exactly, as an address writes it; null for anything else. */
function readCount(value: string | null): number | null {
  if (value === null || !/^\d{1,15}$/.test(value)) return null;
  return Number(value);
}

/**
 * The board an address asks for. Anything that does not parse falls back to today's daily board, so a
 * mangled link still opens something to play.
 */
export function readBoard(source: BoardSource, search: string, today: DateKey): BoardLink {
  const params = new URLSearchParams(search);
  const vs = readCount(params.get('vs'));
  const seed = cleanSeed(params.get('seed'));
  if (seed !== null) return { board: freeBoard(source, params.get('level'), seed), vs };
  const date = openableDaily(params.get('d'), today);
  return { board: dailyBoard(source, date ?? today), vs: date === null && params.has('d') ? null : vs };
}

/**
 * The query string of a board ("" or "?..."). `today` leaves today's daily board without a query (the
 * page's own address); omit it to always name the day, which is what a link for a friend needs: it must
 * still open the same board tomorrow.
 */
export function boardQuery(board: BoardRef, options: { vs?: number | null; today?: DateKey } = {}): string {
  const params = new URLSearchParams();
  if (board.daily) {
    if (board.daily.date !== options.today) params.set('d', board.daily.date);
  } else {
    params.set('seed', board.free ?? '0');
    params.set('level', board.level);
  }
  if (typeof options.vs === 'number' && Number.isSafeInteger(options.vs) && options.vs >= 0) {
    params.set('vs', String(options.vs));
  }
  const query = params.toString();
  return query === '' ? '' : `?${query}`;
}
