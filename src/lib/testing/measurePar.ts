// How good would par be with other numbers of steps and seeds? The measurement behind `parSteps` and `parSeeds`
// (docs/adding-a-game.md, "Choosing the par step limit"), on the real engine under Node. src/games/measure-par.test.ts
// is the way to run it.
import { createNodeEngine } from '@/lib/engine/node';
import type { AnyGameModel, Level } from '@/lib/game';
import { bestIndex, gapTo } from '@/lib/scoring';

export interface ParMeasure {
  seeds: number;
  steps: number;
  /** On how many boards par was as good as the best answer that any of the runs found. */
  equal: number;
  /** How far behind it par was, in percent: over all the boards, and on the worst of them. */
  mean: number;
  worst: number;
  /** The step by which 95 of 100 solves had their last improvement. */
  last: number;
  /** What the solves of one par take together, in CPU milliseconds: a busy machine does not change it. */
  ms: number;
}

interface Run {
  value: number;
  last: number;
  ms: number;
}

const mean = (list: readonly number[]): number => list.reduce((sum, value) => sum + value, 0) / list.length;

/** The value below which 95 of 100 are. */
const high = (list: readonly number[]): number =>
  [...list].sort((a, b) => a - b)[Math.ceil(list.length * 0.95) - 1] ?? 0;

/**
 * Solves boards of a level with every number of steps, from as many seeds as the largest number of them, and
 * compares what par would have been. `onBoards` hears the rows of the boards so far, every ten of them.
 */
export async function measurePar(
  model: AnyGameModel,
  level: Level,
  { boards, steps, seeds }: { boards: number; steps: readonly number[]; seeds: readonly number[] },
  onBoards?: (rows: ParMeasure[], boards: number) => void
): Promise<ParMeasure[]> {
  const engine = createNodeEngine();
  // runs[board][limit][seed]
  const runs: Run[][][] = [];
  const bestOf = (list: readonly Run[]): number => {
    const values = list.map((run) => run.value);
    return values[bestIndex(values, model.better)] as number;
  };

  const rows = (): ParMeasure[] => {
    const known = runs.map((limits) => bestOf(limits.flat()));
    return seeds.flatMap((count) =>
      steps.map((limit, i) => {
        const pars = runs.map((limits) => limits[i]!.slice(0, count));
        const behind = pars.map((par, k) => gapTo(bestOf(par), known[k]!, model.better).behind * 100);
        return {
          seeds: count,
          steps: limit,
          equal: behind.filter((gap) => gap === 0).length,
          mean: mean(behind),
          worst: Math.max(...behind),
          last: high(pars.flatMap((par) => par.map((run) => run.last))),
          ms: mean(pars.map((par) => par.reduce((sum, run) => sum + run.ms, 0))),
        };
      })
    );
  };

  for (let k = 0; k < boards; k++) {
    const instance = model.generate(`measure/${level.id}/${k}`, level);
    const problem = model.toProblem(instance);
    const limits: Run[][] = [];
    for (const stepLimit of steps) {
      const solves: Run[] = [];
      for (let seed = 0; seed < Math.max(...seeds); seed++) {
        const before = process.cpuUsage();
        const options = { timeLimitMs: 600_000, stepLimit, seed };
        const result = await engine.solve(model.module, problem, options).result;
        const { user, system } = process.cpuUsage(before);
        const value = model.valueOf(result.score, instance);
        if (value === null) throw new Error(`No complete answer for board ${k} from seed ${seed}.`);
        solves.push({ value, last: result.bests.at(-1)?.step ?? 0, ms: (user + system) / 1000 });
      }
      limits.push(solves);
    }
    runs.push(limits);
    if (runs.length % 10 === 0) onBoards?.(rows(), runs.length);
  }
  return rows();
}

/** The measurement as a table to read, one line per row. */
export function parTable(rows: readonly ParMeasure[], boards: number): string {
  const line = (cells: readonly string[]): string =>
    cells.map((cell, i) => cell.padStart([13, 25, 22, 26, 8][i]!)).join('   ');
  return [
    line([
      'seeds x steps',
      'as good as the best known',
      'behind it: mean, worst',
      '95% had their last by step',
      'CPU time',
    ]),
    ...rows.map((row) =>
      line([
        `${row.seeds} x ${row.steps}`,
        `${row.equal} of ${boards}`,
        `${row.mean.toFixed(2)}%, ${row.worst.toFixed(2)}%`,
        String(row.last),
        `${row.ms.toFixed(0)} ms`,
      ])
    ),
  ].join('\n');
}
