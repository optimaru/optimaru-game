// The loading module's sample: 16 boxes that cover 132 cells for a floor of 12 x 8, about half of them turnable.
import type { EngineSample } from '../types.ts';

// length, width, value and whether it may be turned, per box.
const boxes = [
  [2, 3, 5, true],
  [4, 4, 17, false],
  [2, 4, 8, true],
  [4, 3, 12, true],
  [1, 2, 2, false],
  [4, 1, 4, true],
  [4, 3, 11, true],
  [4, 4, 15, false],
  [2, 3, 5, false],
  [3, 2, 7, true],
  [4, 3, 12, false],
  [2, 2, 5, true],
  [4, 3, 10, false],
  [1, 4, 5, false],
  [4, 2, 8, false],
  [1, 4, 3, false],
] as const;

const sample: EngineSample<'loading'> = {
  problem: {
    length: 12,
    width: 8,
    items: boxes.map(([length, width, value, rotatable]) => ({ length, width, value, rotatable })),
  },
  options: { timeLimitMs: 60_000, stepLimit: 3000, seed: 1 },
};

export default sample;
