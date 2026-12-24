import { describe, expect, it } from 'vitest';
import { createRng } from '@/lib/rng';
import game from './index';
import type { BoardLayout, Rect } from './layout';
import { BESIDE, bagScale, blockGlyph, blockRect, cardLines, layoutBoard, neighbour } from './layout';
import { model, weightOf } from './model';
import { oneBag, twoBags } from './view';

/** Every box the site has for a board, from a phone of 320 pixels on: the game's page, the home page, the picture. */
const boxes: Array<{ name: string; width: number; height: number; counts: readonly number[] }> = [];
const every = model.levels.map((level) => level.things);
for (let width = 286; width <= 460; width += 4) {
  boxes.push({ name: 'phone', width, height: width / game.aspect!, counts: every });
}
for (let height = 420; height <= 900; height += 12) {
  boxes.push({ name: 'desktop', width: height * game.wideAspect!, height, counts: every });
}
for (let height = 360; height <= 700; height += 10) {
  boxes.push({ name: 'tablet', width: height * game.aspect!, height, counts: every });
}
// The home page has the daily board, in a box of its own shape: as measured on the page, for its two columns too.
for (const [width, height] of [
  [264, 242],
  [288, 242],
  [304, 246],
  [304, 274],
  [319, 267],
  [334, 316],
  [346, 332],
  [357, 349],
  [372, 372],
  [418, 390],
  [528, 390],
  [280, 450],
  [327, 450],
  [374, 450],
  [349, 490],
  [404, 490],
  [467, 490],
  [599, 490],
  [699, 490],
] as const) {
  boxes.push({ name: 'home', width, height, counts: [14] });
}

/** Rounding of places in fractions of a pixel. */
const HAIR = 1e-6;
const right = (at: Rect) => at.x + at.width;
const bottom = (at: Rect) => at.y + at.height;
const apart = (a: Rect, b: Rect) => Math.max(b.x - right(a), a.x - right(b), b.y - bottom(a), a.y - bottom(b));

function forEveryBox(check: (layout: BoardLayout, where: string) => void): void {
  for (const { name, width, height, counts } of boxes) {
    for (const count of counts) {
      check(layoutBoard(count, width, height), `${name} ${Math.round(width)}x${Math.round(height)}, ${count} things`);
    }
  }
}

describe('the board', () => {
  it('has the words, the bag and all cards in its box, one under the other', () => {
    forEveryBox(({ width, height, read, handle, bag, cards }, where) => {
      expect(read.y, where).toBeGreaterThanOrEqual(0);
      // The handle stands between the words and the bag, and touches neither line.
      expect(bag.y - handle, where).toBeGreaterThan(bottom(read));
      for (const card of cards) {
        expect(card.y, where).toBeGreaterThan(bottom(bag));
        expect(card.x, where).toBeGreaterThanOrEqual(bag.x - HAIR);
        expect(right(card), where).toBeLessThanOrEqual(right(bag) + HAIR);
        expect(bottom(card), where).toBeLessThan(height);
      }
      expect(bag.x + right(bag), where).toBeCloseTo(width);
    });
  });

  it('has a place for every thing, in reading order, none on top of another', () => {
    forEveryBox(({ cards, columns, gap, bag }, where) => {
      cards.forEach((card, i) => {
        for (const other of cards.slice(i + 1)) expect(apart(card, other), where).toBeGreaterThanOrEqual(gap - HAIR);
      });
      const rows = new Map<number, Rect[]>();
      for (const card of cards) rows.set(card.y, [...(rows.get(card.y) ?? []), card]);
      expect(rows.size, where).toBe(Math.ceil(cards.length / columns));
      for (const row of rows.values()) {
        expect([...row].sort((a, b) => a.x - b.x)).toEqual(row);
        // Every row stands in the middle, a short one too.
        expect(row[0]!.x + right(row.at(-1)!), where).toBeCloseTo(bag.x + right(bag));
        // And no thing has a row to itself.
        expect(row.length, where).toBeGreaterThan(1);
      }
    });
  });

  it('gives a finger 44 pixels, half of the space between the cards included', () => {
    forEveryBox(({ card, gap, width }, where) => {
      // On the home page of the smallest phones it is one or two less.
      expect(Math.min(card.width, card.height) + gap, where).toBeGreaterThanOrEqual(width < 300 ? 42 : 44);
    });
  });
});

