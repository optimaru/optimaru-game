import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BEST_KNOWN_TABLE_URL,
  CHECKER_URL,
  CONVENTIONS_URL,
  MIRROR_COMMIT,
  XTW_DOCUMENT_URL,
  catalog,
  catalogSet,
  catalogSets,
  findInstance,
  identify,
  instanceLinks,
  setArchiveUrl,
} from './catalog.ts';
import type { CatalogEntry } from './catalog.ts';

const find = (name: string): CatalogEntry => {
  const entry = findInstance(name);
  if (entry === null) throw new Error(`${name} is not in the catalogue`);
  return entry;
};

describe('the catalogue', () => {
  it('holds the three sets with every instance once', () => {
    expect(catalogSets.map((set) => [set.id, set.title, set.instances.length])).toEqual([
      ['xtw', 'XTW', 100],
      ['solomon', 'Solomon', 56],
      ['homberger', 'Gehring & Homberger', 300],
    ]);
    expect(catalog.length).toBe(456);
    for (const key of ['name', 'cvrplibId', 'fingerprint'] as const) {
      expect(new Set(catalog.map((entry) => entry[key])).size).toBe(456);
    }
    for (const entry of catalog) {
      expect(catalogSet(entry.set).instances).toContain(entry);
      expect(entry.fingerprint).toMatch(/^[0-9a-f]{16}$/);
      expect(Number.isInteger(entry.cvrplibId)).toBe(true);
    }
  });

  it('has the sizes the names say', () => {
    for (const { set, name, customers } of catalog) {
      if (set === 'xtw') {
        // XTW counts nodes in its names, the depot included.
        expect(Number(/^XTW-n(\d+)$/.exec(name)?.[1])).toBe(customers + 1);
        expect(customers).toBeGreaterThanOrEqual(100);
        expect(customers).toBeLessThanOrEqual(1000);
      } else if (set === 'solomon') {
        expect(name).toMatch(/^(C|R|RC)[12]\d\d$/);
        expect(customers).toBe(100);
      } else {
        // C1_2_1: class C1, two hundred customers, the first of ten.
        expect(Number(/^(?:C|R|RC)[12]_(10|2|4|6|8)_(?:10|[1-9])$/.exec(name)?.[1]) * 100).toBe(customers);
      }
    }
  });

  it('finds an instance by name in any letter case', () => {
    expect(find('XTW-n101').set).toBe('xtw');
    expect(find(' c101 ').name).toBe('C101');
    expect(find('rc2_10_10')).toMatchObject({ name: 'RC2_10_10', set: 'homberger', customers: 1000 });
    expect(findInstance('C110')).toBeNull();
    expect(findInstance('')).toBeNull();
    expect(findInstance('constructor')).toBeNull();
  });

  it('tells the owner of a file’s data from a namesake', () => {
    const c101 = find('C101');
    expect(identify(c101.fingerprint, 'whatever')).toEqual({ entry: c101, nameOnly: null });
    expect(identify('0000000000000000', 'c101')).toEqual({ entry: null, nameOnly: c101 });
    expect(identify('0000000000000000', 'mine')).toEqual({ entry: null, nameOnly: null });
  });
});

describe('where things are', () => {
  it('reads Solomon and Gehring & Homberger from one pinned commit of the mirror', () => {
    expect(MIRROR_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    const path = (name: string): string => {
      const { mirror, local } = instanceLinks(find(name));
      if (mirror === null) throw new Error(`${name} has no mirror`);
      expect(local).toBeNull();
      const raw = new URL(mirror.raw);
      const cdn = new URL(mirror.cdn);
      expect([raw.protocol, cdn.protocol]).toEqual(['https:', 'https:']);
      const [, , , commit, ...rest] = raw.pathname.split('/');
      expect(commit).toBe(MIRROR_COMMIT);
      expect(cdn.pathname).toContain(`@${MIRROR_COMMIT}/${rest.join('/')}`);
      return rest.join('/');
    };
    expect(path('C101')).toBe('VRPTW/Solomon/C101.vrp');
    expect(path('C1_2_1')).toBe('VRPTW/GH200/C1_2_1.vrp');
    expect(path('RC2_8_10')).toBe('VRPTW/GH800/RC2_8_10.vrp');
    expect(path('R1_10_3')).toBe('VRPTW/R1_10_3.vrp');
  });

  it('reads XTW from the visitor or from the local folder: it is on no mirror', () => {
    expect(instanceLinks(find('XTW-n101'))).toMatchObject({ mirror: null, local: 'instances/xtw/XTW-n101.vrp' });
  });

  it('links to the publisher’s pages of an instance and of a set', () => {
    const entry = find('XTW-n101');
    const links = instanceLinks(entry);
    const base = 'https://galgos.inf.puc-rio.br/cvrplib/en';
    expect(links).toMatchObject({
      download: `${base}/download/instance/${entry.cvrplibId}`,
      bestKnownFile: `${base}/download/bks/${entry.cvrplibId}`,
      history: `${base}/bounds/${entry.cvrplibId}`,
      plot: `${base}/plot/${entry.cvrplibId}`,
    });
    expect(setArchiveUrl('xtw')).toBe(`${base}/download/instance-set/24`);
    for (const url of [BEST_KNOWN_TABLE_URL, CHECKER_URL, CONVENTIONS_URL, XTW_DOCUMENT_URL]) {
      expect(new URL(url).host).toBe('galgos.inf.puc-rio.br');
    }
  });
});

describe('catalog.json', () => {
  it('holds names, numbers and fingerprints, and nothing else', () => {
    const raw = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8')) as Record<
      string,
      unknown[][]
    >;
    expect(Object.keys(raw)).toEqual(['xtw', 'solomon', 'homberger']);
    for (const row of Object.values(raw).flat()) {
      expect(row.map((value) => typeof value)).toEqual(['string', 'number', 'number', 'string']);
    }
  });
});
