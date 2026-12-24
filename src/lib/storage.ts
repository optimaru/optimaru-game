// Everything the site remembers, in the browser's local storage and nowhere else: one key, one versioned
// JSON value. There is no account and no server, so clearing the browser's data clears it all.
//
// What is kept:
//   days      per game and day: the result of that day's board (old days are pruned)
//   streak    days in a row with at least one finished daily board
//   best      the best rank per game and level
//   progress  boards in play, so a refresh restores them
//   pars      the engine's answers already computed on this device, by board and engine version
//
// Storage can be missing (private mode, blocked, full) or hold anything (an older version, a hand edit, half
// a write). A store never throws for any of that: what cannot be read is dropped, and when nothing can be
// written the data lives in memory until the page closes.
import type { DateKey } from '@/lib/daily';
import { addDays, dayIndex, isDateKey } from '@/lib/daily';
import type { PlayResult } from '@/lib/result';
import { isPlayResult, isRank } from '@/lib/result';
import type { Rank } from '@/lib/scoring';

export const STORAGE_KEY = 'optimaru-play';
export const STORAGE_VERSION = 1;

/** Day results older than this many days are dropped. */
export const KEEP_DAYS = 35;
/** How many boards in play are remembered. */
export const KEEP_PROGRESS = 8;
/** How many pars are remembered. */
export const KEEP_PARS = 24;

/** The result of a game's daily board of one day. */
export interface DayRecord {
  /** The level that was played. */
  level: string;
  /** The visitor's date when the attempt began. */
  playedOn: DateKey;
  /** True when the board was that day's own (playedOn is the board's day): it counts for the streak. */
  counted: boolean;
  result: PlayResult;
}

export interface Streak {
  /** Days in a row, as of `last`. Use currentStreak() to ask how long the streak is today. */
  current: number;
  best: number;
  /** The last day that counted. */
  last: DateKey | null;
}

/** Something stored with the time it was written, so the oldest can go first. */
export interface Stamped {
  /** Milliseconds since 1970. */
  at: number;
  value: unknown;
}

export interface StoreData {
  v: typeof STORAGE_VERSION;
  /** days[game][date] */
  days: Record<string, Record<DateKey, DayRecord>>;
  streak: Streak;
  /** best[game][level] */
  best: Record<string, Record<string, Rank>>;
  /** progress["<game>|<board key>"] */
  progress: Record<string, Stamped>;
  /** pars["<game>|<board key>|<engine version>|<solves>x<steps of each>"] */
  pars: Record<string, Stamped>;
}

export function emptyData(): StoreData {
  return {
    v: STORAGE_VERSION,
    days: {},
    streak: { current: 0, best: 0, last: null },
    best: {},
    progress: {},
    pars: {},
  };
}

