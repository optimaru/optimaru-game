import { describe, expect, it, vi } from 'vitest';
import { addDays } from './daily';
import type { PlayResult } from './result';
import type { DayRecord, StorageLike, StoreData } from './storage';
import {
  KEEP_DAYS,
  KEEP_PARS,
  KEEP_PROGRESS,
  STORAGE_KEY,
  bestOf,
  createStore,
  currentStreak,
  dayRecord,
  emptyData,
  getStamped,
  parKey,
  parseStored,
  progressKey,
  prune,
  putStamped,
  recordBest,
  recordDay,
} from './storage';

const TODAY = '2027-02-10';

function result(change: Partial<PlayResult> = {}): PlayResult {
  return {
    outcome: 'behind',
    value: 4620,
    par: 4200,
    gap: 0.1,
    rank: 2,
    first: { value: 4620, gap: 0.1, rank: 2, timeMs: 30_000 },
    edits: 0,
    timeMs: 30_000,
    engine: { steps: 20_000, stepLimit: 20_000, elapsedMs: 38, limitedByTime: false, version: '0.20.0' },
    ...change,
  };
}

function record(date: string, change: Partial<DayRecord> = {}): DayRecord {
  return { level: '18', playedOn: date, counted: true, result: result(), ...change };
}

/** Local storage as a browser has it, holding what it is given. */
function memory(text: string | null = null): StorageLike & { text: string | null } {
  return {
    text,
    getItem(key) {
      return key === STORAGE_KEY ? this.text : null;
    },
    setItem(key, value) {
      if (key !== STORAGE_KEY) throw new Error(`Another key: ${key}`);
      this.text = value;
    },
  };
}

