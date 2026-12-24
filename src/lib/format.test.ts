import { describe, expect, it } from 'vitest';
import { formatClock, formatCount, formatEngineTime, timeRatio } from './format';

describe('formatClock', () => {
  it('writes whole seconds, rounded down', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(999)).toBe('0:00');
    expect(formatClock(7_400)).toBe('0:07');
    expect(formatClock(72_000)).toBe('1:12');
    expect(formatClock(3_599_999)).toBe('59:59');
    expect(formatClock(3_723_000)).toBe('1:02:03');
    expect(formatClock(-5)).toBe('0:00');
  });
});

describe('formatEngineTime', () => {
  it('has a digit after the point only where it says something', () => {
    expect(formatEngineTime(0, 'en')).toBe('<0.1 ms');
    expect(formatEngineTime(0.049, 'en')).toBe('<0.1 ms');
    expect(formatEngineTime(0.05, 'en')).toBe('0.1 ms');
    expect(formatEngineTime(3.44, 'en')).toBe('3.4 ms');
    expect(formatEngineTime(9.94, 'en')).toBe('9.9 ms');
    expect(formatEngineTime(9.96, 'en')).toBe('10 ms');
    expect(formatEngineTime(38.2, 'en')).toBe('38 ms');
    expect(formatEngineTime(999.4, 'en')).toBe('999 ms');
    expect(formatEngineTime(999.6, 'en')).toBe('1.0 s');
    expect(formatEngineTime(1_234, 'ko')).toBe('1.2 s');
    expect(formatEngineTime(99_940, 'en')).toBe('99.9 s');
    expect(formatEngineTime(99_960, 'en')).toBe('100 s');
  });

  it('never prints NaN', () => {
    expect(formatEngineTime(Number.NaN, 'en')).toBe('0 ms');
    expect(formatEngineTime(-1, 'en')).toBe('0 ms');
  });
});

describe('formatCount', () => {
  it('separates thousands', () => {
    expect(formatCount(20_000, 'en')).toBe('20,000');
    expect(formatCount(1_234_567, 'ko')).toBe('1,234,567');
  });
});

describe('timeRatio', () => {
  it('is a round figure of two digits', () => {
    expect(timeRatio(72_000, 38)).toBe(1_900);
    expect(timeRatio(72_000, 4)).toBe(18_000);
    expect(timeRatio(5_000, 1_000)).toBe(5);
    expect(timeRatio(25_000, 1_000)).toBe(25);
  });

  it('is null when it would say nothing', () => {
    expect(timeRatio(1_900, 1_000)).toBeNull();
    expect(timeRatio(0, 10)).toBeNull();
    expect(timeRatio(1_000, 0)).toBeNull();
  });
});
