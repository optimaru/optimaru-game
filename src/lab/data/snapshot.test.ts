import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diffSnapshots, readSnapshot, serializeCatalog, serializeSnapshot, setOfTableName } from './snapshot.ts';
import type { CatalogRow, Snapshot } from './snapshot.ts';

const committed = (name: string): string => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

const sample: Snapshot = {
  fetched: '2026-12-24T00:00:00Z',
  source: 'https://example.org/table',
  xtwReleased: '2026-11-02T00:00:00Z',
  xtw: {
    A: { routes: 9, distance: 14427, optimal: false, improvements: 3, since: '2026-12-01T10:00:00Z' },
    B: { routes: 4, distance: 900, optimal: true, improvements: 0, since: '2026-11-02T00:00:00Z' },
  },
  solomon: { C: { routes: 10, distance: 8273, optimal: true } },
  homberger: { D: { routes: 20, distance: 27042, optimal: false } },
};

describe('bks.json', () => {
  it('is written with one instance per line and read back as it was', () => {
    const text = serializeSnapshot(sample);
    expect(text.split('\n')).toContain('    "A": { "routes": 9, "distance": 14427, "optimal": false },');
    expect(text.split('\n')).toContain('    "B": { "improvements": 0, "since": "2026-11-02T00:00:00Z" }');
    expect(readSnapshot(JSON.parse(text))).toEqual(sample);
    expect(text.endsWith('}\n')).toBe(true);
  });

  it('is committed exactly as the script writes it, so a refresh shows only what changed', () => {
    const text = committed('bks.json');
    expect(serializeSnapshot(readSnapshot(JSON.parse(text)))).toBe(text);
  });

  it('can be missing: the script then starts from nothing', () => {
    const empty = { fetched: '', source: '', xtwReleased: '', xtw: {}, solomon: {}, homberger: {} };
    expect(readSnapshot({})).toEqual(empty);
    expect(readSnapshot(null)).toEqual(empty);
  });
});

describe('the difference of two snapshots', () => {
  it('is empty for the same values, whenever they were fetched', () => {
    expect(diffSnapshots(sample, { ...structuredClone(sample), fetched: '2027-01-01T00:00:00Z' })).toEqual([]);
  });

  it('names what changed, what is new and what is gone', () => {
    const after = structuredClone(sample);
    after.xtw.A = { ...after.xtw.A, distance: 14400, improvements: 4, since: '2026-12-24T08:00:00Z' };
    after.solomon = { E: { routes: 3, distance: 5, optimal: false } };
    after.homberger.D.optimal = true;
    expect(diffSnapshots(sample, after)).toEqual([
      { set: 'xtw', name: 'A', before: sample.xtw.A, after: after.xtw.A },
      { set: 'solomon', name: 'E', before: null, after: after.solomon.E },
      { set: 'solomon', name: 'C', before: sample.solomon.C, after: null },
      { set: 'homberger', name: 'D', before: sample.homberger.D, after: after.homberger.D },
    ]);
  });

  it('sees an improvement count that changed while the value did not', () => {
    const after = structuredClone(sample);
    after.xtw.B.improvements = 1;
    expect(diffSnapshots(sample, after).map((change) => change.name)).toEqual(['B']);
  });
});

describe('catalog.json', () => {
  it('is committed exactly as the script writes it', () => {
    const text = committed('catalog.json');
    expect(serializeCatalog(JSON.parse(text) as Record<'xtw' | 'solomon' | 'homberger', CatalogRow[]>)).toBe(text);
  });
});

it('knows the three sets by the names the table gives them', () => {
  expect(['XTW', 'Solomon', ' homberger '].map(setOfTableName)).toEqual(['xtw', 'solomon', 'homberger']);
  expect(setOfTableName('XLTW')).toBeNull();
});
