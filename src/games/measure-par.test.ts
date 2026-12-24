// Not a test of the site but the measurement behind a game's par step limits (docs/adding-a-game.md, "Choosing
// the par step limit"). It runs only when it is asked to, on the real engine under Node, for any game that is
// registered:
//
//   MEASURE_PAR=round-trip npx vitest run src/games/measure-par.test.ts
//
// and writes a table to .cache/par-<game>.txt as it goes. Options, as environment variables: LEVEL=25 (one
// level only), BOARDS=20, STEPS=1000,5000,20000 (the limits to compare), SEEDS=4 (extra solves with the largest
// limit from other seeds, which make the reference better). Milliseconds are those of this machine under Node.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';
import { createNodeEngine } from '@/lib/engine/node';
import type { AnyGameModel } from '@/lib/game';
import { gapTo, strictlyBetter } from '@/lib/scoring';
import type { GameId } from './catalog';
import { loadGame } from './registry';

const {
  MEASURE_PAR,
  LEVEL,
  BOARDS = '20',
  STEPS = '1000,2000,5000,10000,20000,50000,100000',
  SEEDS = '4',
} = process.env;

const middle = (list: number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0;
const mean = (list: number[]): number => list.reduce((sum, value) => sum + value, 0) / list.length;

it.runIf(MEASURE_PAR)(
  'measures how good par is at several step limits',
  async () => {
    const model: AnyGameModel = (await loadGame(MEASURE_PAR as GameId)).model;
    const engine = createNodeEngine();
    const limits = STEPS.split(',').map(Number);
    const folder = fileURLToPath(new URL('../../.cache/', import.meta.url));
    const file = `${folder}par-${model.id}.txt`;
    const say = (line: string): void => {
      appendFileSync(file, `${line}\n`);
      console.log(line);
    };
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, `${model.id}: ${BOARDS} boards per level, engine seed 0\n`);

    for (const level of model.levels) {
      if (LEVEL && level.id !== LEVEL) continue;
      const runs = limits.map(() => ({
        values: [] as number[],
        ms: [] as number[],
        bests: [] as number[],
        last: [] as number[],
      }));
      const references: number[] = [];
      for (let k = 0; k < Number(BOARDS); k++) {
        const instance = model.generate(`measure/${level.id}/${k}`, level);
        const problem = model.toProblem(instance);
        const solve = async (stepLimit: number, seed: number) => {
          const result = await engine.solve(model.module, problem, { timeLimitMs: 600_000, stepLimit, seed }).result;
          const value = model.valueOf(result.score);
          if (value === null) throw new Error(`No complete answer for board ${k} of level ${level.id}.`);
          return { value, result };
        };
        // The reference is the best answer any run found: no proof that there is nothing better.
        let reference: number | null = null;
        const consider = (value: number): void => {
          if (reference === null || strictlyBetter(value, reference, model.better)) reference = value;
        };
        for (const [i, stepLimit] of limits.entries()) {
          const { value, result } = await solve(stepLimit, 0);
          const run = runs[i]!;
          run.values.push(value);
          run.ms.push(result.elapsedMs);
          run.bests.push(result.bests.length);
          run.last.push(result.bests.at(-1)?.step ?? 0);
          consider(value);
        }
        for (let seed = 1; seed <= Number(SEEDS); seed++) consider((await solve(Math.max(...limits), seed)).value);
        references.push(reference!);
      }
      say(`\nlevel ${level.id} (parSteps ${level.parSteps})`);
      say(
        '    steps  as good as the reference  behind it: mean, worst  time  new bests  last best at step: median, last'
      );
      for (const [i, stepLimit] of limits.entries()) {
        const { values, ms, bests, last } = runs[i]!;
        const behind = values.map((value, k) => gapTo(value, references[k]!, model.better).behind * 100);
        const equal = `${behind.filter((gap) => gap === 0).length} of ${values.length}`;
        say(
          `  ${String(stepLimit).padStart(7)}  ${equal.padStart(24)}  ` +
            `${`${mean(behind).toFixed(2)}%, ${Math.max(...behind).toFixed(2)}%`.padStart(22)}  ` +
            `${mean(ms).toFixed(0)} ms  ${mean(bests).toFixed(1)}  ${middle(last)}, ${Math.max(...last)}`
        );
      }
    }
    say(`\nWritten to ${file}`);
  },
  3_600_000
);
