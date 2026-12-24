// What the result card says, for every way an attempt can end. Rendered to a string: no browser needed.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { locales } from '@/i18n';
import type { PlayResult } from '@/lib/result';
import type { Par, RematchState } from '@/lib/session';
import type { ResultCardProps } from './ResultCard';
import ResultCard, { headline } from './ResultCard';

const engine = { steps: 20_000, stepLimit: 20_000, elapsedMs: 38, limitedByTime: false, version: '0.20.0' };
const behind: PlayResult = {
  outcome: 'behind',
  value: 4620,
  par: 4200,
  gap: 0.1,
  rank: 2,
  first: { value: 5040, gap: 0.2, rank: 1, timeMs: 30_000 },
  edits: 4,
  timeMs: 72_000,
  engine,
};
const tie: PlayResult = { ...behind, outcome: 'tie', value: 4200, gap: 0, rank: 5 };
const beat: PlayResult = { ...behind, outcome: 'beat', value: 4158, gap: -0.01, rank: 5 };
const unfinished: PlayResult = {
  ...behind,
  outcome: 'unfinished',
  value: null,
  gap: null,
  rank: 0,
  first: null,
  edits: 0,
};
const solo: PlayResult = { ...behind, outcome: 'solo', par: null, gap: null, rank: 0, engine: null };
/** An answer that optimaru filled in, better than the player's own of 504.0 km. */
const joint: PlayResult = { ...behind, outcome: 'joint', value: 4200, gap: 0, rank: 0, edits: 1, asked: 2 };

const second = (value: number): RematchState<unknown> => ({
  status: 'ready',
  par: { value, engine: { ...engine, steps: 200_000 } } as Par<unknown>,
});

/** The card's text, the way it reads: tags gone, spaces single. */
function read(change: Partial<ResultCardProps> = {}): string {
  const html = renderToStaticMarkup(
    createElement(ResultCard, {
      lang: 'en',
      result: behind,
      format: (value: number) => `${(value / 10).toFixed(1)} km`,
      better: 'lower',
      measure: 'Loop length',
      shareText: 'what is shared',
      makePicture: () => Promise.reject(new Error('not here')),
      practice: false,
      note: null,
      streak: 0,
      vs: null,
      found: { step: 1_720, elapsedMs: 4.2 },
      rematch: { status: 'idle' },
      rematchSteps: 200_000,
      onRematch: () => {},
      onAgain: () => {},
      onWhere: null,
      whereOpen: false,
      ...change,
    })
  );
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ');
}

