// What the board shows of a week: that every box and every order is on it once, and whose the switches are.
import { describe, expect, it } from 'vitest';
import { levelOf } from '@/lib/game';
import { createRng } from '@/lib/rng';
import { lightPalette } from '@/ui/routeMapPaint';
import { ExactSolver } from './exact';
import { obviousWeek } from './generate';
import { model } from './model';
import { paintBoard } from './paint';
import { allBy, besides, departmentsOf, viewOf } from './view';
import type { WholeWorksAnswer, WholeWorksInstance } from './week';
import { emptyWeek, flip } from './week';

const boards = model.levels.flatMap((level) =>
  ['a', 'b', 'c'].map((seed) => model.generate(`view/${seed}`, levelOf(model, level.id)))
);
const sum = (values: readonly number[]): number => values.reduce((all, value) => all + value, 0);

/** The weeks on the way from nothing to the obvious one, and some that nobody would plan. */
function weeksOf(instance: WholeWorksInstance): WholeWorksAnswer[] {
  const obvious = obviousWeek(instance);
  const rng = createRng('view');
  const wild = Array.from({ length: 20 }, () => ({
    runs: obvious.runs.map(() => rng.int(0, 1)),
    trips: obvious.trips.map(() => rng.int(0, 1)),
  }));
  return [emptyWeek(instance), { ...emptyWeek(instance), runs: obvious.runs }, obvious, ...wild];
}

describe('the view of a week', () => {
  it('shows what the store costs as boxes: one for every box and night', () => {
    for (const instance of boards) {
      for (const week of weeksOf(instance)) {
        const { books, nights } = viewOf(instance, week, allBy('mine'));
        expect(sum(nights.map((boxes) => boxes.length)) * instance.stockCost).toBe(books.stock);
        expect(sum(departmentsOf(books))).toBe(books.total);
      }
    }
  });

  it('has every order on the road once, late ones with their days', () => {
    for (const instance of boards) {
      for (const week of weeksOf(instance)) {
        const { books, road } = viewOf(instance, week, allBy('mine'));
        const chips = road.flat().flatMap((cell) => cell.chips.filter((chip) => chip.look !== 'due'));
        expect(chips.map((chip) => chip.order).sort((a, b) => a - b)).toEqual(instance.orders.map((_, i) => i));
        expect(chips.filter((chip) => chip.look !== 'sent')).toHaveLength(books.missing);
        expect(sum(chips.map((chip) => chip.boxes * chip.daysLate)) * instance.lateCost).toBe(books.late);
      }
    }
  });

  it('shows boxes as made before a truck is there', () => {
    const instance = boards[0]!;
    const { line, road } = viewOf(
      instance,
      { ...emptyWeek(instance), runs: obviousWeek(instance).runs },
      allBy('mine')
    );
    expect(sum(line.flat().map((cell) => cell.boxes))).toBe(sum(instance.orders.map((order) => order.boxes)));
    expect(road.flat().every((cell) => cell.chips.every((chip) => chip.look === 'made'))).toBe(true);
  });

  it('knows a full day, and whose a switch is beside another week', () => {
    const instance = boards[0]!;
    const other = flip(instance, flip(instance, emptyWeek(instance), 'runs', 0, 0), 'runs', 1, 0);
    const shown = flip(instance, flip(instance, emptyWeek(instance), 'runs', 0, 0), 'runs', 2, 0);
    const { line } = viewOf(instance, shown, besides('theirs', other));
    expect(line.map((row) => row[0]!.by)).toEqual(['both', 'gone', 'theirs']);
    expect(line.map((row) => row[0]!.full)).toEqual([true, true, true]);
    expect(line[0]![1]).toMatchObject({ on: false, by: 'none', full: false });
  });
});

describe('the picture of a result', () => {
  /** Everything that is written on the picture, and every shape that is drawn outside of it. */
  function painted(instance: WholeWorksInstance, answer: WholeWorksAnswer, rival: WholeWorksAnswer | null) {
    const [width, height] = [476, 476];
    const written: string[] = [];
    const outside: number[][] = [];
    const shape = (x: number, y: number, w: number, h: number): void => {
      if (x < -1 || y < -1 || x + w > width + 1 || y + h > height + 1 || w < 0 || h < 0) outside.push([x, y, w, h]);
    };
    const context = new Proxy({} as Record<string, unknown>, {
      get: (all, name: string) =>
        ({
          measureText: (what: string) => ({ width: what.length * 6 }),
          fillText: (what: string) => written.push(what),
          fillRect: shape,
          roundRect: shape,
        })[name] ??
        all[name] ??
        (() => undefined),
      set: (all, name: string, value) => {
        all[name] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const box = { x: 0, y: 0, width, height };
    paintBoard(context, box, { lang: 'en', instance, answer, rival, palette: lightPalette });
    return { written, outside };
  }

  it('has every order and the four costs, inside its box', () => {
    for (const instance of boards) {
      const best = new ExactSolver(instance).best(Infinity)!.answer;
      for (const week of weeksOf(instance)) {
        for (const rival of [null, best]) {
          const { written, outside } = painted(instance, week, rival);
          expect(outside).toEqual([]);
          expect(written.filter((what) => /^[A-E][1-3]$/.test(what))).toHaveLength(instance.orders.length);
          for (const cost of departmentsOf(viewOf(instance, rival ?? week, allBy('mine')).books)) {
            expect(written).toContain(String(cost));
          }
        }
      }
    }
  });
});
