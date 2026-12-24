import { describe, expect, it } from 'vitest';
import { crossingPoint, distance2, distanceToSegment2, isqrt, segmentsCross } from './geometry';

const p = (x: number, y: number) => ({ x, y });

describe('segmentsCross', () => {
  it('is true for an X, whichever way the legs are written', () => {
    const [a, b, c, d] = [p(0, 0), p(10, 10), p(0, 10), p(10, 0)] as const;
    expect(segmentsCross(a, b, c, d)).toBe(true);
    expect(segmentsCross(b, a, c, d)).toBe(true);
    expect(segmentsCross(c, d, b, a)).toBe(true);
  });

  it('is false for legs that share a stop, touch, or lie along each other', () => {
    // Two legs of a loop that meet at a stop.
    expect(segmentsCross(p(0, 0), p(10, 0), p(10, 0), p(10, 10))).toBe(false);
    // A T: one leg ends on the other.
    expect(segmentsCross(p(0, 0), p(10, 0), p(5, 0), p(5, 10))).toBe(false);
    // On one line, overlapping and apart.
    expect(segmentsCross(p(0, 0), p(10, 0), p(5, 0), p(15, 0))).toBe(false);
    expect(segmentsCross(p(0, 0), p(4, 0), p(5, 0), p(15, 0))).toBe(false);
    // The lines meet, the segments do not.
    expect(segmentsCross(p(0, 0), p(1, 1), p(0, 10), p(10, 0))).toBe(false);
    // Parallel.
    expect(segmentsCross(p(0, 0), p(10, 0), p(0, 5), p(10, 5))).toBe(false);
  });
});

describe('crossingPoint', () => {
  it('is where the two lines meet', () => {
    expect(crossingPoint(p(0, 0), p(10, 10), p(0, 10), p(10, 0))).toEqual({ x: 5, y: 5 });
    expect(crossingPoint(p(0, 0), p(8, 0), p(2, -3), p(2, 9))).toEqual({ x: 2, y: 0 });
  });

  it('is null for parallel lines', () => {
    expect(crossingPoint(p(0, 0), p(10, 0), p(0, 5), p(10, 5))).toBeNull();
  });
});

describe('distances', () => {
  it('measures to a point, a segment and its ends', () => {
    expect(distance2(p(0, 0), p(3, 4))).toBe(25);
    expect(distanceToSegment2(p(5, 3), p(0, 0), p(10, 0))).toBe(9);
    // Beyond an end the end counts.
    expect(distanceToSegment2(p(13, 4), p(0, 0), p(10, 0))).toBe(25);
    expect(distanceToSegment2(p(-3, 4), p(0, 0), p(10, 0))).toBe(25);
    // A segment of no length is a point.
    expect(distanceToSegment2(p(3, 4), p(0, 0), p(0, 0))).toBe(25);
  });
});

describe('isqrt', () => {
  it('is the exact floor of the root', () => {
    for (let root = 0; root < 3000; root++) {
      expect(isqrt(root * root)).toBe(root);
      expect(isqrt(root * root + 2 * root)).toBe(root);
      if (root > 0) expect(isqrt(root * root - 1)).toBe(root - 1);
    }
  });

  it('stays exact where doubles are only just exact', () => {
    const root = 94_906_265;
    expect(isqrt(root * root)).toBe(root);
    expect(isqrt(root * root - 1)).toBe(root - 1);
  });
});
