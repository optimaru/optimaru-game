import { describe, expect, it } from 'vitest';
import { findInstance, instanceLinks } from './data/catalog.ts';
import type { CatalogEntry } from './data/catalog.ts';
import { isLabError } from './errors.ts';
import type { LabError } from './errors.ts';
import { parseInstance } from './instance.ts';
import { instanceAddresses, loadInstance } from './load.ts';
import type { LoadInstanceOptions } from './load.ts';
import { randomSample, writeMirror, writeXtw } from './testing/samples.ts';

const find = (name: string): CatalogEntry => findInstance(name) as CatalogEntry;

/** An entry of the catalogue whose published data are ours: no published file is part of this repository. */
function owned(name: string): { entry: CatalogEntry; text: string } {
  const entry = find(name);
  const sample = { ...randomSample('load', 30, { vehicles: 25 }), name };
  const text = entry.set === 'xtw' ? writeXtw({ ...sample, vehicles: null }) : writeMirror(sample);
  return { entry: { ...entry, fingerprint: parseInstance(text).fingerprint }, text };
}

type Fetch = NonNullable<LoadInstanceOptions['fetch']>;

/** A stand-in for fetch: answers by address, and keeps the addresses it was asked for. */
function web(answers: Record<string, string | number | Error>): { fetch: Fetch; asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    fetch: async (url) => {
      asked.push(url);
      const answer = answers[url] ?? 404;
      if (answer instanceof Error) throw answer;
      const status = typeof answer === 'number' ? answer : 200;
      return { ok: status === 200, status, text: async () => (typeof answer === 'string' ? answer : 'Not found') };
    },
  };
}

async function refusal(promise: Promise<unknown>): Promise<LabError> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason
  );
  if (!isLabError(error)) throw new Error(`expected a LabError, got ${String(error)}`);
  return error;
}

describe('loading a published instance', () => {
  it('reads Solomon and Gehring & Homberger from the mirror, first through its cache', async () => {
    const { entry, text } = owned('C101');
    const [cdn, raw] = instanceAddresses(entry);
    expect([cdn, raw]).toEqual([instanceLinks(entry).mirror?.cdn, instanceLinks(entry).mirror?.raw]);

    const first = web({ [cdn]: text, [raw]: text });
    const instance = await loadInstance(entry, { fetch: first.fetch });
    expect(first.asked).toEqual([cdn]);
    expect(instance).toMatchObject({ name: 'C101', n: 30, vehicles: 25, fingerprint: entry.fingerprint });

    for (const failure of [503, new Error('network down'), 'an answer that is no instance', '']) {
      const second = web({ [cdn]: failure, [raw]: text });
      expect((await loadInstance(entry, { fetch: second.fetch })).fingerprint).toBe(entry.fingerprint);
      expect(second.asked).toEqual([cdn, raw]);
    }
  });

  it('reads XTW from the site’s own folder, under the site’s base path', async () => {
    const { entry, text } = owned('XTW-n101');
    const asset = (path: string): string => `/play/${path}`;
    expect(instanceAddresses(entry)).toEqual(['/instances/xtw/XTW-n101.vrp']);
    expect(instanceAddresses(entry, asset)).toEqual(['/play/instances/xtw/XTW-n101.vrp']);
    const { fetch, asked } = web({ '/play/instances/xtw/XTW-n101.vrp': text });
    expect((await loadInstance(entry, { fetch, asset })).fingerprint).toBe(entry.fingerprint);
    expect(asked).toEqual(['/play/instances/xtw/XTW-n101.vrp']);
  });

  it('never takes other data for the instance, also under its name', async () => {
    const { entry } = owned('R101');
    const other = writeMirror({ ...randomSample('other', 30, { vehicles: 25 }), name: 'R101' });
    const [cdn, raw] = instanceAddresses(entry);
    const error = await refusal(loadInstance(entry, { fetch: web({ [cdn]: other, [raw]: other }).fetch }));
    expect(error.code).toBe('instance-unavailable');
    expect(error.data).toMatchObject({ name: 'R101', set: 'solomon' });
    expect(error.data.reason).toContain('other data than the published instance');
  });

  it('says why when no address delivers it, as on a public site without the XTW files', async () => {
    const { entry } = owned('XTW-n101');
    const missing = await refusal(loadInstance(entry, { fetch: web({}).fetch }));
    expect(missing).toMatchObject({
      code: 'instance-unavailable',
      data: { name: 'XTW-n101', set: 'xtw', reason: 'HTTP 404' },
    });
    // Some hosts answer a missing file with their front page and status 200.
    const page = web({ '/instances/xtw/XTW-n101.vrp': '<!doctype html><html><body>Hello</body></html>' });
    expect((await refusal(loadInstance(entry, { fetch: page.fetch }))).data.reason).toMatch(/^neither a VRPLIB file/);
  });

  it('stops at once when it is aborted, and says so with the signal’s own reason', async () => {
    const { entry, text } = owned('C101');
    const [cdn, raw] = instanceAddresses(entry);
    const controller = new AbortController();
    const reason = new Error('the visitor chose another instance');
    const asked: string[] = [];
    const fetch: Fetch = async (url, { signal }) => {
      asked.push(url);
      controller.abort(reason);
      signal?.throwIfAborted();
      return { ok: true, status: 200, text: async () => text };
    };
    await expect(loadInstance(entry, { fetch, signal: controller.signal })).rejects.toBe(reason);
    expect(asked).toEqual([cdn]);
    expect(asked).not.toContain(raw);
  });

  it('uses the global fetch when it is given none', async () => {
    const { entry, text } = owned('C101');
    const before = globalThis.fetch;
    const asked: string[] = [];
    globalThis.fetch = (async (url: string) => {
      asked.push(url);
      return new Response(text);
    }) as typeof fetch;
    try {
      expect((await loadInstance(entry)).fingerprint).toBe(entry.fingerprint);
    } finally {
      globalThis.fetch = before;
    }
    expect(asked).toEqual([instanceLinks(entry).mirror?.cdn]);
  });
});
