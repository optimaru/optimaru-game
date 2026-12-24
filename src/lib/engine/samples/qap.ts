// The qap module's sample: nine teams move into nine rooms, three rows of three.
import type { EngineSample } from '../types.ts';

// How often team i walks over to team j, the same both ways. Team i in room i costs 402; the best plan 240.
const visits = [
  [0, 0, 0, 0, 7, 0, 2, 5, 0],
  [0, 0, 7, 9, 1, 5, 7, 0, 6],
  [0, 7, 0, 8, 0, 1, 0, 4, 0],
  [0, 9, 8, 0, 0, 0, 0, 0, 0],
  [7, 1, 0, 0, 0, 2, 4, 0, 0],
  [0, 5, 1, 0, 2, 0, 9, 6, 1],
  [2, 7, 0, 0, 4, 9, 0, 0, 0],
  [5, 0, 4, 0, 0, 6, 0, 0, 6],
  [0, 6, 0, 0, 0, 1, 0, 6, 0],
];

/** How far apart two rooms are, along the rows and the columns. */
const steps = (a: number, b: number) => Math.abs((a % 3) - (b % 3)) + Math.abs(Math.floor(a / 3) - Math.floor(b / 3));

const sample: EngineSample<'qap'> = {
  problem: {
    size: visits.length,
    flow: visits.flat(),
    distance: visits.flatMap((_, a) => visits.map((_, b) => steps(a, b))),
  },
  options: { timeLimitMs: 60_000, stepLimit: 5000, seed: 1 },
};

export default sample;
