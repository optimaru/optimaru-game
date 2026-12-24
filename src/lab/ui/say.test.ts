import { describe, expect, it } from 'vitest';
import { bestKnown, bestKnownFor, catalog, findInstance, tenthsRules, xtwRules } from '@/lab';
import type { BestKnown, CatalogEntry, Outcome } from '@/lab';
import type { Answer, AnswerSource } from './session';
import { answerLine, dateText, gapText, limitText, momentText, outcomeText } from './say';
import { percentText, progressText, standingOf } from './say';

const best = (over: Partial<BestKnown> = {}): BestKnown => ({
  ...(bestKnown(findInstance('XTW-n101') as CatalogEntry) as BestKnown),
  routes: 9,
  distance: 14_427,
  ...over,
});
const engine: AnswerSource = { kind: 'engine', limitMs: 10_000, seed: 1 };
const standing = (
  outcome: Outcome,
  against: { best?: BestKnown | null; baseline?: Outcome | null },
  lang: 'en' | 'ko' = 'en',
  valid = true,
  source: AnswerSource = engine
) => standingOf(xtwRules, { outcome, valid, source }, { best: null, baseline: null, ...against }, lang);

describe('figures', () => {
  it('an outcome names its routes and its distance', () => {
    expect(outcomeText(xtwRules, { routes: 13, distance: 17_926 }, 'en')).toBe('13 routes, 17,926');
    expect(outcomeText(xtwRules, { routes: 1, distance: 9 }, 'en')).toBe('1 route, 9');
    expect(outcomeText(tenthsRules, { routes: 20, distance: 16_377 }, 'ko')).toBe('경로 20개, 1,637.7');
  });

  it('a share has two decimals where a hundredth is a result', () => {
    expect(percentText(0.023, 'en')).toBe('2.30%');
    expect(percentText(-0.00004, 'en')).toBe('<0.01%');
    expect(percentText(0.0999, 'en')).toBe('9.99%');
    expect(percentText(0.09997, 'en')).toBe('10.0%');
    expect(percentText(0, 'en')).toBe('0%');
    expect(gapText(0.0052, 'en')).toBe('+0.52%');
    expect(gapText(-0.0002, 'en')).toBe('\u22120.02%');
    expect(gapText(0, 'en')).toBe('0%');
  });

  it('times are written the way they are chosen', () => {
    expect([1_000, 10_000, 60_000, 300_000].map((ms) => limitText(ms, 'en'))).toEqual(['1 s', '10 s', '60 s', '5 min']);
    expect(limitText(300_000, 'ko')).toBe('5분');
    expect(momentText(0, 'en')).toBe('0.00 s');
    expect(momentText(1, 'en')).toBe('<0.01 s');
    expect(momentText(421, 'en')).toBe('0.42 s');
    expect(momentText(9_996, 'en')).toBe('10.0 s');
    expect(momentText(12_340, 'ko')).toBe('12.3초');
    // A day of the snapshot is a day in UTC, wherever the visitor is.
    expect(dateText('2026-12-23T23:59:00Z', 'en')).toBe('December\u00a023,\u00a02026');
    expect(dateText('2026-12-23T00:01:00Z', 'ko')).toBe('2026년\u00a012월\u00a023일');
  });
});

