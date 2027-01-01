import { describe, expect, it } from 'vitest';
import type { Curve } from '@/lib/geometry';
import { pathOf, pointOn } from '@/lib/geometry';
import { createRng } from '@/lib/rng';
import { SIGN_SHAPE, bulgesOf, curveOf, endsOf, layoutBoard, placeSigns, placeX, rowY, thickness } from './geometry';
import type { Side } from './model';
import { LEFT, RIGHT, inOrder, model } from './model';
import { placeOf, sidesOf } from './scene';

/** The boxes a board has to fit into: a phone, a small phone, a tablet, a desktop, the home page's smallest and largest. */
const boxes = [
  [356, 414],
  [326, 379],
  [523, 608],
  [608, 608],
  [304, 246],
  [467, 490],
] as const;

/** A board at rest, with everybody on a team. */
function drawn(level: (typeof model.levels)[number], seed: string, box: readonly [number, number], side?: Side[]) {
  const instance = model.generate(seed, level);
  const teams = side ?? inOrder(instance);
  const layout = layoutBoard(box[0], box[1], level.people);
  const places = teams.map(placeOf);
  const bulges = bulgesOf(instance, sidesOf(instance, teams));
  const ends = endsOf(instance);
  const curves = instance.rivalries.map((rivalry, i): Curve => {
    const [a, b] = rivalry;
    return curveOf(layout, rivalry, places[a]!, places[b]!, ends[i]!, bulges[i]!);
  });
  const arcs = instance.rivalries.flatMap(([a, b], i) => (teams[a] === teams[b] ? [i] : []));
  return { instance, teams, layout, places, bulges, curves, arcs };
}

describe('the board', () => {
  it('fits its box, with a row for everybody', () => {
    for (const box of boxes) {
      for (const { people } of model.levels) {
        const layout = layoutBoard(box[0], box[1], people);
        expect(rowY(layout, 0) - layout.chipHeight / 2).toBeGreaterThanOrEqual(layout.head);
        expect(rowY(layout, people - 1) + layout.chipHeight / 2).toBeLessThanOrEqual(box[1]);
        expect(layout.chipHeight).toBeLessThan(layout.row);
        // The two columns and the middle do not touch.
        expect(placeX(layout, 0) - placeX(layout, -1)).toBeGreaterThan(layout.chipWidth);
        expect(placeX(layout, 1) + placeX(layout, -1)).toBeCloseTo(box[0], 6);
        expect(thickness(layout, 1)).toBeLessThan(thickness(layout, 2));
        expect(thickness(layout, 2)).toBeLessThan(thickness(layout, 3));
      }
    }
  });

  it('draws a rivalry across the middle when the two are apart, and out on their own side when they are together', () => {
    for (const box of boxes) {
      for (const level of model.levels) {
        const { instance, teams, layout, curves } = drawn(level, 'curves', box);
        instance.rivalries.forEach(([a, b], i) => {
          const curve = curves[i]!;
          const half = layout.chipWidth / 2;
          const from = placeX(layout, placeOf(teams[a]!));
          const to = placeX(layout, placeOf(teams[b]!));
          for (let t = 0; t <= 1; t += 0.05) {
            const { x, y } = pointOn(curve, t);
            expect(x).toBeGreaterThan(1);
            expect(x).toBeLessThan(box[0] - 1);
            expect(y).toBeGreaterThan(layout.head);
            expect(y).toBeLessThan(box[1]);
            if (teams[a] === teams[b])
              expect(Math.abs(x - box[0] / 2)).toBeGreaterThanOrEqual(Math.abs(from - box[0] / 2) + half - 0.001);
            else {
              expect(x).toBeGreaterThanOrEqual(Math.min(from, to) + half - 0.001);
              expect(x).toBeLessThanOrEqual(Math.max(from, to) - half + 0.001);
            }
          }
          expect(pathOf(curve)).toMatch(/^M-?[\d.]+ -?[\d.]+C(-?[\d.]+ ){5}-?[\d.]+$/);
        });
      }
    }
  });

  it('goes from one shape to the other without a jump', () => {
    const { instance, layout, bulges } = drawn(model.levels[1]!, 'switch', boxes[0]);
    const rivalry = instance.rivalries[0]!;
    let last = curveOf(layout, rivalry, -1, -1, [0, 0], bulges[0]!);
    for (let place = -1; place <= 1.0001; place += 0.02) {
      const now = curveOf(layout, rivalry, place, -1, [0, 0], bulges[0]!);
      now.forEach((point, i) => {
        expect(Math.abs(point.x - last[i]!.x)).toBeLessThan(12);
        expect(point.y).toBe(last[i]!.y);
      });
      last = now;
    }
  });
});

describe('the arcs', () => {
  it('run in lanes of their own where they run beside each other', () => {
    for (const level of model.levels) {
      for (let k = 0; k < 30; k++) {
        const { instance, teams, bulges, arcs } = drawn(level, `lanes/${k}`, boxes[0]);
        for (const i of arcs) {
          expect(bulges[i]).toBeGreaterThan(0.3);
          expect(bulges[i]).toBeLessThanOrEqual(1);
          for (const j of arcs) {
            const [a, b] = instance.rivalries[i]!;
            const [c, d] = instance.rivalries[j]!;
            if (i === j || teams[a] !== teams[c] || Math.max(a, c) >= Math.min(b, d)) continue;
            expect(Math.abs(bulges[i]! - bulges[j]!)).toBeGreaterThan(0.05);
            // The shorter one is inside.
            if (b - a < d - c) expect(bulges[i]).toBeLessThan(bulges[j]!);
          }
        }
      }
    }
  });

  it('have signs that can be read: apart from each other and from the names', () => {
    const rng = createRng('signs');
    for (const box of boxes) {
      for (const level of model.levels) {
        let signs = 0;
        let crowded = 0;
        for (let k = 0; k < 30; k++) {
          const { layout, places, curves, arcs } = drawn(level, `signs/${k}`, box);
          const at = placeSigns(
            layout,
            arcs.map((i) => curves[i]!),
            places
          );
          const wide = layout.sign * SIGN_SHAPE;
          at.forEach((sign, i) => {
            expect(sign.x - wide).toBeGreaterThan(0);
            expect(sign.x + wide).toBeLessThan(box[0]);
            signs += 1;
            const hidden =
              at.some(
                (other, j) =>
                  j !== i && Math.abs(other.x - sign.x) < 1.4 * wide && Math.abs(other.y - sign.y) < 1.4 * layout.sign
              ) ||
              places.some(
                (place, person) =>
                  Math.abs(sign.x - placeX(layout, place)) < layout.chipWidth / 2 + 0.5 * wide &&
                  Math.abs(sign.y - rowY(layout, person)) < layout.chipHeight / 2
              );
            if (hidden) crowded += 1;
          });
        }
        expect(crowded / signs, `${level.id} people in ${box.join(' x ')}`).toBeLessThan(0.03);
        // Whatever the split, nothing throws and every arc has its sign.
        const side = Array.from({ length: level.people }, (): Side => (rng.int(0, 1) === 0 ? LEFT : RIGHT));
        const { layout, places, curves, arcs } = drawn(level, 'random', box, side);
        expect(
          placeSigns(
            layout,
            arcs.map((i) => curves[i]!),
            places
          )
        ).toHaveLength(arcs.length);
      }
    }
  });
});
