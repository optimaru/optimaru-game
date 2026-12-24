// An instance under one set of rules, as plain data: what a solver works on.
//
// Everything is an integer in the rules' unit, and travel time equals distance. The baseline, the engine mapping
// and a visitor's own solver all get this object, so all three optimize the numbers the checker scores. It
// holds no functions and no class instances: it can be posted to a worker as it is.
import type { Instance } from './instance.ts';
import type { Objective, Rules, RulesId } from './rules.ts';

export interface Problem {
  name: string;
  rules: RulesId;
  /** Units per displayed unit (1 or 10). The times and distances below are in units. */
  unit: 1 | 10;
  objective: Objective;
  /** Customers are 1..n; node 0 is the depot. */
  n: number;
  /** Row-major (n + 1) x (n + 1): matrix[i * (n + 1) + j] is the distance and the travel time from i to j. */
  matrix: Int32Array;
  /** Per node. demand[0] is 0. */
  demand: readonly number[];
  /** Per node: earliest start of service. ready[0] is when routes leave the depot. */
  ready: readonly number[];
  /** Per node: latest start of service. due[0] is when every route must be back. */
  due: readonly number[];
  /** Per node. service[0] is 0. */
  service: readonly number[];
  capacity: number;
  /** The most routes a solution may use, or null when the rules set no limit. */
  vehicles: number | null;
  /** Per node, in file units: for drawing, and for a solver that wants geometry. */
  x: readonly number[];
  y: readonly number[];
}

/** Builds the problem of an instance under the given rules. Throws LabError 'matrix-size' for a very large instance. */
export function buildProblem(instance: Instance, rules: Rules): Problem {
  return {
    name: instance.name,
    rules: rules.id,
    unit: rules.unit,
    objective: rules.objective,
    n: instance.n,
    matrix: rules.matrix(instance),
    demand: instance.demand,
    ready: instance.ready.map(rules.time),
    due: instance.due.map(rules.time),
    service: instance.service.map(rules.time),
    capacity: instance.capacity,
    vehicles: rules.fleetLimit(instance),
    x: instance.x,
    y: instance.y,
  };
}
