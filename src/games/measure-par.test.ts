// The measurement behind a game's par: how many steps, and from how many seeds (docs/adding-a-game.md, "Choosing
// the par step limit"). `npm test` only sees that it works; asked for, it measures a registered game:
//
//   MEASURE_PAR=round-trip LEVEL=25 npx vitest run src/games/measure-par.test.ts
//
// and writes a table per level to .cache/par-<game>-<level>.txt, new after every ten boards. Options, as
// environment variables: LEVEL (one level only; levels can be measured side by side), BOARDS=100,
// STEPS=5000,20000,50000 (the step limits to compare), SEEDS=1,3,5 (for each, par as the best of so many seeds).
//
// Every row is compared with the best answer that any of the runs found, which is no proof that there is
// nothing better: a game whose boards can be solved exactly compares with that in its own test.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { levelOf } from '@/lib/game';
import { measurePar, parTable } from '@/lib/testing/measurePar';
import type { ParMeasure } from '@/lib/testing/measurePar';
import type { GameId } from './catalog';
import { loadGame } from './registry';

const { MEASURE_PAR, LEVEL, BOARDS = '100', STEPS = '5000,20000,50000', SEEDS = '1,3,5' } = process.env;

const numbers = (list: string): number[] => list.split(',').map(Number);

describe('measuring par', () => {
  it('compares step limits and numbers of seeds', async () => {
    const { model } = await loadGame('round-trip');
    const rows = await measurePar(model, levelOf(model, '10'), { boards: 3, steps: [1, 2000], seeds: [1, 2] });
    expect(rows.map(({ seeds, steps }) => [seeds, steps])).toEqual([
      [1, 1],
      [1, 2000],
      [2, 1],
      [2, 2000],
    ]);
    // Ten stops are easy: 2,000 steps find the best of all these runs, which a single step does not.
    expect(rows.map((row) => row.equal === 3)).toEqual([false, true, false, true]);
    for (const row of rows) {
      expect(row.worst === 0).toBe(row.equal === 3);
      expect(row.mean).toBeLessThanOrEqual(row.worst);
      expect(row.last).toBeLessThanOrEqual(row.steps);
    }
    expect(parTable(rows, 3).split('\n')).toHaveLength(5);
  });

  if (MEASURE_PAR) {
    it(`measures ${MEASURE_PAR}`, { timeout: 7_200_000 }, async () => {
      const { model } = await loadGame(MEASURE_PAR as GameId);
      const options = { boards: Number(BOARDS), steps: numbers(STEPS), seeds: numbers(SEEDS) };
      const folder = fileURLToPath(new URL('../../.cache/', import.meta.url));
      mkdirSync(folder, { recursive: true });
      for (const level of model.levels) {
        if (LEVEL && level.id !== LEVEL) continue;
        const now = `now ${level.parSeeds ?? 1} x ${level.parSteps}`;
        const write = (rows: ParMeasure[], boards: number): void =>
          writeFileSync(
            `${folder}par-${model.id}-${level.id}.txt`,
            `${model.id}, level ${level.id}, ${boards} of ${options.boards} boards (${now})\n${parTable(rows, boards)}\n`
          );
        write(await measurePar(model, level, options, write), options.boards);
      }
    });
  }
});