// ---------------------------------------------------------------------------------------------------------
// Reading what is there

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A key that is safe to set on a plain object (stored keys are free text). */
function safeKey(key: string): boolean {
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function readDays(raw: unknown): StoreData['days'] {
  const days: StoreData['days'] = {};
  if (!isRecord(raw)) return days;
  for (const [game, byDate] of Object.entries(raw)) {
    if (!safeKey(game) || !isRecord(byDate)) continue;
    const kept: Record<DateKey, DayRecord> = {};
    for (const [date, record] of Object.entries(byDate)) {
      if (
        isDateKey(date) &&
        isRecord(record) &&
        typeof record.level === 'string' &&
        isDateKey(record.playedOn) &&
        typeof record.counted === 'boolean' &&
        isPlayResult(record.result)
      ) {
        kept[date] = {
          level: record.level,
          playedOn: record.playedOn,
          counted: record.counted,
          result: record.result,
        };
      }
    }
    if (Object.keys(kept).length > 0) days[game] = kept;
  }
  return days;
}

function readStreak(raw: unknown): Streak {
  if (
    isRecord(raw) &&
    typeof raw.current === 'number' &&
    Number.isInteger(raw.current) &&
    raw.current >= 0 &&
    typeof raw.best === 'number' &&
    Number.isInteger(raw.best) &&
    raw.best >= raw.current &&
    (raw.last === null || isDateKey(raw.last)) &&
    (raw.last !== null || raw.current === 0)
  ) {
    return { current: raw.current, best: raw.best, last: raw.last };
  }
  return { current: 0, best: 0, last: null };
}

function readBest(raw: unknown): StoreData['best'] {
  const best: StoreData['best'] = {};
  if (!isRecord(raw)) return best;
  for (const [game, byLevel] of Object.entries(raw)) {
    if (!safeKey(game) || !isRecord(byLevel)) continue;
    const kept: Record<string, Rank> = {};
    for (const [level, rank] of Object.entries(byLevel)) {
      if (safeKey(level) && isRank(rank) && rank !== 0) kept[level] = rank;
    }
    if (Object.keys(kept).length > 0) best[game] = kept;
  }
  return best;
}

function readStamped(raw: unknown): Record<string, Stamped> {
  const kept: Record<string, Stamped> = {};
  if (!isRecord(raw)) return kept;
  for (const [key, entry] of Object.entries(raw)) {
    if (
      safeKey(key) &&
      isRecord(entry) &&
      typeof entry.at === 'number' &&
      Number.isFinite(entry.at) &&
      'value' in entry
    ) {
      kept[key] = { at: entry.at, value: entry.value };
    }
  }
  return kept;
}

export type Parsed =
  /** Nothing stored, or nothing readable: start empty. */
  | { kind: 'empty'; data: StoreData }
  | { kind: 'ok'; data: StoreData }
  /** Written by a newer version of the site: leave it alone and do not write over it. */
  | { kind: 'newer'; data: StoreData };

/** Reads a stored string. Each part is checked on its own, so one broken part does not cost the others. */
export function parseStored(text: string | null): Parsed {
  if (text === null || text === '') return { kind: 'empty', data: emptyData() };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { kind: 'empty', data: emptyData() };
  }
  if (!isRecord(raw) || typeof raw.v !== 'number') return { kind: 'empty', data: emptyData() };
  if (raw.v > STORAGE_VERSION) return { kind: 'newer', data: emptyData() };
  // Version 1 is the first: there is nothing older to migrate. A later version converts here, by raw.v.
  if (raw.v !== STORAGE_VERSION) return { kind: 'empty', data: emptyData() };
  return {
    kind: 'ok',
    data: {
      v: STORAGE_VERSION,
      days: readDays(raw.days),
      streak: readStreak(raw.streak),
      best: readBest(raw.best),
      progress: readStamped(raw.progress),
      pars: readStamped(raw.pars),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------
// Pruning

function keepNewest(entries: Record<string, Stamped>, limit: number): Record<string, Stamped> {
  const keys = Object.keys(entries);
  if (keys.length <= limit) return entries;
  keys.sort((a, b) => (entries[b]?.at ?? 0) - (entries[a]?.at ?? 0) || (a < b ? -1 : 1));
  const kept: Record<string, Stamped> = {};
  for (const key of keys.slice(0, limit)) {
    const entry = entries[key];
    if (entry) kept[key] = entry;
  }
  return kept;
}

/** Drops day results older than KEEP_DAYS and all but the newest boards in play and pars. In place. */
export function prune(data: StoreData, today: DateKey): void {
  const oldest = dayIndex(addDays(today, -KEEP_DAYS));
  for (const [game, byDate] of Object.entries(data.days)) {
    for (const date of Object.keys(byDate)) {
      if (dayIndex(date) < oldest) delete byDate[date];
    }
    if (Object.keys(byDate).length === 0) delete data.days[game];
  }
  data.progress = keepNewest(data.progress, KEEP_PROGRESS);
  data.pars = keepNewest(data.pars, KEEP_PARS);
}

// ---------------------------------------------------------------------------------------------------------
// The store

/** The part of the Web Storage API a store uses (window.localStorage has it). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface Store {
  /** The data as it is now. Treat it as read-only: the same object is returned until something changes. */
  read(): StoreData;
  /** Reads the latest data, lets `change` alter it, and writes it back. */
  update(change: (data: StoreData) => void): void;
  /** Calls `listener` after every change, from this page or (see `refresh`) from another tab. */
  subscribe(listener: () => void): () => void;
  /** Tells the store that the stored value may have changed underneath it (another tab wrote). */
  refresh(): void;
  /** False while nothing can be written: the data then lives in memory until the page closes. */
  persistent(): boolean;
}

/**
 * A store on a storage backend; null (or a backend that throws) gives a store that lives in memory.
 * `today` is asked at every write, to prune old days.
 */
export function createStore(backend: StorageLike | null, today: () => DateKey): Store {
  const listeners = new Set<() => void>();
  let writable = backend !== null;
  // What was last read from or written to the backend, to return the same object while nothing changed.
  let cachedText: string | null | undefined;
  let cached: StoreData = emptyData();

  function load(): StoreData {
    if (!writable || backend === null) return cached;
    let text: string | null;
    try {
      text = backend.getItem(STORAGE_KEY);
    } catch {
      // Reading is refused (blocked storage): from here on the data lives in memory.
      writable = false;
      return cached;
    }
    if (text === cachedText) return cached;
    const parsed = parseStored(text);
    if (parsed.kind === 'newer') {
      // A newer site wrote this. Do not touch it: this page keeps its own data in memory.
      writable = false;
      return cached;
    }
    cachedText = text;
    cached = parsed.data;
    return cached;
  }

  function save(data: StoreData): void {
    cached = data;
    if (!writable || backend === null) return;
    const text = JSON.stringify(data);
    try {
      backend.setItem(STORAGE_KEY, text);
      cachedText = text;
    } catch {
      // Full or refused. Results matter most: drop what can be computed again and try once more.
      const lean: StoreData = { ...data, pars: {}, progress: {} };
      try {
        const leanText = JSON.stringify(lean);
        backend.setItem(STORAGE_KEY, leanText);
        cachedText = leanText;
      } catch {
        writable = false;
      }
    }
  }

  return {
    read: load,
    update(change) {
      const next = structuredClone(load());
      change(next);
      prune(next, today());
      save(next);
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh() {
      const before = cached;
      if (load() !== before) for (const listener of [...listeners]) listener();
    },
    persistent: () => writable,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Results, streak, best ranks

/** The record of a game's daily board of a day, if it was finished on this device. */
export function dayRecord(data: StoreData, game: string, date: DateKey): DayRecord | null {
  return data.days[game]?.[date] ?? null;
}

/**
 * Files the result of a daily board. The first result of a board stays: playing it again is practice and
 * changes nothing here. A counted result of a finished board extends the streak.
 */
export function recordDay(data: StoreData, game: string, date: DateKey, record: DayRecord): void {
  const byDate = (data.days[game] ??= {});
  if (byDate[date]) return;
  byDate[date] = record;
  if (record.counted && finished(record.result)) creditDay(data.streak, date);
}

/** An attempt counts as finished when the player made a complete valid answer, without optimaru filling it in. */
export function finished(result: PlayResult): boolean {
  return result.outcome === 'joint' ? result.first !== null : result.outcome !== 'unfinished';
}

function creditDay(streak: Streak, date: DateKey): void {
  if (streak.last !== null) {
    const step = dayIndex(date) - dayIndex(streak.last);
    // The same day again, or a day before the last one counted: nothing changes.
    if (step <= 0) return;
    streak.current = step === 1 ? streak.current + 1 : 1;
  } else {
    streak.current = 1;
  }
  streak.last = date;
  streak.best = Math.max(streak.best, streak.current);
}

/** The streak as of today: it stands while yesterday or today counted, and is 0 after a missed day. */
export function currentStreak(data: StoreData, today: DateKey): number {
  const { last, current } = data.streak;
  if (last === null) return 0;
  const age = dayIndex(today) - dayIndex(last);
  return age <= 1 ? current : 0;
}

/** Keeps the best rank of a game's level. */
export function recordBest(data: StoreData, game: string, level: string, rank: Rank | 0): void {
  if (rank === 0) return;
  const byLevel = (data.best[game] ??= {});
  if ((byLevel[level] ?? 0) < rank) byLevel[level] = rank;
}

export function bestOf(data: StoreData, game: string, level: string): Rank | 0 {
  return data.best[game]?.[level] ?? 0;
}

// ---------------------------------------------------------------------------------------------------------
// Boards in play and pars. Their values are opaque here: the session checks them when it reads them back.

export function progressKey(game: string, board: string): string {
  return `${game}|${board}`;
}

/** A par is what its solves were given: `solves` of them (seeds 0, 1, 2, ...) with `stepLimit` steps each. */
export function parKey(
  game: string,
  board: string,
  engineVersion: string,
  stepLimit: number,
  solves: number = 1
): string {
  return `${game}|${board}|${engineVersion}|${solves}x${stepLimit}`;
}

export function putStamped(entries: Record<string, Stamped>, key: string, value: unknown, at: number): void {
  entries[key] = { at, value };
}

export function getStamped(entries: Record<string, Stamped>, key: string): unknown {
  // Own keys only: a board key is free text and must never reach Object.prototype.
  return Object.prototype.hasOwnProperty.call(entries, key) ? entries[key]?.value : undefined;
}

// ---------------------------------------------------------------------------------------------------------
// The page's store

let pageStore: Store | null = null;

/**
 * The one store of a page, on window.localStorage. It follows writes of other tabs. Under Node (a build, a
 * test) there is no window: the store then lives in memory.
 */
export function browserStore(today: () => DateKey): Store {
  if (pageStore) return pageStore;
  let backend: StorageLike | null = null;
  if (typeof window !== 'undefined') {
    try {
      // The getter itself throws when storage is blocked.
      backend = window.localStorage;
    } catch {
      backend = null;
    }
  }
  const store = createStore(backend, today);
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY || event.key === null) store.refresh();
    });
  }
  pageStore = store;
  return store;
}
