// The picture of a result: what is written on it and which charts it holds. How it looks is for the eye.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { levelOf } from '@/lib/game';
import { lightPalette } from '@/ui/routeMapPaint';
import { obviousPlans } from './generate';
import { model } from './model';
import { paintBoard } from './paint';
import type { ShopFloorAnswer } from './plan';
import { planOf } from './plan';

beforeAll(() => {
  // Node has no canvas: a shape is enough of one here.
  vi.stubGlobal('Path2D', class {});
  return () => vi.unstubAllGlobals();
});

const instance = model.generate('paint', levelOf(model, null));
const plans = obviousPlans(instance).sort((a, b) => b.end - a.end);
const late: ShopFloorAnswer = { order: plans[0]!.order };
const early: ShopFloorAnswer = { order: plans.at(-1)!.order };
const endOf = (answer: ShopFloorAnswer): string => model.format(planOf(instance, answer).end, 'en');

/** Everything that is written on the picture, and every box that is drawn outside of it. */
function painted(answer: ShopFloorAnswer, rival: ShopFloorAnswer | null, width = 476, height = 350) {
  const words: string[] = [];
  const outside: number[][] = [];
  let [dx, dy] = [0, 0];
  const box = (x: number, y: number, w: number, h: number): void => {
    const corners = [x + dx, y + dy, x + dx + w, y + dy + h];
    if (corners[0]! < -1 || corners[1]! < -1 || corners[2]! > width + 1 || corners[3]! > height + 1) {
      outside.push(corners);
    }
  };
  const saved: number[][] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get: (all, name: string) =>
      ({
        save: () => saved.push([dx, dy]),
        restore: () => ([dx, dy] = saved.pop() as [number, number]),
        translate: (x: number, y: number) => ([dx, dy] = [dx + x, dy + y]),
        measureText: (what: string) => ({ width: what.length * 6 }),
        fillText: (what: string) => words.push(what),
        fillRect: box,
        roundRect: box,
      })[name] ??
      all[name] ??
      (() => undefined),
    set: (all, name: string, value) => {
      all[name] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  paintBoard(context, { x: 0, y: 0, width, height }, { lang: 'en', instance, answer, rival, palette: lightPalette });
  return { words, outside, machines: words.filter((word) => word === 'Cut').length };
}

describe('the picture of a result', () => {
  it('has both charts, both ends and what the outlines mean', () => {
    const { words, outside, machines } = painted(late, early);
    expect(endOf(late)).not.toBe(endOf(early));
    for (const word of ['Me', 'optimaru', endOf(late), endOf(early)]) expect(words).toContain(word);
    expect(words.some((word) => word.startsWith('Outlined'))).toBe(true);
    expect(machines).toBe(2);
    expect(outside).toEqual([]);
  });

  it('has one chart when both plans are the same, and says whose it is', () => {
    const { words, outside, machines } = painted(early, early);
    expect(words).toContain('Me and optimaru');
    expect(words.filter((word) => word === endOf(early))).toHaveLength(1);
    expect(machines).toBe(1);
    expect(outside).toEqual([]);
  });

  it('has optimaru\u2019s chart alone when the player gave up half way', () => {
    const { words, outside, machines } = painted({ order: late.order.slice(0, 5) }, early);
    expect(words).toContain('optimaru');
    expect(words).not.toContain('Me');
    expect(words).toContain(endOf(early));
    expect(machines).toBe(1);
    expect(outside).toEqual([]);
  });

  it('has the player\u2019s chart alone when there was no engine', () => {
    const { words, outside, machines } = painted(late, null);
    expect(words).toContain(endOf(late));
    expect(words).not.toContain('optimaru');
    expect(machines).toBe(1);
    expect(outside).toEqual([]);
  });
});
