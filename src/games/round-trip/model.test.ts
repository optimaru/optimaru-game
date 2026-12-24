import { describe, expect, it } from 'vitest';
import { dailyBoard } from '@/lib/board';
import { levelOf } from '@/lib/game';
import { createRng, hash32 } from '@/lib/rng';
import type { RoundTripInstance } from './model';
import {
  FIELD,
  crossings,
  leg,
  loopLength,
  model,
  moveIntoLeg,
  moveNextTo,
  nearestFirst,
  nearestLeg,
  nodeAt,
  sameLoop,
  tidy,
  uncross,
  wastePercent,
} from './model';

/** A board from points written by hand; the first is home. */
function boardOf(points: Array<[number, number]>): RoundTripInstance {
  const matrix = points.flatMap(([x, y]) => points.map(([u, v]) => Math.floor(Math.hypot(x - u, y - v))));
  return { stops: points.length - 1, points: points.map(([x, y]) => ({ x, y })), matrix };
}

/** Home and three stops on the corners of a rectangle of 400 by 300: every diagonal is 500. */
const corners = boardOf([
  [0, 0],
  [0, 300],
  [400, 300],
  [400, 0],
]);

const pointsOf = (instance: RoundTripInstance) => instance.points.map((p) => [p.x, p.y]);
const evaluate = (instance: RoundTripInstance, ...order: number[]) => model.evaluate(instance, { order });

describe('the generator', () => {
  // Written out, not snapshots: a snapshot update must never be able to change a puzzle that people have played.
  it('is pinned: daily board #1', () => {
    const board = dailyBoard(model, '2026-12-24');
    const instance = model.generate(board.seed, levelOf(model, board.level));
    expect(pointsOf(instance)).toEqual([
      [432, 497],
      [591, 423],
      [761, 448],
      [675, 253],
      [193, 747],
      [875, 407],
      [564, 671],
      [169, 396],
      [360, 770],
      [437, 240],
      [720, 734],
      [594, 893],
      [445, 118],
      [409, 926],
      [262, 238],
      [266, 495],
      [910, 922],
      [822, 93],
      [253, 76],
    ]);
    expect(hash32(JSON.stringify(instance))).toBe(3383517049);
    expect(loopLength(instance, nearestFirst(instance))).toBe(4901);
  });

  it('is pinned: one board of every size', () => {
    const small = model.generate('pin/10', levelOf(model, '10'));
    expect(pointsOf(small)).toEqual([
      [358, 423],
      [225, 300],
      [503, 763],
      [427, 922],
      [244, 871],
      [886, 202],
      [600, 262],
      [545, 513],
      [735, 663],
      [893, 818],
      [928, 464],
    ]);
    const hashes = model.levels.map((level) => hash32(JSON.stringify(model.generate(`pin/${level.id}`, level))));
    expect(model.levels.map((level) => level.id)).toEqual(['10', '18', '25', '40']);
    expect(hashes).toEqual([2299758696, 876757655, 2820493243, 3837363694]);
  });

  for (const level of model.levels) {
    it(`makes boards worth playing: ${level.id} stops`, () => {
      const seen = { sizes: new Set<string>(), whole: true, low: FIELD, high: 0, nearest: Infinity, waste: Infinity };
      const home = { low: FIELD, high: 0 };
      for (let k = 0; k < 250; k++) {
        const instance = model.generate(`many/${level.id}/${k}`, level);
        const { stops, points, matrix } = instance;
        seen.sizes.add([stops, points.length, matrix.length].join());
        home.low = Math.min(home.low, points[0]!.x, points[0]!.y);
        home.high = Math.max(home.high, points[0]!.x, points[0]!.y);
        points.forEach((p, i) => {
          seen.whole &&= Number.isInteger(p.x) && Number.isInteger(p.y);
          seen.low = Math.min(seen.low, p.x, p.y);
          seen.high = Math.max(seen.high, p.x, p.y);
          for (const q of points.slice(i + 1)) seen.nearest = Math.min(seen.nearest, Math.hypot(p.x - q.x, p.y - q.y));
        });
        seen.waste = Math.min(seen.waste, wastePercent(instance));
      }
      expect([...seen.sizes]).toEqual([[level.stops, level.stops + 1, (level.stops + 1) ** 2].join()]);
      expect(seen.whole).toBe(true);
      // No mark is cut by the frame, and home has stops on every side of it.
      expect(seen.low).toBeGreaterThanOrEqual(70);
      expect(seen.high).toBeLessThanOrEqual(FIELD - 70);
      expect(home.low).toBeGreaterThanOrEqual(300);
      expect(home.high).toBeLessThanOrEqual(700);
      // Far enough apart for a finger, and always going to the nearest stop is a visibly bad plan.
      expect(seen.nearest).toBeGreaterThanOrEqual(level.spacing);
      expect(seen.waste).toBeGreaterThanOrEqual(10);
    });
  }

  it('measures straight lines in whole tenths of a kilometre, the same both ways', () => {
    const instance = model.generate('distances', levelOf(model, '18'));
    const measured = instance.points.flatMap((p) =>
      instance.points.map((q) => Math.floor(Math.sqrt((p.x - q.x) ** 2 + (p.y - q.y) ** 2)))
    );
    expect(instance.matrix).toEqual(measured);
    expect(leg(instance, 3, 7)).toBe(leg(instance, 7, 3));
  });
});

