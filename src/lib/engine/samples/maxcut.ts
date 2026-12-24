// The maxcut module's sample: 16 people and the 37 pairs of them who would rather not be on the same side.
import type { EngineSample } from '../types.ts';

// How strongly, 1 to 9, per pair: row a, column b, for a < b (0 = they do not mind). They add up to 190, of
// which the best split cuts 154.
const pairs = [
  '0011000091320000',
  '0060000000300005',
  '0000001000006060',
  '0000004000610370',
  '0000076010000008',
  '0000008800000000',
  '0000000000000480',
  '0000000083000107',
  '0000000000907000',
  '0000000000000000',
  '0000000000000700',
  '0000000000008009',
  '0000000000000030',
  '0000000000000080',
  '0000000000000005',
  '0000000000000000',
];

const sample: EngineSample<'maxcut'> = {
  problem: {
    nodeCount: pairs.length,
    edges: pairs.flatMap((row, a) => [...row].flatMap((weight, b) => (weight === '0' ? [] : [a, b, Number(weight)]))),
  },
  options: { timeLimitMs: 60_000, stepLimit: 5000, seed: 1 },
};

export default sample;
