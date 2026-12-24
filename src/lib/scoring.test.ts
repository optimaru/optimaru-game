import { describe, expect, it } from 'vitest';
import {
  atLeastAsGood,
  bestIndex,
  bestRank,
  formatGap,
  formatPercent,
  gapTo,
  rankName,
  squares,
  strictlyBetter,
} from './scoring';

describe('gapTo', () => {
  it('ranks at the edges with exact arithmetic', () => {
    const rank = (value: number, par = 10_000) => gapTo(value, par, 'lower').rank;
    expect(rank(10_000)).toBe(5);
    expect(rank(9_999)).toBe(5);
    expect(rank(10_001)).toBe(4);
    // Exactly 2% is still within 2%, one unit more is not. The same at 5% and 10%.
    expect(rank(10_200)).toBe(4);
    expect(rank(10_201)).toBe(3);
    expect(rank(10_500)).toBe(3);
    expect(rank(10_501)).toBe(2);
    expect(rank(11_000)).toBe(2);
    expect(rank(11_001)).toBe(1);
    expect(rank(1_000_000)).toBe(1);
  });

  it('does not lose an edge to rounding', () => {
    // 2% of 4,550 is 91: 4,641 / 4,550 - 1 is not exactly 0.02 in a double.
    expect(gapTo(4_641, 4_550, 'lower').rank).toBe(4);
    expect(gapTo(4_642, 4_550, 'lower').rank).toBe(3);
  });

  it('mirrors for a game where more is better', () => {
    const rank = (value: number) => gapTo(value, 10_000, 'higher').rank;
    expect(rank(10_001)).toBe(5);
    expect(rank(10_000)).toBe(5);
    expect(rank(9_800)).toBe(4);
    expect(rank(9_799)).toBe(3);
    expect(rank(9_500)).toBe(3);
    expect(rank(9_000)).toBe(2);
    expect(rank(8_999)).toBe(1);
  });

  it('says who is ahead, and by how much, both ways', () => {
    expect(gapTo(4_620, 4_200, 'lower')).toEqual({ outcome: 'behind', rank: 2, ratio: 0.1, behind: 0.1 });
    expect(gapTo(3_990, 4_200, 'lower')).toEqual({ outcome: 'beat', rank: 5, ratio: -0.05, behind: -0.05 });
    expect(gapTo(90, 100, 'higher')).toEqual({ outcome: 'behind', rank: 2, ratio: -0.1, behind: 0.1 });
    expect(gapTo(110, 100, 'higher')).toEqual({ outcome: 'beat', rank: 5, ratio: 0.1, behind: -0.1 });
    const tie = gapTo(100, 100, 'higher');
    expect(tie).toEqual({ outcome: 'tie', rank: 5, ratio: 0, behind: 0 });
    expect(Object.is(tie.behind, 0)).toBe(true);
  });

  it('copes with a par of nothing and with negative numbers', () => {
    expect(gapTo(0, 0, 'lower')).toMatchObject({ outcome: 'tie', rank: 5, ratio: 0 });
    expect(gapTo(3, 0, 'lower')).toMatchObject({ outcome: 'behind', rank: 1, ratio: Infinity });
    expect(gapTo(3, 0, 'higher')).toMatchObject({ outcome: 'beat', rank: 5, ratio: Infinity, behind: -Infinity });
    // Profit: -98 is better than a par of -100 when more is better.
    expect(gapTo(-98, -100, 'higher')).toMatchObject({ outcome: 'beat', rank: 5, ratio: 0.02 });
    expect(gapTo(-102, -100, 'higher')).toMatchObject({ outcome: 'behind', rank: 4, ratio: -0.02 });
  });
});

describe('how a gap is written', () => {
  it('has a sign, one decimal and a real minus', () => {
    expect(formatGap(0.118, 'en')).toBe('+11.8%');
    expect(formatGap(-0.0042, 'en')).toBe('\u22120.4%');
    expect(formatGap(0, 'en')).toBe('0.0%');
    expect(formatPercent(0.118, 'ko')).toBe('11.8%');
    expect(formatPercent(12.5, 'en')).toBe('1,250.0%');
  });

  it('never writes 0.0% for a gap that is there', () => {
    expect(formatGap(0.0001, 'en')).toBe('+<0.1%');
    expect(formatGap(-0.0001, 'en')).toBe('\u2212<0.1%');
    expect(formatGap(0.0005, 'en')).toBe('+0.1%');
  });

  it('writes an endless gap as a sign', () => {
    expect(formatGap(Infinity, 'en')).toBe('+\u221e');
    expect(formatGap(-Infinity, 'en')).toBe('\u2212\u221e');
  });
});

describe('ranks', () => {
  it('are five squares and words', () => {
    expect(squares(0)).toBe('\u25a1\u25a1\u25a1\u25a1\u25a1');
    expect(squares(2)).toBe('\u25a0\u25a0\u25a1\u25a1\u25a1');
    expect(squares(5)).toBe('\u25a0\u25a0\u25a0\u25a0\u25a0');
    expect(rankName({ rank: 5, outcome: 'tie' }, 'en')).toBe('Tied optimaru');
    expect(rankName({ rank: 5, outcome: 'beat' }, 'en')).toBe("Beat optimaru's answer");
    expect(rankName({ rank: 3, outcome: 'behind' }, 'ko')).toBe('5% 이내');
  });

  it('keep the better one', () => {
    expect(bestRank(0, 3)).toBe(3);
    expect(bestRank(4, 3)).toBe(4);
    expect(bestRank(0, 0)).toBe(0);
  });
});

describe('comparing', () => {
  it('follows the way the game counts', () => {
    expect(strictlyBetter(1, 2, 'lower')).toBe(true);
    expect(strictlyBetter(2, 2, 'lower')).toBe(false);
    expect(strictlyBetter(1, 2, 'higher')).toBe(false);
    expect(atLeastAsGood(2, 2, 'lower')).toBe(true);
    expect(atLeastAsGood(2, 2, 'higher')).toBe(true);
    expect(atLeastAsGood(3, 2, 'lower')).toBe(false);
  });
});

describe('bestIndex', () => {
  it('is the first of the best, whichever way the game counts', () => {
    expect(bestIndex([7, 5, 9, 5], 'lower')).toBe(1);
    expect(bestIndex([7, 9, 5, 9], 'higher')).toBe(1);
    expect(bestIndex([3], 'lower')).toBe(0);
    expect(bestIndex([], 'lower')).toBe(-1);
  });
});
