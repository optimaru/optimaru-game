// The baseline solver: the first rung of the Lab's ladder (baseline, the engine at a few time limits, best
// known), and the starter program a visitor edits.
//
// It is a nearest feasible neighbour: a route leaves the depot and keeps going to the unserved customer that
// costs the least distance and time, as long as some customer can still be added without breaking the
// capacity, a window or the depot's closing time; then the next route starts. The cost of going to a customer
// is the distance there plus the time until its service starts (travel and waiting), so a customer who is
// near but opens late is not preferred over one who can be served now.
//
// It is quick (quadratic in the customers: about 10 ms at 1,000) and far from good, which is its job: on the
// three sets it is 50 to 80 % longer than the best known (docs/lab-data.md has the numbers). On every
// instance of the three sets its answer is feasible, the fleet limit of Solomon and Gehring & Homberger
// included; the real-file suite checks all 456.
import type { Problem } from './problem.ts';
import { solve } from './run/starters/nearest.js';

/** Routes for a problem: arrays of customers (1..n) in visit order, without the depot. Deterministic. */
export const baseline: (problem: Problem) => number[][] = solve;
