// The jobshop module's sample: five orders in a joinery with a saw, a drill, a press and a paint booth.
import type { EngineSample } from '../types.ts';

// Per order: the machines it visits, in turn, and how long each one takes. No machine works longer than 32 in
// all, but no plan is done before 39.
const orders = [
  [[2, 3], [3, 4], [0, 9], [1, 3]], // prettier-ignore
  [[1, 8], [2, 9], [0, 4], [3, 4]], // prettier-ignore
  [[2, 4], [1, 1], [0, 4], [3, 1]], // prettier-ignore
  [[3, 3], [1, 3], [0, 7], [2, 5]], // prettier-ignore
  [[3, 6], [0, 8], [2, 9], [1, 8]], // prettier-ignore
] as const;

const sample: EngineSample<'jobshop'> = {
  problem: {
    machines: 4,
    operations: orders.flatMap((visits, job) => visits.map(([machine, duration]) => ({ job, machine, duration }))),
  },
  options: { timeLimitMs: 60_000, stepLimit: 5000, seed: 1 },
};

export default sample;
