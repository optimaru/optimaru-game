import { describe, expect, it } from 'vitest';
import type { PlayResult } from './result';
import { isPlayResult } from './result';

const result: PlayResult = {
  outcome: 'behind',
  value: 4620,
  par: 4200,
  gap: 0.1,
  rank: 2,
  first: { value: 5000, gap: 0.19, rank: 1, timeMs: 30_000 },
  edits: 4,
  timeMs: 72_000,
  engine: { steps: 20_000, stepLimit: 20_000, elapsedMs: 38, limitedByTime: false, version: '0.20.0' },
};

describe('isPlayResult', () => {
  it('accepts a result after a trip through JSON', () => {
    expect(isPlayResult(JSON.parse(JSON.stringify(result)))).toBe(true);
    expect(isPlayResult({ ...result, engine: { ...result.engine, solves: 5, seed: 3 } })).toBe(true);
    expect(isPlayResult({ ...result, outcome: 'joint', rank: 0, first: null, asked: 2 })).toBe(true);
    expect(isPlayResult({ ...result, outcome: 'solo', par: null, gap: null, rank: 0, engine: null })).toBe(true);
    expect(isPlayResult({ ...result, outcome: 'unfinished', value: null, gap: null, rank: 0, first: null })).toBe(true);
  });

  it('refuses a result with a field that cannot be right', () => {
    const wrong: Array<Partial<Record<keyof PlayResult, unknown>>> = [
      { outcome: 'won' },
      { value: 1.5 },
      { value: '4620' },
      { par: Number.MAX_VALUE },
      { gap: 'much' },
      { rank: 6 },
      { rank: 2.5 },
      { first: {} },
      { first: { ...result.first, timeMs: -1 } },
      { edits: -1 },
      { timeMs: Number.NaN },
      { engine: { ...result.engine, version: 20 } },
      { engine: { ...result.engine, limitedByTime: undefined } },
      { engine: { ...result.engine, solves: 'five' } },
      { engine: { ...result.engine, seed: -1 } },
    ];
    for (const change of wrong) expect(isPlayResult({ ...result, ...change }), JSON.stringify(change)).toBe(false);
    for (const other of [null, undefined, 1, 'x', [], {}]) expect(isPlayResult(other)).toBe(false);
  });
});
