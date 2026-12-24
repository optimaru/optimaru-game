import { describe, expect, it } from 'vitest';
import { model } from '@/games/dispatch/model';
import { roundOf } from '@/games/dispatch/plan';
import { check, formatSolution, parseSolution } from '@/lab';
import { createRng } from '@/lib/rng';
import { boardName, boardRules, readBoard, rulesOf } from './board';
import type { Ready } from './prepare';
import { outcomeText } from './say';

const read = async (level: string, seed: string): Promise<Ready> => (await readBoard(level, seed)) as Ready;

describe('a board of Dispatch in the Lab', () => {
  it.each(model.levels.map((level) => level.id))('%s: every plan is worth the same here as in the game', async (id) => {
    const level = model.levels.find((one) => one.id === id) as (typeof model.levels)[number];
    for (const seed of ['dispatch:2026-12-24', 'k3x9qf']) {
      const board = model.generate(seed, level);
      const ready = await read(id, seed);
      const { instance, problem } = ready;
      expect(instance.n).toBe(board.orders);
      expect(problem?.vehicles).toBe(board.couriers);
      const rng = createRng(`plans of ${seed}`);
      for (let trial = 0; trial < 20; trial++) {
        // Any plan at all: most of them are late somewhere, and the two must agree on that as well.
        const orders = rng.shuffle(Array.from({ length: board.orders }, (_, i) => i + 1));
        const routes: number[][] = Array.from({ length: board.couriers }, () => []);
        for (const order of orders) (routes[rng.int(0, board.couriers - 1)] as number[]).push(order);
        const game = model.evaluate(board, { routes });
        const report = check(instance, rulesOf(ready), routes, { matrix: problem?.matrix });
        expect(report.distance / boardRules.unit).toBe(game.value);
        expect(report.feasible).toBe(game.valid);
        const late = report.violations.flatMap((violation) =>
          violation.code === 'late-start' ? [[violation.customer, violation.late / boardRules.unit]] : []
        );
        const lateThere = routes.flatMap((route) =>
          roundOf(board, route).visits.flatMap((visit) => (visit.late > 0 ? [[visit.order, visit.late]] : []))
        );
        expect(late).toEqual(lateThere);
      }
    }
  });

  it('is drawn the way the game draws it', async () => {
    const [level] = model.levels;
    const board = model.generate('look', level as (typeof model.levels)[number]);
    const { instance } = await read((level as { id: string }).id, 'look');
    // The Lab's map turns a file's y axis upwards; the game's points down.
    expect(instance.x).toEqual(board.points.map((point) => point.x));
    expect(instance.y).toEqual(board.points.map((point) => -point.y));
  });

  it('is written in whole minutes, in the page and in a file', async () => {
    const ready = await read('12', 'k3x9qf');
    const rules = rulesOf(ready);
    expect(outcomeText(rules, { routes: 3, distance: 1860 }, 'en')).toBe('3 routes, 186');
    const text = formatSolution([[1, 2]], rules, 1860);
    expect(text).toContain('Cost 186\n');
    expect(rules.parseDistance(parseSolution(text).cost ?? '')).toBe(1860);
    // Every other instance keeps the rules of its set.
    expect(rulesOf({ rules: 'tenths', reason: 'published' }).formatDistance(1860)).toBe('186.0');
  });

  it('a level that is none is no board', async () => {
    expect(await readBoard('13', 'x')).toBeNull();
    expect(await readBoard('12', '')).toBeNull();
  });

  it('its name can be a file name', () => {
    expect(boardName('12', 'dispatch:2026-12-24')).toBe('dispatch-12-2026-12-24');
    expect(boardName('8', 'a/../b c')).toBe('dispatch-8-a-b-c');
    expect(boardName('8', 'x'.repeat(200)).length).toBeLessThanOrEqual(60);
  });
});
