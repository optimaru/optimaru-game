// The VRPTW Lab's data layer: everything the Lab needs that is not user interface. docs/lab-data.md is the
// guide; this file is the whole public surface, and the page imports from here.
//
// Nothing below touches the DOM or a Node API: the same modules run in a window, in a worker and under Node.
// (The scripts under tools/ and the tests are Node's.)

// What is refused, and how.
export { LabError, isLabError } from './errors.ts';
export type { LabErrorCode, LabErrorData } from './errors.ts';

// Instances and their parsers.
export {
  CAPACITY_MAX,
  COORD_MAX,
  DEMAND_MAX,
  MAX_NODES,
  TIME_MAX,
  VEHICLES_MAX,
  detectFormat,
  fingerprintOf,
  parseInstance,
} from './instance.ts';
export type {
  Instance,
  InstanceField,
  InstanceFormat,
  InstanceWarning,
  InstanceWarningCode,
  ParseInstanceOptions,
} from './instance.ts';

// The conventions of the benchmark sets.
export {
  MAX_MATRIX_NODES,
  allRules,
  chooseRules,
  defaultRules,
  rulesById,
  rulesForSet,
  tenthsRules,
  xtwRules,
} from './rules.ts';
export type { Objective, Outcome, Rules, RulesId, RulesReason } from './rules.ts';
export { isqrt, roundedDistance, truncatedTenths } from './isqrt.ts';

// An instance under rules, as plain data for a solver.
export { buildProblem } from './problem.ts';
export type { Problem } from './problem.ts';

// Solution files and the checker.
export { formatSolution, parseSolution } from './solution.ts';
export type { ParsedSolution } from './solution.ts';
export { check, compareOutcomes, costAgreement } from './check.ts';
export type {
  CheckOptions,
  CheckResult,
  Comparison,
  CostAgreement,
  RouteReport,
  Stop,
  Violation,
  ViolationCode,
} from './check.ts';

// The baseline solver and the engine mapping.
export { baseline, baselineSource } from './baseline.ts';
export {
  ENGINE_LATE_UNIT,
  ENGINE_SOFT_LIMIT,
  expectedEngineScore,
  fromEngineSolution,
  toEngineProblem,
  toEngineSolution,
} from './engine.ts';
export type { EngineAnswer, EngineInput, EngineInputOptions } from './engine.ts';

// The catalogue of the three sets and the best-known snapshot.
export {
  BEST_KNOWN_TABLE_URL,
  CHECKER_URL,
  CONVENTIONS_URL,
  CVRPLIB_URL,
  MIRROR_COMMIT,
  XTW_DOCUMENT_URL,
  XTW_LOCAL_DIRECTORY,
  catalog,
  catalogSet,
  catalogSets,
  findInstance,
  instanceLinks,
  setArchiveUrl,
} from './data/catalog.ts';
export type { CatalogEntry, CatalogSet, InstanceLinks, SetId } from './data/catalog.ts';
export { bestKnown, bestKnownFor, bksSnapshot, setActivity } from './data/bks.ts';
export type { BestKnown, SetActivity } from './data/bks.ts';

// A published instance, downloaded by its catalogue entry.
export { instanceAddresses, loadInstance } from './load.ts';
export type { LoadInstanceOptions } from './load.ts';
