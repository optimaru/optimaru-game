// The works module's sample: a week of a paint works with three colours, three regions and seven orders.
import type { EngineSample } from '../types.ts';

const DAYS = 5;
/** Colour, region, boxes and the day each order is due. */
const orders = [
  [0, 1, 2, 0],
  [1, 0, 3, 1],
  [2, 2, 1, 1],
  [0, 0, 2, 2],
  [2, 1, 3, 3],
  [1, 2, 2, 4],
  [0, 2, 1, 4],
] as const;

/** A box costs 1 a night before its day and 3 a day after it, and no truck leaves before the paint is made. */
const costOf = (boxes: number, due: number): number[] =>
  Array.from({ length: DAYS * DAYS }, (_, i) => {
    const [make, ship] = [Math.floor(i / DAYS), i % DAYS];
    return make > ship ? -1 : boxes * (Math.max(0, due - make) + 3 * Math.max(0, ship - due));
  });

const sample: EngineSample<'works'> = {
  problem: {
    kind: 'calendars',
    days: DAYS,
    colours: 3,
    regions: 3,
    runCost: [5, 5, 5],
    tripCost: [6, 4, 7],
    runsPerDay: [2, 2, 2, 2, 2],
    tripsPerDay: [2, 2, 2, 2, 2],
    orders: orders.map(([colour, region, boxes, due]) => ({ colour, region, cost: costOf(boxes, due) })),
  },
  options: { timeLimitMs: 60_000, stepLimit: 5000, seed: 1 },
};

export default sample;
