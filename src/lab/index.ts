// The VRPTW Lab's data layer: everything the Lab needs that is not user interface. The page imports from here;
// docs/lab-data.md is the guide.
//
// Nothing below touches the DOM or a Node API: the same modules run in a window, in a worker and under Node.

// What is refused, and how.
export { LabError, isLabError } from './errors.ts';
export type { LabErrorCode, LabErrorData } from './errors.ts';

// Instances and their parsers.
export { detectFormat, parseInstance } from './instance.ts';
export type { Instance, InstanceField, InstanceWarning, InstanceWarningCode } from './instance.ts';

// The conventions of the benchmark sets.
export { chooseRules, defaultRules, rulesById, rulesForSet, tenthsRules, xtwRules } from './rules.ts';
export type { Outcome, Rules, RulesId, RulesReason } from './rules.ts';
export { roundedDistance } from './isqrt.ts';

// An instance under rules, as plain data for a solver.
export { buildProblem } from './problem.ts';
export type { Problem } from './problem.ts';

// Solution files and the checker.
export { formatSolution, parseSolution } from './solution.ts';
export { check, compareOutcomes, costAgreement } from './check.ts';
export type { CheckResult, Comparison, CostAgreement, RouteReport, Violation, ViolationCode } from './check.ts';

// The baseline solver and the engine mapping.
export { baseline } from './baseline.ts';
export { fromEngineSolution, toEngineProblem, toEngineSolution } from './engine.ts';

// The catalogue of the three sets and the best-known snapshot.
export {
  BEST_KNOWN_TABLE_URL,
  CHECKER_URL,
  CONVENTIONS_URL,
  XTW_DOCUMENT_URL,
  XTW_LOCAL_DIRECTORY,
  catalog,
  catalogSet,
  catalogSets,
  findInstance,
  instanceLinks,
  setArchiveUrl,
} from './data/catalog.ts';
export type { CatalogEntry, SetId } from './data/catalog.ts';
export { bestKnown, bestKnownFor, bksSnapshot, setActivity } from './data/bks.ts';
export type { BestKnown } from './data/bks.ts';

// A published instance, downloaded by its catalogue entry.
export { loadInstance } from './load.ts';
