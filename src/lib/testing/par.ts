// Par under Node, for tests and measurements: the solves the page runs for a board (one per seed of the level,
// each with its step limit) and the same choice among their answers. A page computes its own in the browser
// (src/lib/play.ts), and both come to the same: that is what makes a board and its par the same for everyone.
import { createNodeEngine } from '@/lib/engine/node';
import type { Engine, EngineModuleId, SolveResult, SolutionOf } from '@/lib/engine/types';
import type { GameModel, Level } from '@/lib/game';
import { parSeedsOf } from '@/lib/game';
import { bestIndex } from '@/lib/scoring';

/** One par solve: what the engine answered from a seed. */
export interface ParSolve<Answer, M extends EngineModuleId> {
  seed: number;
  /** The engine's number for its answer; null when the answer is not complete or breaks a rule. */
  value: number | null;
  answer: Answer;
  result: SolveResult<SolutionOf<M>>;
}

/** Far beyond what a par solve takes, even on a busy machine: only the step limit may end it. */
const TIME_LIMIT_MS = 120_000;

/**
 * The par solves of a board, in the order of their seeds. With `keep` they are the solves of "Optimize from here":
 * the decisions in it stay, and the engine fills in the rest.
 */
export async function parSolves<Instance, Answer, M extends EngineModuleId, L extends Level>(
  model: GameModel<Instance, Answer, M, L>,
  instance: Instance,
  level: Pick<Level, 'parSteps' | 'parSeeds'>,
  engine: Engine = createNodeEngine(),
  keep?: Answer
): Promise<ParSolve<Answer, M>[]> {
  const problem = model.toProblem(instance, keep);
  const solves: ParSolve<Answer, M>[] = [];
  for (const seed of parSeedsOf(level)) {
    const options = { timeLimitMs: TIME_LIMIT_MS, stepLimit: level.parSteps, seed };
    const result = await engine.solve(model.module, problem, options).result;
    if (!result.reproducible) throw new Error('The time limit ended a par solve: its answer proves nothing.');
    solves.push({
      seed,
      value: model.valueOf(result.score, instance),
      answer: model.fromSolution(instance, result.solution, keep),
      result,
    });
  }
  return solves;
}

/** The solve whose answer is par: the best one, and among equals the lowest seed's. */
export function bestSolve<Answer, M extends EngineModuleId>(
  solves: readonly ParSolve<Answer, M>[],
  better: 'lower' | 'higher'
): ParSolve<Answer, M> & { value: number } {
  const complete = solves.filter((solve): solve is ParSolve<Answer, M> & { value: number } => solve.value !== null);
  const best =
    complete[
      bestIndex(
        complete.map((solve) => solve.value),
        better
      )
    ];
  if (!best) throw new Error('The engine has no complete answer for this board.');
  return best;
}

/**
 * Par as the engine gives it under Node: the number and the answer the page must show for the board. With `keep`, what
 * the page must show when somebody asks optimaru to go on from there.
 */
export async function parUnderNode<Instance, Answer, M extends EngineModuleId, L extends Level>(
  model: GameModel<Instance, Answer, M, L>,
  instance: Instance,
  level: Pick<Level, 'parSteps' | 'parSeeds'>,
  engine?: Engine,
  keep?: Answer
): Promise<{ answer: Answer; value: number }> {
  const { answer, value } = bestSolve(await parSolves(model, instance, level, engine, keep), model.better);
  return { answer, value };
}
