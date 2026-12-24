// The picture of a result: what is written on it, and that all of it is inside. How it looks is for the eye.
import { describe, expect, it } from 'vitest';
import type { Lang } from '@/i18n';
import { createRng } from '@/lib/rng';
import { lightPalette } from '@/ui/routeMapPaint';
import { search, sensibleTry } from './generate';
import { courierName, model } from './model';
import { paintBoard } from './picture';
import type { DispatchAnswer, DispatchInstance } from './plan';
import { roundOf } from './plan';
import { dealLike } from './view';

/** A board of a size with a first plan as people make them, and a better one. */
function board(id: string): { instance: DispatchInstance; mine: DispatchAnswer; rival: DispatchAnswer } {
  const instance = model.generate(
    'picture',
    model.levels.find((level) => level.id === id)!
  );
  const rng = createRng('picture');
  let made = sensibleTry(instance, rng);
  while (made.left.length > 0) made = sensibleTry(instance, rng);
  const nobody = Array.from({ length: instance.couriers }, (): number[] => []);
  const { routes } = search(instance, nobody, rng, 300);
  return { instance, mine: { routes: made.routes }, rival: dealLike({ routes: made.routes }, { routes }) };
}

/** What is written on the picture, and whatever of its words and bars is not inside it. */
function painted(
  instance: DispatchInstance,
  answer: DispatchAnswer,
  rival: DispatchAnswer | null,
  // The box that the shell gives a board of this game's shape.
  { lang = 'en' as Lang, width = 385, height = 410 } = {}
) {
  const words: string[] = [];
  const outside: string[] = [];
  let [dx, dy, clipped] = [0, 0, false];
  const saved: (typeof dx | typeof clipped)[][] = [];
  const see = (what: string, left: number, top: number, right: number, bottom: number): void => {
    // The map clips itself: its paper and its grid may run over its edge.
    if (clipped) return;
    if (left + dx < -0.5 || top + dy < -0.5 || right + dx > width + 0.5 || bottom + dy > height + 0.5)
      outside.push(what);
  };
  const context = new Proxy({ textAlign: 'start', font: '' } as Record<string, unknown>, {
    get: (all, name: string) =>
      ({
        save: () => saved.push([dx, dy, clipped]),
        restore: () => ([dx, dy, clipped] = saved.pop() as [number, number, boolean]),
        translate: (x: number, y: number) => ([dx, dy] = [dx + x, dy + y]),
        measureText: (what: string) => ({ width: what.length * 6 }),
        fillRect: (x: number, y: number, w: number, h: number) => see('a bar', x, y, x + w, y + h),
        fillText: (what: string, x: number, y: number) => {
          words.push(what);
          const size = Number(/([\d.]+)px/.exec(String(all.font))?.[1]);
          const wide = what.length * size * 0.55;
          const left = all.textAlign === 'right' ? x - wide : all.textAlign === 'center' ? x - wide / 2 : x;
          see(what, left, y - size / 2, left + wide, y + size / 2);
        },
      })[name] ??
      all[name] ??
      (() => undefined),
    set: (all, name: string, value) => {
      all[name] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  paintBoard(context, { x: 0, y: 0, width, height }, { lang, instance, answer, rival, palette: lightPalette });
  return { words, outside };
}

/** "64 min" once for every courier who drives. */
const minutesOf = (instance: DispatchInstance, { routes }: DispatchAnswer, unit = ' min'): string[] =>
  routes.map((route) => `${roundOf(instance, route).drive}${unit}`);

describe('the picture of a result', () => {
  for (const id of ['8', '12', '30']) {
    it(`has every courier with the minutes of both plans, all inside: ${id} orders`, () => {
      const { instance, mine, rival } = board(id);
      expect(String(rival.routes)).not.toBe(String(mine.routes));
      for (const box of [{}, { width: 476, height: 300 }]) {
        const { words, outside } = painted(instance, mine, rival, box);
        mine.routes.forEach((_, courier) => expect(words).toContain(courierName(courier)));
        for (const minutes of [...minutesOf(instance, mine), ...minutesOf(instance, rival)]) {
          expect(words).toContain(minutes);
        }
        expect(outside).toEqual([]);
      }
    });
  }

  it('says a day once when both plans have it', () => {
    const { instance, mine } = board('12');
    const { words } = painted(instance, mine, { routes: [...mine.routes].reverse() });
    expect(words.filter((word) => word.endsWith(' min'))).toEqual(minutesOf(instance, mine));
  });

  it('is there without the engine, for a plan that was given up, and in Korean', () => {
    const { instance, mine, rival } = board('12');
    const alone = painted(instance, mine, null, { lang: 'ko' });
    expect(alone.words.filter((word) => word.endsWith('\ubd84'))).toEqual(minutesOf(instance, mine, '\ubd84'));
    expect(alone.outside).toEqual([]);
    const begun: DispatchAnswer = { routes: mine.routes.map((route, courier) => (courier === 0 ? route : [])) };
    const given = painted(instance, begun, rival);
    for (const minutes of minutesOf(instance, dealLike(begun, rival))) expect(given.words).toContain(minutes);
    expect(given.outside).toEqual([]);
  });
});
