// Where the trucks and the boxes stand, for every shape of board the site gives this game: a phone's column, the
// square beside the numbers on a desktop, the home page's own box, the share picture.
import { describe, expect, it } from 'vitest';
import type { Box } from './floor';
import { waysOf } from './floor';
import type { PairLayout, PlayLayout, Rect } from './layout';
import { distanceTo, labelIn, layoutPair, layoutPlay, quarter, rectOn, trayOrder } from './layout';
import { model } from './model';

const boards: readonly (readonly [name: string, width: number, height: number])[] = [
  ['phone, 390 px', 356, 424],
  ['small phone, 360 px', 326, 388],
  ['desktop', 608, 608],
  ['wide desktop', 760, 760],
  ['home page, small phone', 304, 246],
  ['home page, phone', 356, 300],
  ['home page, tablet', 467, 490],
  ['share picture', 410, 410],
];

const right = ({ x, width }: Rect): number => x + width;
const bottom = ({ y, height }: Rect): number => y + height;
const isInside = (inner: Rect, outer: Rect): boolean =>
  inner.x >= outer.x - 0.01 &&
  inner.y >= outer.y - 0.01 &&
  right(inner) <= right(outer) + 0.01 &&
  bottom(inner) <= bottom(outer) + 0.01;
const areApart = (a: Rect, b: Rect): boolean =>
  right(a) <= b.x + 0.01 || right(b) <= a.x + 0.01 || bottom(a) <= b.y + 0.01 || bottom(b) <= a.y + 0.01;

const trucks = model.levels.map((level) =>
  Array.from({ length: 12 }, (_, k) => model.generate(`layout/${level.id}/${k}`, level))
);

describe.each(boards)('%s', (_name, width, height) => {
  const board: Rect = { x: 0, y: 0, width, height };

  it.each(model.levels.map((level, index) => [level.id, index] as const))('%s: everything has its place', (_id, i) => {
    for (const truck of trucks[i]!) {
      const { truck: at, tray }: PlayLayout = layoutPlay(width, height, truck);
      expect(isInside(at.frame, board)).toBe(true);
      expect(isInside(at.floor, at.frame)).toBe(true);
      expect(at.floor.width).toBe(truck.cols * at.cell);
      expect(at.floor.height).toBe(truck.rows * at.cell);
      expect(isInside(tray.area, board)).toBe(true);
      expect(areApart(tray.area, at.frame)).toBe(true);

      // To scale: every box as many cells long and wide as its name says, in cells a little smaller than the truck's.
      expect(tray.cell).toBeLessThanOrEqual(at.cell);
      expect(tray.slots).toHaveLength(truck.boxes.length);
      tray.slots.forEach((slot, box) => {
        const [long, short] = truck.boxes[box] as Box;
        expect([slot.width, slot.height]).toEqual([long * tray.cell, short * tray.cell]);
        expect(isInside(slot, tray.area)).toBe(true);
        for (let other = 0; other < box; other++) expect(areApart(slot, tray.slots[other]!)).toBe(true);
      });
    }
  });

  it('shows two trucks of one size in the comparison', () => {
    for (const truck of trucks.flat()) {
      const { mine, rival }: PairLayout = layoutPair(width, height, truck);
      expect([mine.cell, mine.frame.width, mine.frame.height]).toEqual([
        rival.cell,
        rival.frame.width,
        rival.frame.height,
      ]);
      expect(isInside(mine.frame, board) && isInside(rival.frame, board)).toBe(true);
      expect(areApart(mine.frame, rival.frame)).toBe(true);
    }
  });
});

