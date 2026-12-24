// What "Optimize from here" says, from the first press to the last bar. Rendered to a string: no browser needed.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Fill, Scored } from '@/lib/fill';
import type { FillPanelProps } from './FillPanel';
import FillPanel from './FillPanel';

const scored = (value: number): Scored<unknown> => ({ value, answer: value });
/** The answer on the board holds 4 decisions; the pairs are what is known, by the number of decisions kept. */
const fillOf = (known: [number, number | null][], change: Partial<Fill<unknown>> = {}): Fill<unknown> => ({
  base: 'mine',
  count: 4,
  finished: false,
  keep: 4,
  known: new Map(known.map(([kept, value]) => [kept, value === null ? null : scored(value)])),
  failed: false,
  ...change,
});

function html(fill: Fill<unknown>, change: Partial<FillPanelProps> = {}): string {
  return renderToStaticMarkup(
    createElement(FillPanel, {
      lang: 'en',
      fill,
      better: 'lower',
      format: (value: number) => `${(value / 10).toFixed(1)} km`,
      over: false,
      onKeep: () => {},
      onBack: () => {},
      onTake: () => {},
      ...change,
    })
  );
}
const read = (...args: Parameters<typeof html>): string =>
  html(...args)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
const takeIsOff = (markup: string): boolean =>
  /<button[^>]*data-testid="fill-take"[^>]*>/.exec(markup)?.[0].includes('disabled') ?? false;

describe('an answer that is not finished', () => {
  it('waits, then says what came out, and only then can it be taken', () => {
    expect(read(fillOf([]))).toContain('Deciding the rest');
    expect(takeIsOff(html(fillOf([])))).toBe(true);
    const found = fillOf([[4, 4200]]);
    expect(read(found)).toContain('With your 4 decisions kept, the best optimaru found is 420.0 km.');
    expect(read(found)).toContain('Back to my board');
    expect(takeIsOff(html(found))).toBe(false);
    const one = fillOf([[1, 4200]], { count: 1, keep: 1 });
    expect(read(one)).toContain('With your 1 decision kept');
    expect(read(found, { lang: 'ko' })).toContain('내가 정한 4개는 그대로 두고');
  });

  it('says so when there is no way on, and when the engine did not answer', () => {
    const none = fillOf([[4, null]]);
    expect(read(none)).toContain('optimaru couldn’t find a valid solution with your choices fixed');
    expect(takeIsOff(html(none))).toBe(true);
    const failed = fillOf([], { failed: true });
    expect(read(failed)).toContain('The engine didn’t respond.');
    expect(takeIsOff(html(failed))).toBe(true);
  });
});

describe('a finished answer', () => {
  /** Kept decisions 0 to 4: 400, 400, 430, 430, 450. The second one cost the most. */
  const all: [number, number][] = [
    [0, 4000],
    [1, 4000],
    [2, 4300],
    [3, 4300],
    [4, 4500],
  ];
  const at = (keep: number, known: [number, number | null][] = all) => fillOf(known, { finished: true, keep });

  it('is a range input that says in words where it stands and what that decision cost', () => {
    const markup = html(at(2));
    expect(markup).toMatch(/<input[^>]*type="range"[^>]*min="0"[^>]*max="4"[^>]*step="1"/);
    expect(markup).toContain('aria-valuetext="First 2 of my 4 decisions kept: 430.0 km. Decision 2: +30.0 km"');
    // Where a decision cost nothing there is nothing to add.
    expect(html(at(3))).toContain('aria-valuetext="First 3 of my 4 decisions kept: 430.0 km"');
    expect(html(at(4))).toContain('All 4 of my decisions kept: 450.0 km');
    expect(html(at(0))).toContain('Starting from scratch: 400.0 km');
    expect(html(at(2), { lang: 'ko' })).toContain('내 결정 4개 중 처음 2개를 그대로 두면 430.0 km');
  });

  it('has a bar for each decision and names the one that cost the most', () => {
    const markup = html(at(4));
    expect(markup.match(/class="fill-bar"/g)).toHaveLength(4);
    expect(markup.match(/data-state="cost"/g)).toHaveLength(2);
    expect(markup.match(/data-most/g)).toHaveLength(1);
    expect(read(at(4))).toContain('The largest gap came at decision 2: +30.0 km.');
    // A game that counts up loses points: the sign says so.
    const up = at(
      4,
      all.map(([kept, value]) => [kept, 9000 - value])
    );
    expect(read(up, { better: 'higher' })).toContain('at decision 2: \u221230.0 km.');
  });

  it('claims nothing before every bar is there, nor when none of them cost anything', () => {
    const open = at(4, [
      [0, 4000],
      [4, 4500],
    ]);
    expect(read(open)).toContain('Working out what each decision cost');
    expect(html(open)).not.toContain('data-most');
    const even = at(4, [
      [0, 4000],
      [4, 4000],
    ]);
    expect(read(even)).toContain('None of these decisions cost anything.');
    expect(read(at(3, [[4, 4500]]))).toContain('First 3 of my 4 decisions kept: \u2026');
  });

  it('can be taken with some decisions given back, but not as it was, and not after the end', () => {
    expect(takeIsOff(html(at(2)))).toBe(false);
    expect(takeIsOff(html(at(4)))).toBe(true);
    const over = html(at(2), { over: true });
    expect(over).not.toContain('fill-take');
    expect(over).toContain('Close');
  });
});
