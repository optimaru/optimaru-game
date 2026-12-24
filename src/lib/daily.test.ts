import { describe, expect, it } from 'vitest';
import { catalog } from '@/games/catalog';
import {
  DAILY_EPOCH,
  addDays,
  dailyNumber,
  dailySeed,
  dateOfDaily,
  dateOfIndex,
  dayIndex,
  daysBetween,
  featuredGame,
  formatDay,
  isDateKey,
  localDateKey,
  openableDaily,
  weekday,
} from './daily';

describe('date keys', () => {
  it('accepts real calendar dates only', () => {
    for (const good of ['2026-12-24', '2028-02-29', '2000-02-29', '1999-12-31']) expect(isDateKey(good)).toBe(true);
    for (const bad of [
      '2026-02-29',
      '2100-02-29',
      '2026-02-30',
      '2026-13-01',
      '2026-00-10',
      '2026-01-00',
      '2026-1-1',
      '26-12-24',
      '2026-12-24T00:00',
      ' 2026-12-24',
      '',
      null,
      undefined,
      20261224,
    ]) {
      expect(isDateKey(bad)).toBe(false);
    }
  });

  it('counts days across months, years and leap days', () => {
    expect(dayIndex('1970-01-01')).toBe(0);
    expect(dateOfIndex(0)).toBe('1970-01-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(daysBetween('2026-12-24', '2027-12-24')).toBe(365);
    expect(daysBetween('2027-12-24', '2028-12-24')).toBe(366);
    expect(daysBetween('2026-12-25', '2026-12-24')).toBe(-1);
    for (let index = 20_000; index < 21_500; index++) expect(dayIndex(dateOfIndex(index))).toBe(index);
  });

  it('refuses to count from something that is not a date', () => {
    expect(() => dayIndex('yesterday')).toThrow(RangeError);
  });

  it('knows the weekday', () => {
    expect(weekday('1970-01-01')).toBe(4);
    expect(weekday('2026-12-24')).toBe(4);
    expect(weekday('2026-12-27')).toBe(0);
    expect(weekday('1969-12-28')).toBe(0);
  });
});

describe('the visitor\u2019s date', () => {
  // The same instant is three different dates around the world.
  const instant = new Date('2026-12-24T11:30:00Z');

  it('is the date on the wall calendar of a time zone', () => {
    expect(localDateKey(instant, 'UTC')).toBe('2026-12-24');
    expect(localDateKey(instant, 'Asia/Seoul')).toBe('2026-12-24');
    expect(localDateKey(instant, 'Pacific/Kiritimati')).toBe('2026-12-25');
    expect(localDateKey(instant, 'Pacific/Pago_Pago')).toBe('2026-12-24');
    expect(localDateKey(new Date('2026-12-24T10:30:00Z'), 'Pacific/Pago_Pago')).toBe('2026-12-23');
  });

  it('changes at local midnight', () => {
    expect(localDateKey(new Date('2026-12-24T14:59:59Z'), 'Asia/Seoul')).toBe('2026-12-24');
    expect(localDateKey(new Date('2026-12-24T15:00:00Z'), 'Asia/Seoul')).toBe('2026-12-25');
    expect(localDateKey(new Date('2027-01-01T04:59:59Z'), 'America/New_York')).toBe('2026-12-31');
    expect(localDateKey(new Date('2027-01-01T05:00:00Z'), 'America/New_York')).toBe('2027-01-01');
  });

  it('does not skip or repeat a day when the clocks change', () => {
    // In Berlin 2027-03-28 is 23 hours long and 2027-10-31 is 25: walked through hour by hour.
    for (const day of ['2027-03-28', '2027-10-31']) {
      const start = Date.parse(`${addDays(day, -1)}T12:00:00Z`);
      const seen: string[] = [];
      for (let hour = 0; hour < 48; hour++) {
        const key = localDateKey(new Date(start + hour * 3_600_000), 'Europe/Berlin');
        if (seen.at(-1) !== key) seen.push(key);
      }
      expect(seen).toEqual([addDays(day, -1), day, addDays(day, 1)]);
    }
  });

  it('uses the device\u2019s own zone by default', () => {
    // Whatever zone the tests run in, the local parts of a Date say which day it is there.
    const now = new Date(2026, 11, 24, 23, 59, 59);
    expect(localDateKey(now)).toBe('2026-12-24');
    expect(localDateKey(new Date(2026, 11, 25, 0, 0, 0))).toBe('2026-12-25');
  });
});

describe('daily boards', () => {
  it('are numbered from the first day', () => {
    expect(DAILY_EPOCH).toBe('2026-12-24');
    expect(dailyNumber('2026-12-24')).toBe(1);
    expect(dailyNumber('2026-12-25')).toBe(2);
    expect(dailyNumber('2027-12-24')).toBe(366);
    expect(dailyNumber('2026-12-23')).toBe(0);
    for (const number of [1, 2, 8, 100, 1000]) expect(dailyNumber(dateOfDaily(number))).toBe(number);
  });

  it('have the seed of their game and date, the same for everyone', () => {
    expect(dailySeed('round-trip', '2026-12-24')).toBe('round-trip:2026-12-24');
  });

  it('open from the first day to tomorrow', () => {
    const today = '2026-12-30';
    expect(openableDaily('2026-12-24', today)).toBe('2026-12-24');
    expect(openableDaily('2026-12-30', today)).toBe('2026-12-30');
    // A friend whose calendar is already on tomorrow.
    expect(openableDaily('2026-12-31', today)).toBe('2026-12-31');
    expect(openableDaily('2027-01-01', today)).toBeNull();
    expect(openableDaily('2026-12-23', today)).toBeNull();
    expect(openableDaily('2026-12-32', today)).toBeNull();
    expect(openableDaily(null, today)).toBeNull();
  });
});

describe('the featured game', () => {
  const all = catalog.map((entry) => entry.id);

  it('is the only live game every day', () => {
    for (let day = 0; day < 14; day++) {
      expect(featuredGame(addDays('2026-12-24', day), ['round-trip'])).toBe('round-trip');
    }
  });

  it('gives each of seven games one weekday', () => {
    expect(all).toHaveLength(7);
    const week = Array.from({ length: 7 }, (_, day) => featuredGame(addDays('2026-12-24', day), all));
    expect(new Set(week).size).toBe(7);
    expect(featuredGame('2026-12-31', all)).toBe(week[0]);
  });

  it('is none when nothing is live', () => {
    expect(featuredGame('2026-12-24', [])).toBeNull();
  });
});

describe('formatDay', () => {
  it('names the day in the page language, whatever zone the reader is in', () => {
    expect(formatDay('2026-12-24', 'en')).toBe('Dec 24');
    expect(formatDay('2026-12-24', 'ko')).toBe('12월 24일');
    expect(formatDay('2027-01-01', 'en')).toBe('Jan 1');
    expect(formatDay('nonsense', 'en')).toBe('nonsense');
  });
});
