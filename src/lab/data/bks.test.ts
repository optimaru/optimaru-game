import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseInstance } from '../instance.ts';
import { rulesForSet, tenthsRules, xtwRules } from '../rules.ts';
import { randomSample, writeXtw } from '../testing/samples.ts';
import { bestKnown, bestKnownFor, bksSnapshot, setActivity } from './bks.ts';
import { BEST_KNOWN_TABLE_URL, catalog, catalogSets, findInstance } from './catalog.ts';

const UTC = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;

describe('the best-known snapshot', () => {
  it('says when it was taken and where from', () => {
    expect(bksSnapshot.fetched).toMatch(UTC);
    expect(bksSnapshot.source).toBe(BEST_KNOWN_TABLE_URL);
    expect(bksSnapshot.xtwReleased).toMatch(UTC);
    expect(bksSnapshot.xtwReleased < bksSnapshot.fetched).toBe(true);
  });

  it('has a sound value for every instance', () => {
    for (const entry of catalog) {
      const best = bestKnown(entry);
      if (best === null) throw new Error(`${entry.name} has no best-known value`);
      expect(bestKnown(entry.name.toLowerCase())).toEqual(best);
      expect(best.feasible).toBe(true);
      expect(Number.isInteger(best.routes) && best.routes >= 1 && best.routes <= entry.customers).toBe(true);
      expect(Number.isInteger(best.distance) && best.distance > 0).toBe(true);
      expect(typeof best.optimal).toBe('boolean');
      if (entry.set === 'xtw') {
        expect(Number.isInteger(best.improvements) && (best.improvements as number) >= 0).toBe(true);
        expect(best.since).toMatch(UTC);
        const since = best.since as string;
        expect(since >= bksSnapshot.xtwReleased && since <= bksSnapshot.fetched).toBe(true);
      } else {
        expect([best.improvements, best.since]).toEqual([null, null]);
      }
    }
  });

  it('is numbers and dates: it has no place for a name, and holds no instance the catalogue does not', () => {
    const raw = JSON.parse(readFileSync(new URL('./bks.json', import.meta.url), 'utf8')) as Record<string, unknown>;
    expect(Object.keys(raw)).toEqual(['fetched', 'source', 'xtwReleased', 'xtw', 'solomon', 'homberger', 'xtwHistory']);
    for (const block of ['xtw', 'solomon', 'homberger', 'xtwHistory'] as const) {
      const set = block === 'xtwHistory' ? 'xtw' : block;
      const rows = raw[block] as Record<string, Record<string, unknown>>;
      expect(Object.keys(rows)).toEqual(catalog.filter((entry) => entry.set === set).map((entry) => entry.name));
      for (const row of Object.values(rows)) {
        expect(Object.keys(row)).toEqual(
          block === 'xtwHistory' ? ['improvements', 'since'] : ['routes', 'distance', 'optimal']
        );
      }
    }
  });

  it('answers null for what it does not know', () => {
    expect(bestKnown('XTW-n100')).toBeNull();
    expect(bestKnown('')).toBeNull();
  });

  it('counts what the page tells about a set', () => {
    for (const set of catalogSets) {
      const activity = setActivity(set.id);
      const values = set.instances.map((entry) => bestKnown(entry));
      expect(activity.instances).toBe(set.instances.length);
      expect(activity.provenOptimal).toBe(values.filter((best) => best?.optimal).length);
      expect(activity.improvements).toBe(values.reduce((sum, best) => sum + (best?.improvements ?? 0), 0));
      expect(activity.improved).toBe(values.filter((best) => (best?.improvements ?? 0) > 0).length);
      const moved = values.filter((best) => (best?.improvements ?? 0) > 0).map((best) => best?.since as string);
      expect(activity.latest).toBe(moved.length === 0 ? null : moved.sort()[moved.length - 1]);
    }
    expect(setActivity('solomon')).toMatchObject({ improved: 0, improvements: 0, latest: null });
  });
});

describe('the best-known result an answer may be compared with', () => {
  it('is there for a published instance under its set’s rules only', () => {
    for (const name of ['XTW-n101', 'C101', 'C1_2_1']) {
      const entry = findInstance(name);
      if (entry === null) throw new Error(name);
      const own = rulesForSet(entry.set);
      const other = own === xtwRules ? tenthsRules : xtwRules;
      expect(bestKnownFor({ set: entry.set, name }, own)).toEqual(bestKnown(entry));
      expect(bestKnownFor({ set: entry.set, name }, other)).toBeNull();
    }
  });

  it('is absent for a file that only carries a published name', () => {
    const sample = randomSample('namesake', 20);
    const instance = parseInstance(writeXtw({ ...sample, name: 'XTW-n101' }));
    expect(instance.warnings.map((warning) => warning.code)).toEqual(['catalog-name-mismatch']);
    expect(bestKnownFor(instance, xtwRules)).toBeNull();
  });
});
