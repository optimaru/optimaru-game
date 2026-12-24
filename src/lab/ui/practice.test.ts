import { describe, expect, it } from 'vitest';
import { baseline, buildProblem, check, parseInstance, xtwRules } from '@/lab';
import {
  PRACTICE_SEEDS,
  PRACTICE_SIZES,
  firstPractice,
  nextPractice,
  practiceFile,
  practiceInstance,
  practiceName,
  readPracticeName,
} from './practice';

describe('the practice instances', () => {
  // Pinned: a link to practice-100-1 opens the same instance for everybody. These change only on purpose, together
  // with the version in the generator's seed.
  it.each([
    [25, 1, '96d44358a71509d6'],
    [100, 1, 'd49fd35062eebbbc'],
    [100, 2, '84df0b35d5b002b4'],
    [200, 1, 'e50015d1c17c6a3c'],
    [400, 1, '935b72366eded74b'],
  ] as const)('practice-%i-%i is always the same', (size, seed, fingerprint) => {
    expect(practiceInstance({ size, seed }).fingerprint).toBe(fingerprint);
  });

  it.each(PRACTICE_SIZES)('%i customers: every seed gives an instance that can be solved', (size) => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const instance = practiceInstance({ size, seed });
      expect(instance.n).toBe(size);
      expect(instance.name).toBe(`practice-${size}-${seed}`);
      expect(instance.set).toBeNull();
      expect(instance.vehicles).toBeNull();
      expect(instance.warnings).toEqual([]);
      const routes = baseline(buildProblem(instance, xtwRules));
      expect(check(instance, xtwRules, routes).violations).toEqual([]);
      seen.add(instance.fingerprint);
    }
    expect(seen.size).toBe(40);
  });

  it('no two places are the same and all of them lie on the field', () => {
    for (const size of PRACTICE_SIZES) {
      const { x, y } = practiceInstance({ size, seed: 7 });
      expect(new Set(x.map((each, i) => `${each},${y[i]}`)).size).toBe(size + 1);
      expect(Math.min(...x, ...y)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...x, ...y)).toBeLessThanOrEqual(1000);
    }
  });

  it('is a file anybody can read: what is downloaded is what the page runs on', () => {
    const text = practiceFile(firstPractice);
    expect(text.split('\n').slice(0, 9)).toEqual([
      'NAME : practice-100-1',
      'COMMENT : "Practice instance of optimaru play, made from seed 1"',
      'TYPE : VRPTW',
      'DIMENSION : 101',
      'EDGE_WEIGHT_TYPE : EUC_2D',
      'CAPACITY : 593',
      'NODE_COORD_SECTION',
      expect.stringMatching(/^1 +\d+ +\d+$/),
      expect.stringMatching(/^2 +\d+ +\d+$/),
    ]);
    expect(text.endsWith('DEPOT_SECTION\n1\n-1\nEOF\n')).toBe(true);
    expect(parseInstance(text)).toEqual(practiceInstance(firstPractice));
  });

  it('is called by its size and its seed', () => {
    expect(practiceName({ size: 200, seed: 31 })).toBe('practice-200-31');
    expect(readPracticeName('practice-200-31')).toEqual({ size: 200, seed: 31 });
    expect(readPracticeName(' Practice-25-1 ')).toEqual({ size: 25, seed: 1 });
    for (const name of [
      'practice-30-1',
      'practice-100-0',
      'practice-100-01',
      'practice-100-10000',
      'practice',
      'R101',
    ]) {
      expect(readPracticeName(name)).toBeNull();
    }
    expect(nextPractice({ size: 25, seed: 1 })).toEqual({ size: 25, seed: 2 });
    expect(nextPractice({ size: 25, seed: PRACTICE_SEEDS })).toEqual({ size: 25, seed: 1 });
  });
});
