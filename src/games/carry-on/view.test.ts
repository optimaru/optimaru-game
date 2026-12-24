import { describe, expect, it } from 'vitest';
import { glyphs } from './glyphs';
import type { CarryOnInstance } from './model';
import { thingKinds } from './things';
import { compareBags, filledBag, oneBag, sameBag, twoBags } from './view';

/** Six things; thing i weighs i + 1. */
const table: CarryOnInstance = {
  limit: 12,
  things: thingKinds.slice(0, 6).map((kind, i) => ({ kind, weight: i + 1, value: 10 * i })),
};

describe('one bag', () => {
  it('has its things side by side, in the order they were packed', () => {
    const view = oneBag(table, [4, 0, 2], 'mine');
    expect(view.blocks).toEqual([
      { thing: 4, owner: 'mine', lane: 'whole', from: 0, weight: 5 },
      { thing: 0, owner: 'mine', lane: 'whole', from: 5, weight: 1 },
      { thing: 2, owner: 'mine', lane: 'whole', from: 6, weight: 3 },
    ]);
    expect(view.end).toBe(9);
    expect(view.owners).toEqual(['mine', null, 'mine', null, 'mine', null]);
  });

  it('may be empty, or reach beyond the limit', () => {
    expect(oneBag(table, [], 'rival')).toEqual({ owners: new Array(6).fill(null), blocks: [], end: 0 });
    expect(oneBag(table, [5, 4, 3], 'mine').end).toBe(15);
  });
});

describe('a bag that optimaru filled up', () => {
  it('has what stays at the wall, in the order it was packed, and what was added behind it', () => {
    const view = filledBag(table, [4, 1], [1, 3, 4, 0]);
    expect(view.blocks).toEqual([
      { thing: 4, owner: 'mine', lane: 'whole', from: 0, weight: 5 },
      { thing: 1, owner: 'mine', lane: 'whole', from: 5, weight: 2 },
      { thing: 3, owner: 'rival', lane: 'whole', from: 7, weight: 4 },
      { thing: 0, owner: 'rival', lane: 'whole', from: 11, weight: 1 },
    ]);
    expect(view.end).toBe(12);
    expect(view.owners).toEqual(['rival', 'mine', null, 'rival', 'mine', null]);
  });

  it('is optimaru\u2019s alone when nothing stays, and the player\u2019s when nothing came to it', () => {
    expect(filledBag(table, [], [5, 0])).toEqual(oneBag(table, [5, 0], 'rival'));
    expect(filledBag(table, [2, 0], [0, 2])).toEqual(oneBag(table, [2, 0], 'mine'));
  });
});

describe('two bags in one', () => {
  it('have what they share at the wall, and after it one side over the other', () => {
    const view = twoBags(table, [3, 1, 0], [5, 1]);
    expect(view.blocks).toEqual([
      { thing: 1, owner: 'both', lane: 'whole', from: 0, weight: 2 },
      { thing: 3, owner: 'mine', lane: 'upper', from: 2, weight: 4 },
      { thing: 0, owner: 'mine', lane: 'upper', from: 6, weight: 1 },
      { thing: 5, owner: 'rival', lane: 'lower', from: 2, weight: 6 },
    ]);
    // As long as the longer of the two.
    expect(view.end).toBe(8);
    expect(view.owners).toEqual(['mine', 'both', null, 'mine', null, 'rival']);
  });

  it('are told apart thing by thing', () => {
    expect(compareBags([3, 1, 0], [0, 5, 1])).toEqual({ shared: [1, 0], onlyMine: [3], onlyRival: [5] });
    expect(compareBags([], [2])).toEqual({ shared: [], onlyMine: [], onlyRival: [2] });
  });

  it('are the same bag whatever the order they were packed in', () => {
    expect(sameBag([1, 2, 3], [3, 1, 2])).toBe(true);
    expect(sameBag([1, 2], [1, 2, 3])).toBe(false);
    expect(sameBag([1, 2, 3], [1, 2, 4])).toBe(false);
    expect(sameBag([], [])).toBe(true);
  });
});

describe('the drawings', () => {
  it('are there for every thing: lines, and round nodes inside the box of 64 units', () => {
    expect(Object.keys(glyphs).sort()).toEqual([...thingKinds].sort());
    for (const kind of thingKinds) {
      const { line, dots = [] } = glyphs[kind];
      expect(line, kind).toMatch(/^M[-\d.\s,MLHVCSAZlhvcsaz]+$/);
      for (const [x, y, radius] of dots) {
        expect(Math.min(x, y) - radius, kind).toBeGreaterThanOrEqual(2);
        expect(Math.max(x, y) + radius, kind).toBeLessThanOrEqual(62);
      }
    }
    expect(new Set(thingKinds.map((kind) => glyphs[kind].line)).size).toBe(thingKinds.length);
  });
});
