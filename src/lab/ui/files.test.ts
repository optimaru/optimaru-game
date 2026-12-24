import { describe, expect, it } from 'vitest';
import type { KeptFile } from './files';
import { browserStore, fileKey, memoryStore } from './files';

const file = (name: string, over: Partial<KeptFile> = {}): KeptFile => ({
  key: fileKey({ set: null, name }),
  name,
  text: `text of ${name}`,
  customers: 9,
  set: null,
  rules: null,
  added: 1,
  ...over,
});

describe('the files of this browser', () => {
  it('a file that only calls itself by a published name does not take its place', () => {
    expect(fileKey({ set: 'xtw', name: 'XTW-n101' })).toBe('XTW-n101');
    expect(fileKey({ set: null, name: 'XTW-n101' })).toBe('own:XTW-n101');
  });

  it.each([
    ['memory', memoryStore],
    ['a browser without the storage', () => browserStore(() => Promise.reject(new Error('denied')))],
    [
      'a browser that throws at the first use',
      () =>
        browserStore(() => {
          throw new Error('SecurityError');
        }),
    ],
  ])('%s: keeps them for the visit and says that it is no longer', async (_, make) => {
    const store = make();
    expect(await store.list()).toEqual([]);
    expect(await store.put([file('a'), file('b')])).toBe(false);
    const listed = await store.list();
    expect(listed.map((info) => info.name)).toEqual(['a', 'b']);
    // The list does not carry the texts.
    expect(listed.every((info) => !('text' in info))).toBe(true);
    expect((await store.get('own:a'))?.text).toBe('text of a');
    await store.put([file('a', { text: 'newer' })]);
    expect((await store.get('own:a'))?.text).toBe('newer');
    await store.remove('own:a');
    expect(await store.get('own:a')).toBeNull();
    expect((await store.list()).map((info) => info.name)).toEqual(['b']);
  });
});
