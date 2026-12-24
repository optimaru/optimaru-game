import { describe, expect, it } from 'vitest';
import { planReplay, thin } from './replay';

describe('planReplay', () => {
  it('shows every frame of a short solve, long enough to read', () => {
    expect(planReplay(3)).toEqual({ frames: [0, 1, 2], holdMs: 1100 });
    expect(planReplay(1)).toEqual({ frames: [0], holdMs: 1100 });
    expect(planReplay(0).frames).toEqual([]);
  });

  it('thins a long solve evenly and keeps both ends', () => {
    for (const count of [13, 24, 50, 999]) {
      const { frames, holdMs } = planReplay(count);
      expect(frames).toHaveLength(12);
      expect(frames[0]).toBe(0);
      expect(frames.at(-1)).toBe(count - 1);
      // In order, and none twice.
      for (let k = 1; k < frames.length; k++) expect(frames[k]!).toBeGreaterThan(frames[k - 1]!);
      expect(holdMs * frames.length).toBeLessThanOrEqual(6100);
    }
  });

  it('keeps to the times it is given', () => {
    expect(planReplay(10, { targetMs: 1000, minHoldMs: 200 }).holdMs).toBe(200);
    expect(planReplay(4, { targetMs: 2000 }).holdMs).toBe(500);
    expect(planReplay(2, { targetMs: 60_000, maxHoldMs: 900 }).holdMs).toBe(900);
  });
});

describe('thin', () => {
  it('keeps the first and the last and copies the list', () => {
    const items = Array.from({ length: 100 }, (_, i) => i);
    const kept = thin(items, 24);
    expect(kept).toHaveLength(24);
    expect(kept[0]).toBe(0);
    expect(kept.at(-1)).toBe(99);
    const all = thin(items, 100);
    expect(all).toEqual(items);
    expect(all).not.toBe(items);
    expect(thin([], 5)).toEqual([]);
  });
});
