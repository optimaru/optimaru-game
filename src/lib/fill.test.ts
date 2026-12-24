import { describe, expect, it } from 'vitest';
import type { Fill } from './fill';
import { bestKeeping, costliest, costs, isSettled, nextQuestion } from './fill';
import type { Better } from './scoring';

/** A finished answer of eight decisions: what is known, by the number of decisions kept. */
function finished(known: Record<number, number | null>, keep = 4): Fill<string> {
  const entries = Object.entries(known).map(([k, value]) => [Number(k), value] as const);
  return {
    base: 'mine',
    count: 8,
    finished: true,
    keep,
    known: new Map(entries.map(([k, value]) => [k, value === null ? null : { value, answer: `keeps ${k}` }])),
    failed: false,
  };
}

/** Plays the engine: answers every question with `truth` until there is none, and says which were asked. */
function solve(fill: Fill<string>, truth: readonly number[], better: Better = 'lower') {
  const questions: number[] = [];
  for (let k = nextQuestion(fill, better); k !== null; k = nextQuestion(fill, better)) {
    questions.push(k);
    fill = { ...fill, known: new Map(fill.known).set(k, { value: truth[k]!, answer: `keeps ${k}` }) };
  }
  return { fill, questions };
}

describe('what comes out when some decisions stay', () => {
  it('is the best that is known with as many of them kept, or more', () => {
    const fill = finished({ 8: 100, 6: 90, 5: 95, 0: 80 });
    expect([0, 1, 5, 6, 7, 8].map((k) => bestKeeping(fill, k, 'lower')?.value)).toEqual([80, 90, 90, 90, 100, 100]);
    // Of equals it is the one that is most like the player's.
    expect(bestKeeping(finished({ 8: 100, 6: 100, 0: 100 }), 0, 'lower')?.answer).toBe('keeps 8');
    // The player has beaten par: with nothing kept it is still theirs.
    expect(bestKeeping(finished({ 8: 100, 0: 110 }), 0, 'lower')?.value).toBe(100);
    expect(bestKeeping(finished({ 8: 100, 5: 95, 6: 105 }), 5, 'higher')?.value).toBe(105);
  });

  it('may be nothing', () => {
    const stuck: Fill<string> = { ...finished({ 8: null }, 8), finished: false };
    expect(bestKeeping(stuck, 8, 'lower')).toBeNull();
    expect(isSettled(stuck, 8, 'lower')).toBe(true);
    expect(nextQuestion(stuck, 'lower')).toBeNull();
  });

  it('is settled between two that come to the same', () => {
    const fill = finished({ 8: 100, 6: 90, 2: 90, 0: 80 });
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].filter((k) => !isSettled(fill, k, 'lower'))).toEqual([1, 7]);
  });
});

describe('the questions', () => {
  it('begin with the one the player is looking at', () => {
    expect(nextQuestion(finished({ 8: 100, 0: 80 }, 3), 'lower')).toBe(3);
    expect(nextQuestion({ ...finished({}, 5), count: 5, finished: false }, 'lower')).toBe(5);
    // Keeping nothing is par: while that is on its way, there is nothing else to ask.
    expect(nextQuestion(finished({ 8: 100 }, 0), 'lower')).toBeNull();
    expect(nextQuestion(finished({ 8: 100, 4: 90 }, 4), 'lower')).toBeNull();
    // An answer that something could still be added to is filled up first.
    expect(nextQuestion(finished({ 4: 90, 0: 80 }, 4), 'lower')).toBe(8);
  });

  it('halve what is open, and leave out what is known already', () => {
    const truth = [80, 80, 80, 91, 91, 91, 91, 91, 100];
    const { fill, questions } = solve(finished({ 8: 100, 0: 80 }), truth);
    expect(questions).toEqual([4, 2, 6, 3, 7]);
    expect(truth.map((_, k) => bestKeeping(fill, k, 'lower')?.value)).toEqual(truth);
    expect(costs(fill, 'lower')).toEqual([0, 0, 11, 0, 0, 0, 0, 9]);
    // An answer as good as par has nothing to ask about.
    expect(solve(finished({ 8: 80, 0: 80 }), truth).questions).toEqual([]);
  });

  it('end when the engine does not answer', () => {
    expect(nextQuestion({ ...finished({ 8: 100, 0: 80 }), failed: true }, 'lower')).toBeNull();
  });
});

describe('what each decision cost', () => {
  it('is never less than nothing, whatever the engine finds', () => {
    // With 5 kept it found less than with 6: what it found with 6 keeps 5 as well.
    const found = [80, 84, 83, 90, 90, 97, 92, 100, 100];
    const { fill } = solve(finished({ 8: 100, 0: 80 }), found);
    const list = costs(fill, 'lower') as number[];
    expect(Math.min(...list)).toBe(0);
    expect(list.reduce((sum, cost) => sum + cost, 0)).toBe(100 - 80);
  });

  it('is unknown next to a question that is open', () => {
    expect(costs(finished({ 8: 100, 7: 90, 0: 80 }), 'lower')).toEqual([null, null, null, null, null, null, null, 10]);
    expect(costliest(costs(finished({ 8: 100, 7: 90, 0: 80 }), 'lower'))).toBeNull();
  });

  it('counts the other way round where more is better', () => {
    const { fill } = solve(finished({ 8: 10, 0: 30 }), [30, 30, 30, 25, 25, 25, 25, 25, 10], 'higher');
    expect(costs(fill, 'higher')).toEqual([0, 0, 5, 0, 0, 0, 0, 15]);
    expect(costliest(costs(fill, 'higher'))).toEqual({ decision: 8, cost: 15 });
  });

  it('names the first of the costliest, or none', () => {
    expect(costliest([0, 7, 3, 7])).toEqual({ decision: 2, cost: 7 });
    expect(costliest([0, 0])).toBeNull();
    expect(costliest([5, null])).toBeNull();
  });
});