describe('sizes a finger can hold', () => {
  it('on a phone: cells of 22 px and more on the floor, and of 15 px and more in the boxes that wait', () => {
    model.levels.forEach((level, i) => {
      for (const truck of trucks[i]!) {
        const { truck: at, tray } = layoutPlay(356, 424, truck);
        expect(at.cell, level.id).toBeGreaterThanOrEqual({ '8x5': 35, '10x6': 29, '12x8': 22 }[level.id]!);
        expect(tray.cell, level.id).toBeGreaterThanOrEqual({ '8x5': 20, '10x6': 19, '12x8': 15 }[level.id]!);
      }
    });
  });

  it('has room for the size of every box, wherever it lies', () => {
    // "4\u00d72" in the page's font: each character is at most 0.62 of the font size wide and 0.75 high. The border and
    // the seam between two boxes take 3 px.
    const fits = (rect: Rect): boolean => {
      const { scale, upward } = labelIn(rect);
      const font = { s: 11, m: 13, l: 15 }[scale];
      const [along, across] = upward ? [rect.height, rect.width] : [rect.width, rect.height];
      return 3 * 0.62 * font <= along - 3 && 0.75 * font <= across - 3;
    };
    for (const [name, width, height] of boards) {
      model.levels.forEach((level, i) => {
        // The home page shows the board of the day, which has one size.
        if (name.startsWith('home') && level.id !== model.dailyLevel) return;
        for (const truck of trucks[i]!) {
          const play = layoutPlay(width, height, truck);
          const { mine } = layoutPair(width, height, truck);
          truck.boxes.forEach((box, index) => {
            const places = waysOf(box).map((turned) => ({ x: 0, y: 0, turned }));
            const rects = [
              play.tray.slots[index]!,
              quarter(play.tray.slots[index]!),
              ...places.flatMap((place) => [rectOn(play.truck, box, place), rectOn(mine, box, place)]),
            ];
            for (const rect of rects) expect(fits(rect), `${name}, ${level.id}, ${box.join('x')}`).toBe(true);
          });
        }
      });
    }
  });

  it('keeps the truck where it is when the comparison begins, one truck above the other', () => {
    for (const truck of trucks.flat()) {
      expect(layoutPair(356, 424, truck).mine).toEqual(layoutPlay(356, 424, truck).truck);
    }
  });
});

describe('the small sums', () => {
  it('puts a box on the cells of its place', () => {
    const { truck } = layoutPlay(356, 424, trucks[1]![0]!);
    const { floor, cell } = truck;
    expect(rectOn(truck, [3, 2], { x: 1, y: 2, turned: 0 })).toEqual({
      x: floor.x + cell,
      y: floor.y + 2 * cell,
      width: 3 * cell,
      height: 2 * cell,
    });
    expect(rectOn(truck, [3, 2], { x: 0, y: 0, turned: 1 })).toMatchObject({ width: 2 * cell, height: 3 * cell });
  });

  it('turns a rectangle around its middle', () => {
    expect(quarter({ x: 10, y: 10, width: 40, height: 20 })).toEqual({ x: 20, y: 0, width: 20, height: 40 });
    expect(quarter(quarter({ x: 3, y: 5, width: 8, height: 2 }))).toEqual({ x: 3, y: 5, width: 8, height: 2 });
  });

  it('writes a size upwards on a box that is too narrow for a line', () => {
    const at = (width: number, height: number) => labelIn({ x: 0, y: 0, width, height });
    expect(at(24, 48)).toEqual({ scale: 'm', upward: true });
    expect(at(48, 24)).toEqual({ scale: 'm', upward: false });
    expect(at(22, 22)).toEqual({ scale: 's', upward: false });
    expect(at(88, 88)).toEqual({ scale: 'l', upward: false });
  });

  it('knows how far a finger is from a box', () => {
    const rect = { x: 10, y: 10, width: 20, height: 10 };
    expect(distanceTo(rect, { x: 15, y: 15 })).toBe(0);
    expect(distanceTo(rect, { x: 35, y: 15 })).toBe(5);
    expect(distanceTo(rect, { x: 7, y: 24 })).toBe(5);
  });

  it('lets the wide boxes wait first, and the long ones before the short ones', () => {
    const boxes: Box[] = [
      [2, 1],
      [3, 3],
      [5, 2],
      [2, 2],
      [6, 3],
    ];
    expect(trayOrder(boxes)).toEqual([4, 1, 2, 3, 0]);
  });
});
