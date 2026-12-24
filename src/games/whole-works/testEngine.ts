// For tests: the engine module "works" with the result of a solve at once instead of a handle.
import { createNodeEngine } from '@/lib/engine/node';
import type {
  BestEvent,
  EngineScore,
  SolveOptions,
  SolveResult,
  WorksProblem,
  WorksSolution,
} from '@/lib/engine/types';

export interface WorksEngine {
  solve(
    problem: WorksProblem,
    options: SolveOptions<WorksSolution>,
    onBest?: (best: BestEvent<WorksSolution>) => void
  ): Promise<SolveResult<WorksSolution>>;
  score(problem: WorksProblem, solution: WorksSolution): Promise<EngineScore>;
}

/** A new instance of the module. */
export function createWorksEngine(): WorksEngine {
  const engine = createNodeEngine();
  return {
    solve: (problem, options, onBest) => engine.solve('works', problem, options, onBest).result,
    score: (problem, solution) => engine.score('works', problem, solution),
  };
}