describe('how an answer stands', () => {
  it('fewer routes come first: no percentage mixes the two', () => {
    expect(standing({ routes: 11, distance: 14_000 }, { best: best() })).toEqual({
      tone: 'behind',
      text: '2 routes more than the best known',
    });
    expect(standing({ routes: 10, distance: 14_000 }, { best: best() }).text).toBe('1 route more than the best known');
    expect(standing({ routes: 9, distance: 15_000 }, { best: best() }).text).toBe('3.97% behind the best known');
    for (const lang of ['en', 'ko'] as const) {
      expect(standing({ routes: 11, distance: 14_000 }, { best: best() }, lang).text).not.toContain('%');
    }
  });

  it('a better answer is better than the snapshot, and nothing more', () => {
    for (const lang of ['en', 'ko'] as const) {
      const { tone, text } = standing({ routes: 9, distance: 14_000 }, { best: best({ optimal: false }) }, lang);
      expect(tone).toBe('good');
      expect(text).toMatch(/snapshot|스냅샷/);
      expect(text).not.toMatch(/record|optimal|기록|최적/);
    }
    // Nothing is better than a proven optimum: that is a mistake somewhere, and no success.
    const { tone, text } = standing({ routes: 9, distance: 14_000 }, { best: best({ optimal: true }) });
    expect(tone).not.toBe('good');
    expect(text).toBe('below a value that is marked as proven optimal');
  });

  it('the word optimal is said of a value that is marked so, and of no other', () => {
    const same = { routes: 9, distance: 14_427 };
    expect(standing(same, { best: best({ optimal: true }) }).text).toContain('marked as proven optimal');
    expect(standing(same, { best: best({ optimal: false }) }).text).toBe('equals the best known');
  });

  it('an answer that breaks a rule is compared with nothing', () => {
    const { tone, text } = standing({ routes: 5, distance: 1 }, { best: best() }, 'en', false);
    expect(tone).toBe('broken');
    expect(text).toBe('breaks a rule, so it has no rank');
  });

  it('without a best known value the simple baseline is the measure', () => {
    const baseline = { routes: 16, distance: 26_427 };
    expect(standing({ routes: 13, distance: 17_926 }, { baseline }).text).toBe('3 routes fewer than a simple baseline');
    expect(standing({ routes: 17, distance: 17_926 }, { baseline })).toEqual({
      tone: 'behind',
      text: '1 route more than a simple baseline',
    });
    expect(standing({ routes: 16, distance: 25_000 }, { baseline }).text).toBe('5.40% shorter than a simple baseline');
    expect(standing(baseline, { baseline }).text).toBe('the same as the simple baseline');
    expect(standing(baseline, { baseline }, 'en', true, { kind: 'baseline' }).text).toBe('a simple baseline');
    // Nothing to compare with: nothing is said.
    expect(standing({ routes: 3, distance: 269 }, {}).text).toBe('');
  });

  it('a run that started from an answer says what it made of it', () => {
    const answer = (over: Partial<Answer>) => ({ number: 1, startedFrom: null, state: 'done', valid: true, ...over });
    const first = answer({ outcome: { routes: 13, distance: 18_500 } }) as Answer;
    const made = (routes: number, distance: number, over: Partial<Answer> = {}, lang: 'en' | 'ko' = 'en') => {
      const run = answer({ number: 2, startedFrom: 1, outcome: { routes, distance }, ...over }) as Answer;
      return progressText(xtwRules, run, [first, run], lang);
    };
    expect(made(13, 18_500)).toBe('no better than #1');
    expect(made(13, 18_423)).toBe('0.42% shorter than #1');
    expect(made(12, 19_000)).toBe('1 route fewer than #1');
    // A program may end behind what it was given.
    expect(made(13, 18_600)).toBe('0.54% longer than #1');
    expect(made(15, 18_000)).toBe('2 routes more than #1');
    expect(made(12, 19_000, {}, 'ko')).toBe('#1보다 경로 1개 적음');
    expect(made(13, 18_500, {}, 'ko')).toBe('#1보다 나아지지 않음');
    // The numbers it starts with are no result yet.
    expect(made(13, 18_500, { state: 'running' })).toBe('from #1');
    expect(made(13, 18_500, { startedFrom: null })).toBeNull();
    expect(made(13, 18_500, { startedFrom: 7 })).toBeNull();
    expect(made(13, 18_400, { valid: false })).toBeNull();
  });

  it('the best known value of every instance stands as equal to itself, in both languages', () => {
    for (const entry of catalog) {
      const known = bestKnown(entry) as BestKnown;
      const rules = entry.set === 'xtw' ? xtwRules : tenthsRules;
      for (const lang of ['en', 'ko'] as const) {
        const { tone } = standingOf(
          rules,
          { outcome: known, valid: true, source: engine },
          { best: known, baseline: null },
          lang
        );
        expect(tone).toBe('good');
      }
    }
    expect(bestKnownFor({ set: null } as never, xtwRules)).toBeNull();
  });

  it('a menu line has the number, the maker and the numbers', () => {
    const answer = { number: 3, source: engine, outcome: { routes: 13, distance: 17_926 } } as never;
    expect(answerLine(xtwRules, answer, 'en')).toBe('#3 optimaru: 13 routes, 17,926');
  });
});
