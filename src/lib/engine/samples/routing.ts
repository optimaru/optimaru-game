// The routing module's sample: 24 customers with time windows on a square of 100 x 100, 5 vehicles.
import type { EngineSample } from '../types.ts';

// x, y, demand, ready, due per node; node 0 is the depot, whose window is the day.
const nodes = [
  [50, 50, 0, 0, 3000],
  [12, 78, 8, 400, 1100],
  [22, 91, 5, 300, 1500],
  [31, 70, 11, 900, 1900],
  [8, 55, 7, 700, 1400],
  [18, 40, 9, 1200, 2100],
  [27, 22, 6, 200, 1000],
  [39, 9, 12, 500, 1300],
  [55, 18, 4, 900, 2000],
  [68, 7, 10, 1100, 1800],
  [80, 24, 8, 300, 1200],
  [93, 13, 5, 600, 1700],
  [88, 41, 9, 1000, 2200],
  [97, 58, 7, 400, 1300],
  [79, 63, 13, 800, 1600],
  [90, 80, 6, 1300, 2300],
  [71, 88, 8, 200, 1100],
  [58, 95, 5, 700, 1900],
  [47, 76, 10, 1000, 1700],
  [62, 71, 7, 300, 1400],
  [35, 48, 6, 1500, 2500],
  [42, 33, 9, 600, 1200],
  [66, 38, 11, 1400, 2400],
  [74, 50, 4, 100, 900],
  [53, 60, 5, 1700, 2700],
] as const;

const sample: EngineSample<'routing'> = {
  problem: {
    nodeCount: nodes.length,
    // Ten units per unit of the square. Math.sqrt gives the same number in every browser; Math.hypot need not.
    matrix: nodes.flatMap(([x, y]) =>
      nodes.map(([u, v]) => Math.round(10 * Math.sqrt((x - u) * (x - u) + (y - v) * (y - v))))
    ),
    demand: nodes.map((node) => node[2]),
    ready: nodes.map((node) => node[3]),
    due: nodes.map((node) => node[4]),
    service: nodes.map((_, i) => (i === 0 ? 0 : 50)),
    vehicles: 5,
    capacity: 45,
  },
  options: { timeLimitMs: 60_000, stepLimit: 3000, seed: 1 },
};

export default sample;