describe('evaluate', () => {
  it('adds up the loop, the way home included', () => {
    expect(evaluate(corners, 1, 2, 3)).toMatchObject({ complete: true, valid: true, value: 1400, broken: [] });
    expect(evaluate(corners, 3, 2, 1).value).toBe(1400);
    // Across and back along both diagonals.
    expect(evaluate(corners, 1, 3, 2).value).toBe(300 + 500 + 300 + 500);
  });

  it('runs along while the loop is drawn', () => {
    expect(evaluate(corners)).toEqual({
      complete: false,
      valid: true,
      value: 0,
      broken: [],
      progress: { done: 0, total: 3 },
    });
    expect(evaluate(corners, 1)).toMatchObject({ complete: false, value: 600, progress: { done: 1, total: 3 } });
    expect(evaluate(corners, 1, 2)).toMatchObject({ complete: false, value: 300 + 400 + 500 });
  });

  it('refuses a loop that is none', () => {
    for (const order of [
      [1, 1, 2],
      [1, 2, 4],
      [0, 1, 2],
      [1, 2.5, 3],
    ]) {
      const evaluation = evaluate(corners, ...order);
      expect(evaluation).toMatchObject({ complete: false, valid: false, value: null });
      expect(evaluation.broken.map((broken) => broken.rule)).toEqual(['once']);
    }
  });
});

describe('the number as the site shows it', () => {
  it('is kilometres with one decimal', () => {
    expect(model.format(4127, 'en')).toBe('412.7 km');
    expect(model.format(0, 'ko')).toBe('0.0 km');
    expect(model.format(12_345, 'en')).toBe('1,234.5 km');
  });
});

describe('crossings', () => {
  it('are found where two legs cross', () => {
    const [crossing, ...more] = crossings(corners, [1, 3, 2]);
    expect(more).toEqual([]);
    // Leg 1 goes from stop 1 to stop 3, leg 3 from stop 2 home.
    expect(crossing).toEqual({ a: 1, b: 3, x: 200, y: 150 });
    expect(crossings(corners, [1, 2, 3])).toEqual([]);
    expect(crossings(corners, [])).toEqual([]);
    expect(crossings(corners, [2])).toEqual([]);
  });

  it('are gone after one tap', () => {
    const order = uncross([1, 3, 2], 1, 3);
    expect(order).toEqual([1, 2, 3]);
    expect(loopLength(corners, order)).toBe(1400);
  });

  it('never survive: uncrossing always shortens the loop until none is left', () => {
    const level = levelOf(model, '18');
    const rng = createRng('uncross');
    for (let k = 0; k < 20; k++) {
      const instance = model.generate(`uncross/${k}`, level);
      let order = rng.shuffle(Array.from({ length: 18 }, (_, i) => i + 1));
      let taps = 0;
      for (let [next] = crossings(instance, order); next; [next] = crossings(instance, order)) {
        const before = loopLength(instance, order);
        order = uncross(order, next.a, next.b);
        // Distances are rounded down, so a hair's breadth may round away; the loop never gets longer.
        expect(loopLength(instance, order)).toBeLessThanOrEqual(before);
        expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
        taps += 1;
        expect(taps).toBeLessThan(500);
      }
    }
  });
});

