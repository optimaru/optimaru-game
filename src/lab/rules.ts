// The scoring conventions of the benchmark sets: one Rules object per convention, and which set uses which.
//
// A convention says what a distance is, in which integer unit everything is counted, whether the file's fleet
// size binds, and which of two results is the better one. The checker (check.ts), the baseline (baseline.ts)
// and the engine mapping (engine.ts) take all of that from the same object, so they cannot disagree.
//
//   XTW                      distance = floor(sqrt(dx^2 + dy^2) + 0.5); travel time = distance; fewest routes
//                            first, then total distance; no fleet limit. Unit 1.
//   Solomon, Gehring &       distance truncated to one decimal, counted in tenths: isqrt(100 (dx^2 + dy^2));
//   Homberger                every time in tenths too; total distance only; at most K routes. Unit 10.
//
// In both, a service must START within [ready, due], a vehicle that arrives early waits at no cost, and every
// route leaves the depot at ready[0] at the earliest and is back by due[0]. docs/lab-data.md names the sources.
import { findInstance } from './data/catalog.ts';
import type { SetId } from './data/catalog.ts';
import { LabError } from './errors.ts';
import type { Instance } from './instance.ts';
import { roundedDistance, truncatedTenths } from './isqrt.ts';

export type RulesId = 'xtw' | 'tenths';
export type Objective = 'routes-then-distance' | 'distance';

/** The two numbers a result is ranked by: routes used, and total distance in the rules' unit. */
export interface Outcome {
  routes: number;
  distance: number;
}

/** A full matrix is 4 bytes per pair of nodes: 4 MB at 1,001 nodes, 100 MB here. */
export const MAX_MATRIX_NODES = 5001;

export interface Rules {
  readonly id: RulesId;
  /** Units per displayed unit: 1, or 10 when distances and times are counted in tenths. */
  readonly unit: 1 | 10;
  /** Decimals of a displayed distance or time: 0 or 1. */
  readonly decimals: 0 | 1;
  readonly objective: Objective;
  /** Whether a fleet size stated in the file is a limit on the number of routes. */
  readonly fleetLimited: boolean;

  /** The distance, which is also the travel time, between two points dx and dy apart (file units in, units out). */
  distance(dx: number, dy: number): number;
  /**
   * Every distance of an instance: row-major (n + 1) x (n + 1), matrix[i * (n + 1) + j], symmetric, zero on
   * the diagonal. Throws LabError 'matrix-size' above MAX_MATRIX_NODES nodes.
   */
  matrix(instance: Instance): Int32Array;
  /** The most routes a solution may use: the file's fleet size when these rules count it, else null. */
  fleetLimit(instance: Instance): number | null;
  /** A ready, due or service time of the file in units (the file's value times `unit`). */
  time(fileValue: number): number;

  /** Negative when a is the better result, positive when b is, 0 when they are equal. Feasibility is not its business. */
  compare(a: Outcome, b: Outcome): number;

  /**
   * A distance or time as solution files write it: "14427", "827.3" (always one decimal for tenths). A
   * difference may be negative: "-0.4".
   */
  formatDistance(units: number): string;
  /** A distance or time as a number for display (units / unit); show it with `decimals` decimals. */
  toDisplay(units: number): number;
  /** A result as the published tables write it: "9 / 14,427" (routes / distance), or "1,068.0". */
  formatOutcome(outcome: Outcome): string;
  /** The units of a distance written as a decimal number, or null when it is no such number or has more decimals than the unit. */
  parseDistance(text: string): number | null;
}

function buildMatrix(instance: Instance, distance: (dx: number, dy: number) => number): Int32Array {
  const nodes = instance.n + 1;
  if (nodes > MAX_MATRIX_NODES) {
    throw new LabError('matrix-size', `${nodes} nodes; a full distance matrix is built up to ${MAX_MATRIX_NODES}`, {
      nodes,
      max: MAX_MATRIX_NODES,
    });
  }
  const { x, y } = instance;
  const matrix = new Int32Array(nodes * nodes);
  for (let i = 0; i < nodes; i++) {
    const xi = x[i];
    const yi = y[i];
    for (let j = i + 1; j < nodes; j++) {
      const d = distance(xi - x[j], yi - y[j]);
      matrix[i * nodes + j] = d;
      matrix[j * nodes + i] = d;
    }
  }
  return matrix;
}

