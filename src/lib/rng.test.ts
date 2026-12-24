import { describe, expect, it } from 'vitest';
import { createRng, hash32 } from './rng';

describe('createRng', () => {
  it('gives the same sequence for the same seed', () => {
    const a = createRng('route:2026-12-24');
    const b = createRng('route:2026-12-24');
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });

  it('pins the stream, so a puzzle never changes under a refactor', () => {
    const rng = createRng('pinned');
    const draws = Array.from({ length: 5 }, () => rng.int(0, 999));
    // Written out, not a snapshot: a snapshot update must never be able to move these.
    expect(draws).toEqual([930, 70, 543, 868, 961]);
    expect(hash32('pinned')).toBe(3439980963);
  });

  it('differs between seeds', () => {
    const a = createRng('a');
    const b = createRng('b');
    const same = Array.from({ length: 20 }, () => a.next() === b.next()).filter(Boolean).length;
    expect(same).toBeLessThan(3);
  });

  it('keeps next() in [0, 1) and int() inside its bounds', () => {
    const rng = createRng(7);
    for (let i = 0; i < 5000; i++) {
      const x = rng.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      const k = rng.int(-3, 4);
      expect(k).toBeGreaterThanOrEqual(-3);
      expect(k).toBeLessThanOrEqual(4);
    }
  });

  it('covers every value of a small range', () => {
    const rng = createRng('cover');
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(rng.int(1, 6));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('shuffles into a permutation', () => {
    const rng = createRng('shuffle');
    const items = Array.from({ length: 30 }, (_, i) => i);
    const shuffled = rng.shuffle([...items]);
    expect([...shuffled].sort((x, y) => x - y)).toEqual(items);
    expect(shuffled).not.toEqual(items);
  });

  it('forks without advancing the parent', () => {
    const a = createRng('parent');
    const b = createRng('parent');
    const child = a.fork('child');
    child.next();
    child.next();
    expect(a.next()).toBe(b.next());
    expect(createRng('parent').fork('child').next()).toBe(createRng('parent').fork('child').next());
    expect(createRng('parent').fork('x').next()).not.toBe(createRng('parent').fork('y').next());
  });

  it('rejects bad ranges', () => {
    const rng = createRng(1);
    expect(() => rng.int(3, 2)).toThrow(RangeError);
    expect(() => rng.int(0.5, 2)).toThrow(RangeError);
    expect(() => rng.pick([])).toThrow(RangeError);
  });
});
