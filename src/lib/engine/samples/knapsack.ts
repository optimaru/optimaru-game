// The knapsack module's sample: a bag that carries 100, and 16 things that weigh 270 together.
import type { EngineSample } from '../types.ts';

// weight, value per item. Taking the best value per weight first gives 219; the most that fits is 233.
const items = [
  [13, 23],
  [28, 55],
  [9, 26],
  [13, 24],
  [17, 21],
  [11, 28],
  [28, 49],
  [7, 17],
  [28, 58],
  [13, 24],
  [9, 23],
  [11, 27],
  [29, 38],
  [23, 52],
  [20, 46],
  [11, 21],
] as const;

const sample: EngineSample<'knapsack'> = {
  problem: {
    weight: items.map((item) => item[0]),
    value: items.map((item) => item[1]),
    capacity: 100,
  },
  options: { timeLimitMs: 60_000, stepLimit: 5000, seed: 1 },
};

export default sample;
