import { describe, expect, it } from 'vitest';
import type { BoardSource } from './board';
import { boardKey, boardQuery, cleanSeed, dailyBoard, freeBoard, randomSeed, readBoard } from './board';

const label = { en: 'x', ko: 'x' };
const source: BoardSource = {
  id: 'round-trip',
  levels: [
    { id: 'small', label, parSteps: 10 },
    { id: 'day', label, parSteps: 20, free: false },
    { id: 'large', label, parSteps: 30 },
  ],
  dailyLevel: 'day',
};
const today = '2026-12-30';

describe('boards', () => {
  it('of a day are the same for everyone', () => {
    expect(dailyBoard(source, '2026-12-24')).toEqual({
      game: 'round-trip',
      level: 'day',
      seed: 'round-trip:2026-12-24',
      daily: { date: '2026-12-24', number: 1 },
      free: null,
    });
  });

  it('of free play never have the seed of a day', () => {
    const board = freeBoard(source, 'large', '2026-12-24');
    expect(board.seed).toBe('round-trip/2026-12-24');
    expect(board.level).toBe('large');
    expect(board.daily).toBeNull();
  });

  it('have different keys when they are different boards', () => {
    const keys = [
      dailyBoard(source, '2026-12-24'),
      dailyBoard(source, '2026-12-25'),
      freeBoard(source, 'small', 'abc'),
      freeBoard(source, 'large', 'abc'),
      freeBoard(source, 'large', '2026-12-24'),
    ].map(boardKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('seeds in an address', () => {
  it('are cleaned to letters, digits and hyphens', () => {
    expect(cleanSeed('K3X9qf')).toBe('k3x9qf');
    expect(cleanSeed('  a b/c?&d<e> ')).toBe('abcde');
    expect(cleanSeed('x'.repeat(200))).toHaveLength(24);
    for (const nothing of ['', '???', null, undefined]) expect(cleanSeed(nothing)).toBeNull();
  });

  it('are drawn from the numbers they are given', () => {
    let next = 0;
    expect(randomSeed(() => next++)).toBe('abcdef');
    expect(randomSeed(() => 35)).toBe('999999');
    const drawn = randomSeed();
    expect(cleanSeed(drawn)).toBe(drawn);
    expect(drawn).toHaveLength(6);
  });
});

describe('readBoard', () => {
  it('opens today without a query', () => {
    expect(readBoard(source, '', today)).toEqual({ board: dailyBoard(source, today), vs: null });
  });

  it('opens the board of a day, with the friend who sent it', () => {
    expect(readBoard(source, '?d=2026-12-24&vs=4127', today)).toEqual({
      board: dailyBoard(source, '2026-12-24'),
      vs: 4127,
    });
  });

  it('opens a free-play board', () => {
    expect(readBoard(source, '?seed=k3x9qf&level=large&vs=0', today)).toEqual({
      board: freeBoard(source, 'large', 'k3x9qf'),
      vs: 0,
    });
    // A level that does not exist is the daily one.
    expect(readBoard(source, '?seed=k3x9qf&level=huge', today).board.level).toBe('day');
  });

  it('opens today for a day that cannot be opened, and forgets the friend: that was another board', () => {
    for (const d of ['2026-12-23', '2027-01-01', '2026-13-45', 'yesterday', '']) {
      expect(readBoard(source, `?d=${d}&vs=4127`, today)).toEqual({ board: dailyBoard(source, today), vs: null });
    }
  });

  it('ignores a friend\u2019s number that is not one', () => {
    for (const vs of ['-3', '1.5', '1e3', 'NaN', '', '99999999999999999999', '0x10']) {
      expect(readBoard(source, `?d=2026-12-24&vs=${vs}`, today).vs).toBeNull();
    }
  });

  it('survives anything in the address', () => {
    for (const search of [
      '?%%%',
      '?seed=%F0%9F%98%80',
      '?d',
      '?level=large',
      '?__proto__=1',
      '&&&=',
      '?seed=&d=&vs=',
    ]) {
      const { board } = readBoard(source, search, today);
      expect(board.game).toBe('round-trip');
      expect(board.seed.length).toBeGreaterThan(0);
    }
  });
});

describe('boardQuery', () => {
  it('is read back as the same board', () => {
    const boards = [
      dailyBoard(source, today),
      dailyBoard(source, '2026-12-24'),
      freeBoard(source, 'small', 'abc-1'),
      freeBoard(source, 'large', '2026-12-24'),
    ];
    for (const board of boards) {
      expect(readBoard(source, boardQuery(board), today)).toEqual({ board, vs: null });
      expect(readBoard(source, boardQuery(board, { vs: 77 }), today)).toEqual({ board, vs: 77 });
      expect(readBoard(source, boardQuery(board, { today }), today)).toEqual({ board, vs: null });
    }
  });

  it('leaves today out only when it is told what today is', () => {
    expect(boardQuery(dailyBoard(source, today), { today })).toBe('');
    // A link for a friend names the day: tomorrow it must still open this board.
    expect(boardQuery(dailyBoard(source, today))).toBe('?d=2026-12-30');
  });

  it('carries only a number that reads back exactly', () => {
    const board = dailyBoard(source, '2026-12-24');
    for (const vs of [-1, 1.5, Number.NaN, Infinity, null]) expect(boardQuery(board, { vs })).toBe('?d=2026-12-24');
  });
});