describe('a card', () => {
  it('has room for all that stands on it', () => {
    forEveryBox(({ card }, where) => {
      const { scale, glyph, width, height, kind, names } = card;
      const lines = cardLines(card);
      const half = (line: readonly [number, number]) => line[1] / 2;
      expect(glyph, where).toBeGreaterThanOrEqual(width < 66 && kind === 'wide' ? 14 : 18);
      expect(glyph, where).toBeLessThanOrEqual(scale.glyph);
      expect(names, where).toBe(lines.name !== null);
      expect(lines.glyph, where).toBeGreaterThanOrEqual(3);
      expect(lines.weight + half(scale.weight), where).toBeLessThanOrEqual(height - 2);
      expect(lines.value + half(scale.value), where).toBeCloseTo(lines.weight - half(scale.weight));
      if (kind === 'tall') {
        const words = lines.name === null ? lines.value - half(scale.value) : lines.name - half(scale.name);
        expect(lines.glyph + glyph, where).toBeCloseTo(words);
        // The tick and the dot stand beside the drawing, or over it.
        const corner = scale.inset + Math.max(scale.tick, scale.dot);
        expect(card.dotAt, where).toBe('upper right');
        expect(Math.max((width - glyph) / 2 + 3, lines.glyph), where).toBeGreaterThanOrEqual(corner);
        expect(width, where).toBeGreaterThanOrEqual(scale.numbers + 2 * scale.side);
        if (names) expect(width, where).toBeGreaterThanOrEqual(scale.longest);
      } else {
        expect(glyph + BESIDE + scale.numbers, where).toBeLessThanOrEqual(width - 2);
        const numbers = [lines.value - half(scale.value), lines.weight + half(scale.weight)] as const;
        expect(lines.glyph + glyph / 2, where).toBeCloseTo((numbers[0] + numbers[1]) / 2);
        if (lines.name === null) {
          // The tick stands over the drawing, the dot under it.
          expect(card.dotAt, where).toBe('lower left');
          expect(lines.glyph, where).toBeGreaterThanOrEqual(scale.inset + scale.dot + 1);
          return;
        }
        expect(lines.name + half(scale.name), where).toBeLessThanOrEqual(lines.glyph + HAIR);
        // The tick and the dot stand beside the name.
        expect((width - scale.longest) / 2, where).toBeGreaterThan(scale.inset + Math.max(scale.tick, scale.dot));
      }
    });
  });

  it('has its name wherever a board of this size is played on a tablet or a desktop', () => {
    for (const count of every) expect(layoutBoard(count, 470, 420).card.names).toBe(true);
  });
});

