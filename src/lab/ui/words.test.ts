import { describe, expect, it } from 'vitest';
import { words } from './words';

/** Every text of a language with the way to it; a function is called with something in every place. */
function texts(value: unknown, path = ''): [path: string, text: string][] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value === 'function') {
    const news = { since: 'A1', days: 'B2', times: 'C3', improved: 'D4', all: 'E5', latest: 'F6', proven: 'G7' };
    const given = path === '.xtwStory' ? [news] : path === '.stops' ? [2, 'A1'] : ['A1', 'B2', 'C3'];
    return [[path, (value as (...args: unknown[]) => string)(...given)]];
  }
  return Object.entries(value as object).flatMap(([key, inner]) => texts(inner, `${path}.${key}`));
}

const en = new Map(texts(words.en));
const ko = new Map(texts(words.ko));
/** The same in both languages: names, a sample of a file. */
const SAME = new Set(['.tabEngine', '.raceEngine', '.fileSample', '.racePassed']);

describe('the words of the Lab', () => {
  it('both languages say everything', () => {
    expect([...ko.keys()]).toEqual([...en.keys()]);
    for (const [path, text] of [...en, ...ko]) expect(text.trim(), path).not.toBe('');
  });

  it('Korean is Korean and English is English', () => {
    for (const [path, text] of en) expect(text, path).not.toMatch(/[가-힣]/);
    for (const [path, text] of ko) if (!SAME.has(path)) expect(text, path).toMatch(/[가-힣]/);
  });

  it('a value that goes into one goes into the other', () => {
    const values = (text: string) => [...new Set(text.match(/\b[A-G]\d\b/g) ?? [])].sort().join();
    // "once" stands for the number one in English only.
    for (const [path, text] of en) if (path !== '.stops') expect(values(ko.get(path) ?? ''), path).toBe(values(text));
  });

  it('plain words: no exclamation marks, no doubled particles, and no claims', () => {
    for (const [path, text] of [...en, ...ko]) {
      expect(text, path).not.toMatch(/!|을\(를\)|이\(가\)|은\(는\)|와\(과\)|undefined|\[object/);
      expect(text, path).not.toMatch(/\b(record|world|fastest|best solver)\b|신기록|세계/i);
      // Lowercase, also at the beginning of a sentence.
      expect(text, path).not.toMatch(/Optimaru|OPTIMARU/);
    }
  });

  it('says of the engine what was measured, with the time it had, and never folds routes into a percentage', () => {
    for (const { engineTruth } of [words.en, words.ko]) {
      for (const text of Object.values(engineTruth)) expect(text).toMatch(/(ten|one) seconds?|1?0?초/);
      expect(engineTruth.xtw).toMatch(/two routes|두 개/);
      expect(engineTruth.xtw).not.toContain('%');
    }
  });
});
