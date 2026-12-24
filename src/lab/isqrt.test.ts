import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib/rng';
import { COORD_MAX } from './instance.ts';
import { ISQRT_MAX, isqrt, roundedDistance, truncatedTenths } from './isqrt.ts';

/** floor(sqrt(n)) in arbitrary precision (Newton's method on integers): the reference. */
function bigIsqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  for (;;) {
    const next = (x + n / x) >> 1n;
    if (next >= x) return x;
    x = next;
  }
}

/** The two conventions from their definitions, in arbitrary precision. */
const bigSquare = (dx: number, dy: number): bigint => BigInt(dx) * BigInt(dx) + BigInt(dy) * BigInt(dy);
// floor(sqrt(s) + 1/2) is the largest r with r - 1/2 <= sqrt(s), that is (2r - 1)^2 <= 4s.
const bigRounded = (dx: number, dy: number): bigint => (bigIsqrt(4n * bigSquare(dx, dy)) + 1n) / 2n;
// floor(10 sqrt(s)) = floor(sqrt(100 s)).
const bigTenths = (dx: number, dy: number): bigint => bigIsqrt(100n * bigSquare(dx, dy));

/** The largest argument a file can cause: two nodes at opposite corners, in tenths. */
const LARGEST = 100 * 2 * (2 * COORD_MAX) ** 2;

describe('isqrt', () => {
  it('covers every argument a file can cause', () => {
    expect(LARGEST).toBe(8e14);
    expect(LARGEST).toBeLessThan(ISQRT_MAX);
    expect(ISQRT_MAX).toBeLessThan(Number.MAX_SAFE_INTEGER);
  });

  it('is exact at both ends of every interval between two squares, over the whole range', () => {
    // floor(sqrt(v)) is r exactly for r^2 <= v <= (r + 1)^2 - 1, so these are the arguments where a guess that
    // is off by a rounding error would show. Every interval up to the largest argument is tested, with integers
    // a double holds exactly.
    const top = Math.floor(Math.sqrt(LARGEST)) + 1;
    let wrong = 0;
    for (let r = 0; r <= top; r++) {
      const square = r * r;
      if (isqrt(square) !== r) wrong += 1;
      if (isqrt(square + 2 * r) !== r) wrong += 1;
    }
    expect(top).toBeGreaterThan(28_000_000);
    expect(wrong).toBe(0);
  });

  it('equals BigInt arithmetic around squares and on random arguments up to its limit', () => {
    const rng = createRng('isqrt');
    const values: number[] = [0, 1, 2, 3, 4, 5, ISQRT_MAX, ISQRT_MAX - 1, LARGEST, LARGEST - 1, LARGEST + 1];
    for (let i = 0; i < 20_000; i++) {
      const r = rng.int(1, 2 ** 26 - 1);
      values.push(r * r - 1, r * r, r * r + 1, r * r + 2 * r);
      values.push(rng.int(0, 2 ** 26) * 2 ** 26 - rng.int(0, 2 ** 25));
    }
    const wrong = values.filter((v) => v >= 0 && BigInt(isqrt(v)) !== bigIsqrt(BigInt(v)));
    expect(wrong).toEqual([]);
  });
});

describe('the distance rules', () => {
  it('round and truncate as published on legs worked out by hand', () => {
    // sqrt(2) = 1.414..., sqrt(13) = 3.605..., sqrt(5) = 2.236..., a 3-4-5 triangle is exact.
    expect([roundedDistance(1, 1), truncatedTenths(1, 1)]).toEqual([1, 14]);
    expect([roundedDistance(2, 3), truncatedTenths(2, 3)]).toEqual([4, 36]);
    expect([roundedDistance(-2, 1), truncatedTenths(-2, 1)]).toEqual([2, 22]);
    expect([roundedDistance(3, -4), truncatedTenths(3, -4)]).toEqual([5, 50]);
    expect([roundedDistance(0, 0), truncatedTenths(0, 0)]).toEqual([0, 0]);
  });

  it('never meets a tie, and gets the two neighbours of every half-way point right', () => {
    // r + 1/2 squared is r^2 + r + 1/4, which no integer equals: r^2 + r rounds down to r, r^2 + r + 1 rounds
    // up to r + 1. In terms of 4s: isqrt(4r^2 + 4r) = 2r and isqrt(4r^2 + 4r + 4) = 2r + 1.
    const round = (s: number): number => Math.floor((isqrt(4 * s) + 1) / 2);
    let wrong = 0;
    for (let r = 0; r <= 2_900_000; r++) {
      if (round(r * r + r) !== r) wrong += 1;
      if (round(r * r + r + 1) !== r + 1) wrong += 1;
    }
    expect(wrong).toBe(0);
  });

  it('are exact for every pair of points of a 1,000 x 1,000 square (all of XTW)', () => {
    let wrong = 0;
    for (let dx = 0; dx <= 1000; dx++) {
      for (let dy = 0; dy <= dx; dy++) {
        const s = dx * dx + dy * dy;
        const rounded = roundedDistance(dx, dy);
        const tenths = truncatedTenths(dx, dy);
        // The definitions as inequalities between integers.
        if (!((2 * rounded - 1) ** 2 <= 4 * s || rounded === 0) || !(4 * s < (2 * rounded + 1) ** 2)) wrong += 1;
        if (!(tenths ** 2 <= 100 * s) || !(100 * s < (tenths + 1) ** 2)) wrong += 1;
      }
    }
    expect(wrong).toBe(0);
  });

  it('equal BigInt arithmetic over the whole coordinate range', () => {
    const rng = createRng('distances');
    const reach = 2 * COORD_MAX;
    const pairs: [number, number][] = [
      [reach, reach],
      [reach, 0],
      [reach, reach - 1],
      [1, reach],
    ];
    for (const span of [10, 100, 1000, 10_000, 100_000, reach]) {
      for (let i = 0; i < 10_000; i++) pairs.push([rng.int(-span, span), rng.int(-span, span)]);
    }
    const wrong = pairs.filter(
      ([dx, dy]) =>
        BigInt(roundedDistance(dx, dy)) !== bigRounded(dx, dy) || BigInt(truncatedTenths(dx, dy)) !== bigTenths(dx, dy)
    );
    expect(wrong).toEqual([]);
  });
});