function grouped(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function makeRules(spec: {
  id: RulesId;
  unit: 1 | 10;
  objective: Objective;
  fleetLimited: boolean;
  distance: (dx: number, dy: number) => number;
}): Rules {
  const { unit } = spec;
  // Integers only: 8273 tenths are "827" and "3", never 827.3000000000001.
  const written = (units: number, group: (digits: string) => string): string => {
    const size = Math.abs(units);
    const decimal = unit === 10 ? `.${size % 10}` : '';
    return `${units < 0 ? '-' : ''}${group(String(Math.floor(size / unit)))}${decimal}`;
  };
  const rules: Rules = {
    id: spec.id,
    unit,
    decimals: unit === 10 ? 1 : 0,
    objective: spec.objective,
    fleetLimited: spec.fleetLimited,
    distance: spec.distance,
    matrix: (instance) => buildMatrix(instance, spec.distance),
    fleetLimit: (instance) => (spec.fleetLimited ? instance.vehicles : null),
    time: (fileValue) => fileValue * unit,
    compare(a, b) {
      if (spec.objective === 'routes-then-distance' && a.routes !== b.routes) return a.routes - b.routes;
      return a.distance - b.distance;
    },
    formatDistance: (units) => written(units, (digits) => digits),
    toDisplay: (units) => units / unit,
    formatOutcome(outcome) {
      const distance = written(outcome.distance, grouped);
      return spec.objective === 'routes-then-distance' ? `${outcome.routes} / ${distance}` : distance;
    },
    parseDistance(text) {
      const match = /^(\d+)(?:\.(\d*))?$/.exec(text.trim());
      if (match === null) return null;
      const decimals = match[2] ?? '';
      const kept = unit === 10 ? decimals.slice(0, 1) : '';
      if (/[1-9]/.test(decimals.slice(kept.length))) return null;
      const value = Number(match[1]) * unit + (kept === '' ? 0 : Number(kept));
      return Number.isSafeInteger(value) ? value : null;
    },
  };
  return Object.freeze(rules);
}

/** The XTW convention. */
export const xtwRules: Rules = makeRules({
  id: 'xtw',
  unit: 1,
  objective: 'routes-then-distance',
  fleetLimited: false,
  distance: roundedDistance,
});

/** The convention under which Solomon and Gehring & Homberger are listed: everything in tenths. */
export const tenthsRules: Rules = makeRules({
  id: 'tenths',
  unit: 10,
  objective: 'distance',
  fleetLimited: true,
  distance: truncatedTenths,
});

export const allRules: readonly Rules[] = [xtwRules, tenthsRules];

export function rulesById(id: RulesId): Rules {
  return id === 'xtw' ? xtwRules : tenthsRules;
}

/** The rules a benchmark set is scored by. */
export function rulesForSet(set: SetId): Rules {
  return set === 'xtw' ? xtwRules : tenthsRules;
}

/** Why an instance gets the rules it gets. */
export type RulesReason =
  | 'published' // its data are a published instance's: the rules of that set
  | 'name' // it only carries a published instance's name: the rules of that set
  | 'fleet-stated' // an unknown file that states a fleet size: tenths
  | 'no-fleet'; // an unknown file that states none: XTW

/**
 * The rules an instance gets before the visitor chooses otherwise, and why.
 *
 * A published instance gets its set's rules, and so does a file that carries a published name but other data (a
 * shortened C101 is still scored as C101 is). Any other file is judged by what it holds: a file that states a
 * fleet size is laid out like Solomon's and Gehring & Homberger's, the only published files that state one, and
 * gets their rules; a file without one is laid out like XTW (and the larger XLTW files of the same publisher)
 * and gets the XTW rules. No header settles it: the mirror's Solomon files say EUC_2D, as XTW's do, and are
 * scored in truncated tenths all the same.
 */
export function chooseRules(instance: Pick<Instance, 'set' | 'name' | 'vehicles'>): {
  rules: Rules;
  reason: RulesReason;
} {
  if (instance.set !== null) return { rules: rulesForSet(instance.set), reason: 'published' };
  const namesake = findInstance(instance.name);
  if (namesake !== null) return { rules: rulesForSet(namesake.set), reason: 'name' };
  return instance.vehicles !== null
    ? { rules: tenthsRules, reason: 'fleet-stated' }
    : { rules: xtwRules, reason: 'no-fleet' };
}

/** The rules of `chooseRules`, without the reason. */
export function defaultRules(instance: Pick<Instance, 'set' | 'name' | 'vehicles'>): Rules {
  return chooseRules(instance).rules;
}
