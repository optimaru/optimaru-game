import { describe, expect, it } from 'vitest';
import { tenthsRules, xtwRules } from '@/lab';
import type { BestKnown } from '@/lab';
import { bestAnswer, ladder, onStage } from './ladder';
import type { Answer } from './session';

const answer = (number: number, routes: number | null, distance = 0, valid = true): Answer => ({
  id: `a${number}`,
  number,
  source: number === 0 ? { kind: 'baseline' } : { kind: 'engine', limitMs: 1000, seed: 1 },
  startedFrom: null,
  state: 'done',
  routes: routes === null ? null : [],
  slots: null,
  outcome: routes === null ? null : { routes, distance },
  valid: routes !== null && valid,
  foundMs: null,
  elapsedMs: 0,
  points: [],
  engine: null,
  code: null,
  file: null,
});

const best = (routes: number, distance: number): BestKnown => ({
  routes,
  distance,
  feasible: true,
  optimal: false,
  improvements: null,
  since: null,
});

const written = (rungs: ReturnType<typeof ladder>): string[] =>
  rungs.map((rung) => `${rung.place ?? '-'} ${rung.kind === 'best' ? 'best' : rung.answer.number}`);

describe('the scoreboard', () => {
  it('XTW: fewest routes first, then distance', () => {
    const answers = [answer(0, 16, 26_000), answer(1, 13, 24_500), answer(2, 12, 25_000), answer(3, 13, 24_000)];
    expect(written(ladder(xtwRules, answers, best(12, 23_000)))).toEqual(['1 best', '2 2', '3 3', '4 1', '5 0']);
  });

  it('the older sets: distance alone', () => {
    const answers = [answer(0, 21, 24_000), answer(1, 20, 16_500), answer(2, 19, 16_600)];
    expect(written(ladder(tenthsRules, answers, best(20, 16_375)))).toEqual(['1 best', '2 1', '3 2', '4 0']);
  });

  it('an answer that is better than the best known stands above it, an equal one beside it', () => {
    const answers = [answer(1, 12, 23_000), answer(2, 12, 22_999)];
    const rungs = ladder(xtwRules, answers, best(12, 23_000));
    expect(written(rungs)).toEqual(['1 2', '2 best', '2 1']);
    expect(rungs.map((rung) => (rung.kind === 'answer' ? rung.against?.verdict : 'best'))).toEqual([
      'better',
      'best',
      'equal',
    ]);
  });

  it('answers that break a rule have no place, runs without an answer are not listed', () => {
    const answers = [answer(0, 16, 100), answer(1, 9, 10, false), answer(2, null), answer(3, 8, 10, false)];
    const rungs = ladder(xtwRules, answers, null);
    expect(written(rungs)).toEqual(['1 0', '- 3', '- 1']);
    expect(bestAnswer(xtwRules, answers)?.number).toBe(0);
  });

  it('the best answer is the older one of two equals', () => {
    expect(bestAnswer(xtwRules, [answer(1, 9, 50), answer(2, 9, 50), answer(3, 9, 51)])?.number).toBe(1);
    expect(bestAnswer(xtwRules, [])).toBeNull();
  });

  it('the map shows what was chosen, or what happened last', () => {
    const answers = [answer(0, 16), answer(1, 15), answer(2, 14)];
    const ids = (state: { shown: string | null; recent: string[] }): string[] =>
      onStage(answers, state).map((each) => each.id);
    expect(ids({ shown: null, recent: [] })).toEqual([]);
    expect(ids({ shown: null, recent: ['a1', 'a2'] })).toEqual(['a1', 'a2']);
    expect(ids({ shown: 'a0', recent: ['a1', 'a2'] })).toEqual(['a0']);
    expect(ids({ shown: 'gone', recent: ['a1'] })).toEqual(['a1']);
  });
});