describe('the bag', () => {
  const level = model.levels[1]!;
  const bag = layoutBoard(level.things, 358, 407).bag;

  it('is as long as the limit is heavy, and everything in it as long as it is heavy', () => {
    const rng = createRng('blocks');
    for (let k = 0; k < 60; k++) {
      const instance = model.generate(`blocks/${k}`, level);
      const taken = rng.shuffle(instance.things.map((_, i) => i)).slice(0, rng.int(1, 9));
      const load = weightOf(instance, taken);
      const view = oneBag(instance, taken, 'mine');
      const scale = bagScale(bag, instance.limit, view.end);
      const places = view.blocks.map((block) => blockRect(bag, scale, block));
      places.forEach((place, i) => {
        // A block and the seam after it.
        expect(place.width + 2).toBeCloseTo(instance.things[taken[i]!]!.weight * scale.unit);
        expect(place.x).toBeCloseTo(i === 0 ? scale.start : right(places[i - 1]!) + 2);
        expect(place.y).toBeGreaterThan(0);
        expect(bottom(place)).toBeLessThan(bag.height);
      });
      // The bag never leaves its place: what sticks out of it makes it smaller.
      expect(right(places.at(-1)!)).toBeLessThan(bag.width);
      const wall = scale.width - scale.start;
      if (load <= instance.limit) {
        expect(scale.width).toBeCloseTo(bag.width);
        expect(right(places.at(-1)!)).toBeLessThan(wall);
      } else {
        expect(right(places.at(-1)!) + 2).toBeCloseTo(wall + (load - instance.limit) * scale.unit);
      }
    }
  });

  it('is divided where two bags differ, and lets neither side cover the other', () => {
    const instance = model.generate('two bags', level);
    const view = twoBags(instance, [0, 1, 2], [2, 3, 4]);
    const scale = bagScale(bag, instance.limit, view.end);
    const places = view.blocks.map((block) => ({ ...block, ...blockRect(bag, scale, block) }));
    places.forEach((a, i) => {
      for (const b of places.slice(i + 1)) expect(apart(a, b)).toBeGreaterThanOrEqual(2 - HAIR);
    });
    const [upper, lower] = (['upper', 'lower'] as const).map((lane) => places.find((place) => place.lane === lane)!);
    const whole = places.find((place) => place.lane === 'whole')!;
    expect(upper!.y).toBe(whole.y);
    expect(bottom(lower!)).toBeCloseTo(bottom(whole));
    expect(upper!.height).toBe(lower!.height);
  });

  it('shows a drawing on every block that has room for one', () => {
    expect(blockGlyph({ x: 0, y: 0, width: 13, height: 60 })).toBe(0);
    expect(blockGlyph({ x: 0, y: 0, width: 14, height: 60 })).toBe(12);
    expect(blockGlyph({ x: 0, y: 0, width: 60, height: 20 })).toBe(18);
    expect(blockGlyph({ x: 0, y: 0, width: 200, height: 80 })).toBe(34);
  });
});

describe('the arrow keys', () => {
  // Five in a row on a phone: 0 to 4, 5 to 9, and 10 to 13 in the middle under them.
  const layout = layoutBoard(14, 358, 407);
  const go = (from: number, ...steps: Array<'left' | 'right' | 'up' | 'down'>) =>
    steps.reduce((at, step) => neighbour(layout, at, step), from);

  it('go to the card next to this one', () => {
    expect(layout.columns).toBe(5);
    expect(go(6, 'left')).toBe(5);
    expect(go(6, 'right')).toBe(7);
    expect(go(6, 'up')).toBe(1);
    expect(go(1, 'down')).toBe(6);
    // On from the end of a row to the next one, as in reading.
    expect(go(4, 'right')).toBe(5);
    expect(go(5, 'left')).toBe(4);
  });

  it('find the nearest card of a shorter row', () => {
    expect(go(5, 'down')).toBe(10);
    expect(go(9, 'down')).toBe(13);
    expect([5, 6]).toContain(go(10, 'up'));
    expect([8, 9]).toContain(go(13, 'up'));
  });

  it('stop at the edge of the table', () => {
    expect(go(0, 'left')).toBe(0);
    expect(go(13, 'right')).toBe(13);
    expect(go(2, 'up')).toBe(2);
    expect(go(12, 'down')).toBe(12);
  });

  it('reach every card from every other, in any box', () => {
    forEveryBox((any, where) => {
      const reached = new Set([0]);
      for (const at of reached) {
        for (const step of ['left', 'right', 'up', 'down'] as const) reached.add(neighbour(any, at, step));
      }
      expect(reached.size, where).toBe(any.cards.length);
    });
  });
});
