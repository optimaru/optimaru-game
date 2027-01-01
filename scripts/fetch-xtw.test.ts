// scripts/fetch-xtw.mjs without the network: a stand-in for CVRPLIB, and instances of our own under published names.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { fetchInstances } from './fetch-xtw.mjs';
import { catalogSet, instanceLinks } from '../src/lab/data/catalog.ts';
import type { CatalogEntry } from '../src/lab/data/catalog.ts';
import { parseInstance } from '../src/lab/instance.ts';
import { randomSample, writeXtw } from '../src/lab/testing/samples.ts';

const texts = new Map<string, string>();
/** Six entries of the catalogue whose published data are ours. */
const entries: CatalogEntry[] = catalogSet('xtw')
  .instances.slice(0, 6)
  .map((entry) => {
    const text = writeXtw({ ...randomSample(entry.name, 20), name: entry.name });
    texts.set(instanceLinks(entry).download, text);
    return { ...entry, fingerprint: parseInstance(text).fingerprint };
  });
const names = entries.map((entry) => entry.name);

const folders: string[] = [];
let directory = '';
let asked: string[] = [];
let down = false;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'lab-fetch-'));
  folders.push(directory);
  asked = [];
  down = false;
});
afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const get = async (url: string): Promise<{ text: string }> => {
  asked.push(url);
  if (down) throw new Error(`${url}: HTTP 503`);
  return { text: texts.get(url) ?? '' };
};

describe('fetching the XTW files', () => {
  it('downloads each one once, and nothing the second time', async () => {
    const first = await fetchInstances({ entries, directory, get });
    expect(first).toMatchObject({ fetched: names, present: [], failed: [], notTried: [] });
    expect(asked).toEqual(entries.map((entry) => instanceLinks(entry).download));
    expect(readdirSync(directory).sort()).toEqual(names.map((name) => `${name}.vrp`).sort());
    for (const entry of entries) {
      expect(readFileSync(path.join(directory, `${entry.name}.vrp`), 'utf8')).toBe(
        texts.get(instanceLinks(entry).download)
      );
    }

    asked = [];
    const second = await fetchInstances({ entries, directory, get });
    expect(second).toMatchObject({ fetched: [], present: names, failed: [], bytes: 0 });
    expect(asked).toEqual([]);
    expect((await fetchInstances({ entries, directory, get, force: true })).fetched).toEqual(names);
  });

  it('replaces a file that was cut short', async () => {
    const [entry] = entries;
    const file = path.join(directory, `${entry.name}.vrp`);
    const whole = texts.get(instanceLinks(entry).download) as string;
    writeFileSync(file, whole.slice(0, whole.length / 2));
    const said: string[] = [];
    const summary = await fetchInstances({ entries: [entry], directory, get, log: (line: string) => said.push(line) });
    expect(summary.fetched).toEqual([entry.name]);
    expect(said[0]).toMatch(/fetching it again$/);
    expect(readFileSync(file, 'utf8')).toBe(whole);
  });

  it('saves nothing that is not the published instance', async () => {
    const other = writeXtw({ ...randomSample('other', 20), name: entries[1].name });
    const answers = ['<!doctype html><html></html>', other];
    const summary = await fetchInstances({
      entries: entries.slice(0, 2),
      directory,
      get: async () => ({ text: answers.shift() ?? '' }),
    });
    expect(summary.failed).toMatchObject([
      { name: names[0], reason: expect.stringContaining('neither a VRPLIB file') },
      { name: names[1], reason: 'the download holds other data than the published instance' },
    ]);
    expect(readdirSync(directory)).toEqual([]);
  });

  it('stops asking when three in a row fail, and still counts what is there', async () => {
    await fetchInstances({ entries: entries.slice(5), directory, get });
    asked = [];
    down = true;
    const summary = await fetchInstances({ entries, directory, get });
    expect(asked.length).toBe(3);
    expect(summary.failed.map((failure: { name: string }) => failure.name)).toEqual(names.slice(0, 3));
    expect(summary.notTried).toEqual(names.slice(3, 5));
    expect(summary.present).toEqual(names.slice(5));
  });
});