describe('the result card', () => {
  it('tells the way from the first try to the answer, beside optimaru\u2019s', () => {
    const text = read();
    expect(text).toContain('Within 10%');
    expect(text).toContain('10.0% behind optimaru');
    expect(text).toContain('First try 504.0 km +20.0%');
    expect(text).toContain('After 4 fixes 462.0 km +10.0%');
    expect(text).toContain('optimaru 420.0 km');
    expect(text).toContain('You 1:12 optimaru 38 ms');
    expect(text).toContain('optimaru tried 20,000 changes in 38 ms on this device, about 1,900 times faster than you.');
    expect(text).toContain(
      'optimaru 0.20.0 \u00b7 seed 0 \u00b7 20,000 steps \u00b7 answer found at step 1,720, after 4.2 ms'
    );
    expect(text).not.toContain('Rematch');
  });

  it('has one row for a first try that was not improved', () => {
    const text = read({ result: { ...behind, first: { ...behind.first!, value: 4620, gap: 0.1 } } });
    expect(text).toContain('First try 462.0 km +10.0%');
    expect(text).not.toContain('After');
  });

  it('celebrates a tie and a win for what they are', () => {
    expect(read({ result: tie })).toContain('You tied optimaru.');
    const text = read({ result: beat });
    expect(text).toContain("You beat optimaru's answer.");
    expect(text).toContain('The engine gives no proof that its answer is the best, and here it was not.');
    expect(text).toContain('Rematch: give optimaru 200,000 steps');
  });

  it('tells how the rematch went, whoever is ahead then', () => {
    const line = (rematch: RematchState<unknown>) => read({ result: beat, rematch });
    expect(
      line({ status: 'running', stepLimit: 200_000, best: { value: 4180, step: 31_000, elapsedMs: 50 } })
    ).toContain('optimaru is searching again, now with 200,000 steps\u2026 Best so far: 418.0 km at step 31,000.');
    expect(line(second(4_000))).toContain('With 200,000 steps optimaru found 400.0 km, 3.8% better than yours.');
    expect(line(second(4_158))).toContain('found 415.8 km, the same as yours.');
    expect(line(second(4_200))).toContain(
      'Even with 200,000 steps optimaru found 420.0 km. You are still 1.0% better.'
    );
    expect(line({ status: 'failed' })).toContain('The rematch could not run on this device.');
    // Who is ahead follows the way the game counts.
    expect(read({ result: beat, rematch: second(4_200), better: 'higher' })).toContain('better than yours');
  });

  it('says whose answer it is when optimaru filled in a part of it', () => {
    const text = read({ result: joint, vs: 4_300 });
    expect(text).toContain('Finished together with optimaru.');
    expect(text).toContain('so it has no rank');
    // What the player did alone stands beside it, whatever its number was.
    expect(text).toContain('First try 504.0 km +20.0%');
    expect(text).toContain('Together 420.0 km 0.0%');
    expect(text).not.toMatch(/tied|beat|times faster|After|did better/);
    expect(read({ result: { ...joint, first: null } })).not.toContain('First try');
  });

  it('counts how often optimaru was asked on the way', () => {
    const line = (asked: number, lang: 'en' | 'ko' = 'en') => read({ lang, result: { ...behind, asked } });
    expect(line(1)).toContain('You asked optimaru once on the way.');
    expect(line(2)).toContain('You asked optimaru twice on the way.');
    expect(line(7)).toContain('You asked optimaru 7 times on the way.');
    expect(line(2, 'ko')).toContain('2번');
    expect(read()).not.toContain('asked');
  });

  it('leads to where the gap opened, where there is something to look for', () => {
    expect(read({ onWhere: () => {} })).toContain('Where did the gap open?');
    expect(read()).not.toContain('Where did the gap open?');
  });

  it('claims no comparison where there is none', () => {
    const looked = read({ result: unfinished });
    expect(looked).toContain("You looked at optimaru's answer.");
    expect(looked).not.toMatch(/times faster|behind|First try/);
    const alone = read({ result: solo, found: null });
    expect(alone).toContain('Your answer is in.');
    expect(alone).toContain('462.0 km');
    expect(alone).toContain('optimaru could not start on this device');
    expect(alone).not.toMatch(/tried|behind|0\.20\.0/);
  });

  it('says what it was when par is the best of several solves', () => {
    const several = { ...engine, steps: 100_000, stepLimit: 100_000, elapsedMs: 190, solves: 5, seed: 3 };
    const result = { ...behind, engine: several };
    const text = read({ result });
    expect(text).toContain('optimaru tried 100,000 changes in 190 ms on this device, about 380 times faster than you.');
    expect(text).toContain(
      'It solved the board 5 times, each time with other random choices, and kept the best answer.'
    );
    expect(text).toContain(
      'optimaru 0.20.0 \u00b7 seeds 0 to 4 \u00b7 20,000 steps each \u00b7 answer found from seed 3 at step 1,720, after 4.2 ms'
    );
    // A step of one of them would say nothing about the others.
    const rematch: RematchState<unknown> = {
      status: 'running',
      stepLimit: 1_000_000,
      best: { value: 4180, step: 31_000, elapsedMs: 50 },
    };
    const running = read({ result: { ...beat, engine: several }, rematch });
    expect(running).toContain('now with 1,000,000 steps\u2026 Best so far: 418.0 km.');
    expect(read({ result, lang: 'ko' })).toContain('시드 0~4 \u00b7 각 20,000단계');
  });

  it('says when the time limit stopped the engine', () => {
    const result = { ...behind, engine: { ...engine, steps: 7_000, elapsedMs: 20_000, limitedByTime: true } };
    expect(read({ result })).toContain('the time limit stopped optimaru after 7,000 of 20,000 changes (20.0 s)');
  });

  it('has a place for the friend, the streak and the practice', () => {
    expect(read({ vs: 4_700 })).toContain('Your friend: 470.0 km \u00b7 you did better');
    expect(read({ vs: 4_620 })).toContain('the same as yours');
    expect(read({ vs: 4_300 })).toContain('your friend did better');
    expect(read({ result: unfinished, vs: 4_300 })).toContain('Your friend: 430.0 km');
    expect(read({ streak: 1 })).toContain('1-day streak');
    expect(read({ streak: 12 })).toContain('12-day streak');
    expect(read({ streak: 12, practice: true })).not.toContain('streak');
    expect(read({ practice: true })).toContain('Practice: this attempt is not recorded.');
  });

  it('is whole in every language and for every outcome', () => {
    for (const lang of locales) {
      for (const result of [behind, tie, beat, joint, unfinished, solo]) {
        for (const rematch of [{ status: 'idle' }, second(4_000), second(4_300), { status: 'failed' }] as const) {
          const text = read({ lang, result, rematch, streak: 2, vs: 4_300, note: 'note' });
          expect(text).toContain(headline(lang, result));
          expect(text).not.toMatch(/undefined|null|NaN|\[object|Optimaru/);
          // An answer of the engine is never called the best there is.
          expect(text).not.toMatch(/optimal|the optimum|\ucd5c\uc801/i);
        }
      }
    }
  });
});