describe('a store', () => {
  it('writes one versioned value under one key and reads it back', () => {
    const backend = memory();
    const store = createStore(backend, () => TODAY);
    expect(store.read()).toEqual(emptyData());
    expect(backend.text).toBeNull();
    store.update((data) => recordDay(data, 'round-trip', TODAY, record(TODAY)));
    expect(JSON.parse(backend.text!)).toMatchObject({ v: 1 });

    const again = createStore(backend, () => TODAY);
    expect(again.read()).toEqual(store.read());
    expect(dayRecord(again.read(), 'round-trip', TODAY)).toEqual(record(TODAY));
    expect(again.persistent()).toBe(true);
  });

  it('gives the same object until something changes, and a new one after that', () => {
    const store = createStore(memory(), () => TODAY);
    const before = store.read();
    expect(store.read()).toBe(before);
    store.update((data) => recordBest(data, 'round-trip', '18', 4));
    expect(store.read()).not.toBe(before);
    // What was read earlier is not altered behind the reader's back.
    expect(before).toEqual(emptyData());
  });

  it('tells its listeners, until they stop listening', () => {
    const store = createStore(memory(), () => TODAY);
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.update((data) => recordBest(data, 'round-trip', '18', 4));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    store.update((data) => recordBest(data, 'round-trip', '18', 5));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('follows another tab, and does not write over what that tab wrote', () => {
    const backend = memory();
    const here = createStore(backend, () => TODAY);
    const there = createStore(backend, () => TODAY);
    const listener = vi.fn();
    here.subscribe(listener);
    there.update((data) => recordBest(data, 'round-trip', '18', 3));
    here.refresh();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(bestOf(here.read(), 'round-trip', '18')).toBe(3);
    here.refresh();
    expect(listener).toHaveBeenCalledTimes(1);
    // An update starts from what is stored now, not from what this tab saw last.
    there.update((data) => recordBest(data, 'dispatch', 'a', 2));
    here.update((data) => recordBest(data, 'round-trip', '25', 4));
    expect(there.read().best).toEqual({ 'round-trip': { '18': 3, '25': 4 }, dispatch: { a: 2 } });
  });
});

describe('storage that cannot be used', () => {
  it('is replaced by memory when there is none', () => {
    const store = createStore(null, () => TODAY);
    expect(store.persistent()).toBe(false);
    store.update((data) => recordBest(data, 'round-trip', '18', 4));
    expect(bestOf(store.read(), 'round-trip', '18')).toBe(4);
  });

  it('is replaced by memory when reading is refused', () => {
    const blocked: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    };
    const store = createStore(blocked, () => TODAY);
    expect(store.read()).toEqual(emptyData());
    store.update((data) => recordBest(data, 'round-trip', '18', 4));
    expect(bestOf(store.read(), 'round-trip', '18')).toBe(4);
    expect(store.persistent()).toBe(false);
  });

  it('keeps the results when it is full: what can be computed again goes first', () => {
    const backend = memory();
    const roomy = backend.setItem.bind(backend);
    backend.setItem = (key, value) => {
      if (value.length > 2_000) throw new Error('QuotaExceededError');
      roomy(key, value);
    };
    const store = createStore(backend, () => TODAY);
    store.update((data) => {
      recordDay(data, 'round-trip', TODAY, record(TODAY));
      putStamped(data.pars, 'par', 'x'.repeat(5_000), 1);
    });
    expect(store.persistent()).toBe(true);
    const stored = parseStored(backend.text).data;
    expect(dayRecord(stored, 'round-trip', TODAY)).toEqual(record(TODAY));
    expect(stored.pars).toEqual({});
  });

  it('is given up when nothing at all can be written, and the page keeps its data', () => {
    const full: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const store = createStore(full, () => TODAY);
    store.update((data) => recordBest(data, 'round-trip', '18', 4));
    expect(store.persistent()).toBe(false);
    store.update((data) => recordBest(data, 'round-trip', '25', 3));
    expect(store.read().best).toEqual({ 'round-trip': { '18': 4, '25': 3 } });
  });
});

describe('what is stored', () => {
  it('starts empty from anything that is not ours', () => {
    for (const text of [null, '', 'null', '[]', '1', '"x"', '{', '{"v":"1"}', '{"v":0}', '{}']) {
      expect(parseStored(text), String(text)).toEqual({ kind: 'empty', data: emptyData() });
    }
  });

  it('is left alone when a newer site wrote it', () => {
    const newer = '{"v":2,"shape":"unknown"}';
    const backend = memory(newer);
    const store = createStore(backend, () => TODAY);
    expect(store.read()).toEqual(emptyData());
    store.update((data) => recordBest(data, 'round-trip', '18', 4));
    expect(backend.text).toBe(newer);
    expect(bestOf(store.read(), 'round-trip', '18')).toBe(4);
    expect(store.persistent()).toBe(false);
  });

  it('loses only the parts that are broken', () => {
    const good = record('2027-02-01');
    const text = JSON.stringify({
      v: 1,
      days: {
        'round-trip': { '2027-02-01': good, '2027-02-02': { ...good, result: { outcome: 'won' } }, someday: good },
        dispatch: 7,
      },
      streak: { current: 9, best: 3, last: '2027-02-01' },
      best: { 'round-trip': { '18': 4, '25': 9, '40': 0 } },
      progress: { a: { at: 1, value: { x: 1 } }, b: { at: 'now', value: 1 }, c: 5, d: { at: 2 } },
      pars: 'none',
    });
    const { kind, data } = parseStored(text);
    expect(kind).toBe('ok');
    expect(data).toEqual({
      v: 1,
      days: { 'round-trip': { '2027-02-01': good } },
      streak: { current: 0, best: 0, last: null },
      best: { 'round-trip': { '18': 4 } },
      progress: { a: { at: 1, value: { x: 1 } } },
      pars: {},
    });
  });

  it('cannot reach the prototype of an object', () => {
    const text =
      '{"v":1,"days":{"__proto__":{"2027-02-01":1}},"best":{"__proto__":{"18":5},"constructor":{"18":5}},' +
      '"progress":{"__proto__":{"at":1,"value":1}},"pars":{},"streak":{}}';
    const { data } = parseStored(text);
    expect(({} as Record<string, unknown>)['18']).toBeUndefined();
    expect(data.best).toEqual({});
    expect(data.progress).toEqual({});
    expect(getStamped(data.progress, '__proto__')).toBeUndefined();
    expect(getStamped(data.progress, 'toString')).toBeUndefined();
  });
});

describe('pruning', () => {
  it('drops days that are too old, at every write', () => {
    const store = createStore(memory(), () => TODAY);
    const oldest = addDays(TODAY, -KEEP_DAYS);
    store.update((data) => {
      for (const date of [addDays(oldest, -1), oldest, TODAY]) recordDay(data, 'round-trip', date, record(date));
      recordDay(data, 'dispatch', addDays(oldest, -40), record(addDays(oldest, -40)));
    });
    expect(Object.keys(store.read().days)).toEqual(['round-trip']);
    expect(Object.keys(store.read().days['round-trip']!).sort()).toEqual([oldest, TODAY]);
  });

  it('keeps the newest boards in play and pars', () => {
    const data = emptyData();
    for (let i = 0; i < 40; i++) {
      putStamped(data.progress, `p${i}`, i, (i * 7) % 40);
      putStamped(data.pars, `q${i}`, i, i);
    }
    prune(data, TODAY);
    expect(Object.keys(data.progress)).toHaveLength(KEEP_PROGRESS);
    expect(Math.min(...Object.values(data.progress).map((entry) => entry.at))).toBe(40 - KEEP_PROGRESS);
    expect(Object.keys(data.pars)).toHaveLength(KEEP_PARS);
    expect(getStamped(data.pars, 'q39')).toBe(39);
    expect(getStamped(data.pars, 'q0')).toBeUndefined();
  });
});

describe('the results', () => {
  it('of a day are the first ones: playing again changes nothing', () => {
    const data = emptyData();
    recordDay(data, 'round-trip', TODAY, record(TODAY));
    recordDay(data, 'round-trip', TODAY, record(TODAY, { result: result({ rank: 5 }) }));
    expect(dayRecord(data, 'round-trip', TODAY)?.result.rank).toBe(2);
    expect(dayRecord(data, 'round-trip', '2027-02-09')).toBeNull();
    expect(dayRecord(data, 'dispatch', TODAY)).toBeNull();
  });

  it('keep the best rank of each size', () => {
    const data = emptyData();
    recordBest(data, 'round-trip', '18', 3);
    recordBest(data, 'round-trip', '18', 2);
    recordBest(data, 'round-trip', '18', 0);
    recordBest(data, 'round-trip', '25', 0);
    expect(data.best).toEqual({ 'round-trip': { '18': 3 } });
    expect(bestOf(data, 'round-trip', '25')).toBe(0);
    expect(bestOf(data, 'dispatch', 'a')).toBe(0);
  });
});

describe('the streak', () => {
  const play = (data: StoreData, date: string, change: Partial<DayRecord> = {}, game = 'round-trip'): void =>
    recordDay(data, game, date, record(date, change));

  it('grows by one a day, whichever game was played', () => {
    const data = emptyData();
    play(data, '2027-02-08');
    play(data, '2027-02-09', {}, 'dispatch');
    play(data, '2027-02-09');
    play(data, '2027-02-10');
    expect(data.streak).toEqual({ current: 3, best: 3, last: '2027-02-10' });
    expect(currentStreak(data, '2027-02-10')).toBe(3);
    // It still stands tomorrow, before that day's board is played, and is gone the day after.
    expect(currentStreak(data, '2027-02-11')).toBe(3);
    expect(currentStreak(data, '2027-02-12')).toBe(0);
  });

  it('starts again after a missed day and remembers the best', () => {
    const data = emptyData();
    for (const date of ['2027-01-30', '2027-01-31', '2027-02-01', '2027-02-05']) play(data, date);
    expect(data.streak).toEqual({ current: 1, best: 3, last: '2027-02-05' });
  });

  it('does not count a past board, nor one whose answer was only looked at', () => {
    const data = emptyData();
    play(data, '2027-02-09', { playedOn: '2027-02-10', counted: false });
    expect(currentStreak(data, '2027-02-10')).toBe(0);
    play(data, '2027-02-10', { result: result({ outcome: 'unfinished', value: null, first: null, rank: 0 }) });
    expect(currentStreak(data, '2027-02-10')).toBe(0);
    expect(data.streak.best).toBe(0);
  });

  it('counts a board that was played without an engine', () => {
    const data = emptyData();
    play(data, '2027-02-10', { result: result({ outcome: 'solo', par: null, gap: null, rank: 0, engine: null }) });
    expect(currentStreak(data, '2027-02-10')).toBe(1);
  });

  it('counts a board finished together with optimaru only after an answer of the player\u2019s own', () => {
    const data = emptyData();
    const joint = result({ outcome: 'joint', rank: 0 });
    play(data, '2027-02-09', { result: { ...joint, first: null } });
    expect(currentStreak(data, '2027-02-09')).toBe(0);
    play(data, '2027-02-10', { result: joint });
    expect(currentStreak(data, '2027-02-10')).toBe(1);
    recordBest(data, 'round-trip', '18', joint.rank);
    expect(bestOf(data, 'round-trip', '18')).toBe(0);
  });

  it('does not run backwards when the clock does', () => {
    const data = emptyData();
    play(data, '2027-02-10');
    play(data, '2027-02-09');
    expect(data.streak).toEqual({ current: 1, best: 1, last: '2027-02-10' });
    // A device set back a week: the streak stands as it was.
    expect(currentStreak(data, '2027-02-03')).toBe(1);
  });
});

describe('keys', () => {
  it('say which board, engine and step limit a par belongs to', () => {
    expect(progressKey('round-trip', '18|round-trip:2026-12-24')).toBe('round-trip|18|round-trip:2026-12-24');
    expect(parKey('round-trip', 'b', '0.20.0', 20_000)).not.toBe(parKey('round-trip', 'b', '0.20.1', 20_000));
    expect(parKey('round-trip', 'b', '0.20.0', 20_000)).not.toBe(parKey('round-trip', 'b', '0.20.0', 200_000));
    expect(parKey('round-trip', 'b', '0.20.0', 20_000)).not.toBe(parKey('round-trip', 'b', '0.20.0', 20_000, 5));
  });
});