describe('moving a stop', () => {
  it('puts it into the leg it is dropped on', () => {
    expect(moveIntoLeg([1, 2, 3, 4], 1, 3)).toEqual([2, 3, 4, 1]);
    expect(moveIntoLeg([1, 2, 3, 4], 4, 0)).toEqual([4, 1, 2, 3]);
    expect(moveIntoLeg([1, 2, 3, 4], 2, 1)).toEqual([1, 2, 3, 4]);
    // Beyond the ends is the end.
    expect(moveIntoLeg([1, 2, 3, 4], 2, 99)).toEqual([1, 3, 4, 2]);
    expect(moveIntoLeg([1, 2, 3, 4], 2, -5)).toEqual([2, 1, 3, 4]);
  });

  it('beside another one picks the better side', () => {
    const line = boardOf([
      [0, 0],
      [100, 0],
      [200, 0],
      [300, 0],
      [210, 10],
    ]);
    const order = moveNextTo(line, [4, 1, 2, 3], 4, 2);
    expect(loopLength(line, order)).toBe(Math.min(loopLength(line, [1, 4, 2, 3]), loopLength(line, [1, 2, 4, 3])));
    // Beside home is first or last.
    const home = moveNextTo(line, [2, 1, 3, 4], 1, 0);
    expect([home[0], home.at(-1)]).toContain(1);
  });

  it('finds the leg nearest to where the finger is', () => {
    // The loop 1, 2, 3 runs along the frame of the rectangle.
    expect(nearestLeg(corners, [1, 2, 3], { x: 10, y: 150 })).toBe(0);
    expect(nearestLeg(corners, [1, 2, 3], { x: 200, y: 290 })).toBe(1);
    expect(nearestLeg(corners, [1, 2, 3], { x: 390, y: 150 })).toBe(2);
    expect(nearestLeg(corners, [1, 2, 3], { x: 200, y: 10 })).toBe(3);
  });
});

describe('loops', () => {
  it('number their stops from home and back', () => {
    expect([0, 1, 2, 3, 4].map((position) => nodeAt([7, 8, 9], position))).toEqual([0, 7, 8, 9, 0]);
  });

  it('are the same loop the other way round', () => {
    expect(sameLoop([1, 2, 3], [3, 2, 1])).toBe(true);
    expect(sameLoop([1, 2, 3], [1, 2, 3])).toBe(true);
    expect(sameLoop([1, 2, 3], [2, 1, 3])).toBe(false);
    expect(sameLoop([1, 2], [1, 2, 3])).toBe(false);
  });

  it('are tidied until neither move helps', () => {
    const level = levelOf(model, '10');
    for (let k = 0; k < 15; k++) {
      const instance = model.generate(`tidy/${k}`, level);
      const order = tidy(instance, nearestFirst(instance));
      const length = loopLength(instance, order);
      expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
      // Checked with the plain moves and the whole length: tidy itself only looks at the legs that change.
      for (let a = 0; a <= 10; a++) {
        for (let b = a + 2; b <= 10; b++) {
          if (a === 0 && b === 10) continue;
          expect(loopLength(instance, uncross(order, a, b))).toBeGreaterThanOrEqual(length);
        }
      }
      for (let stop = 1; stop <= 10; stop++) {
        for (let e = 0; e < 10; e++) {
          expect(loopLength(instance, moveIntoLeg(order, stop, e))).toBeGreaterThanOrEqual(length);
        }
      }
    }
  });
});

describe('the engine\u2019s problem', () => {
  it('is one vehicle, no capacity to speak of and no deadline that could matter', () => {
    const problem = model.toProblem(corners);
    expect(problem).toMatchObject({ nodeCount: 4, vehicles: 1, matrix: corners.matrix, demand: [0, 0, 0, 0] });
    for (let stop = 1; stop < 4; stop++) expect(problem.due[stop]).toBeGreaterThan(4 * 500);
  });

  it('reads its score back as the loop\u2019s length, and only when every stop is visited', () => {
    expect(model.valueOf({ hard: 0, medium: 0, soft: -1400 })).toBe(1400);
    expect(model.valueOf({ hard: 0, medium: -1, soft: -900 })).toBeNull();
    expect(model.valueOf({ hard: -5, medium: 0, soft: -900 })).toBeNull();
    expect(Object.is(model.valueOf({ hard: 0, medium: 0, soft: 0 }), 0)).toBe(true);
  });
});
