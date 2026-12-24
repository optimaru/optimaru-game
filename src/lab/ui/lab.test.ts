import { beforeEach, describe, expect, it } from 'vitest';
import { LabError, findInstance, formatSolution, isLabError, xtwRules } from '@/lab';
import type { CatalogEntry } from '@/lab';
import { randomSample, writeClassic, writeXtw } from '../testing/samples.ts';
import type { FileStore } from './files';
import { memoryStore } from './files';
import type { GivenFile, Lab, LabEnvironment, Place } from './lab';
import { atHand, choiceOf, createLab, kindOf, stemOf } from './lab';
import { practiceFile } from './practice';
import { prepareHere } from './prepare';

const entry = (name: string): CatalogEntry => findInstance(name) as CatalogEntry;

let files: FileStore;
let addresses: [search: string, replace: boolean][];
let downloads: string[];

const make = (more: Partial<LabEnvironment> = {}): Lab =>
  createLab({
    files,
    prepare: async (recipe) => prepareHere(recipe),
    download: async ({ name, set }) => {
      downloads.push(name);
      throw new LabError('instance-unavailable', 'offline', { name, set, reason: 'offline' });
    },
    onSite: new Set(),
    readBoard: async () => null,
    session: {
      drive: () => new Promise(() => {}),
      runner: () => new Promise(() => {}),
      later: () => () => {},
      ticks: () => () => {},
    },
    pause: async () => {},
    setAddress: (search, replace) => addresses.push([search, replace]),
    now: () => 1_000,
    ...more,
  });

const placeOf = <Kind extends Place['kind']>(lab: Lab, kind: Kind): Extract<Place, { kind: Kind }> => {
  const { place } = lab.getState();
  expect(place.kind).toBe(kind);
  return place as Extract<Place, { kind: Kind }>;
};
const openName = (lab: Lab): string => placeOf(lab, 'open').ready.instance.name;

const mine = writeXtw({ ...randomSample('lab-one', 9), name: 'my-day' });
const classic = writeClassic({ ...randomSample('lab-two', 9, { vehicles: 6 }), name: 'my-fleet' });

beforeEach(() => {
  files = memoryStore();
  addresses = [];
  downloads = [];
});

describe('the Lab', () => {
  it('opens a practice instance ready to run, without a download', async () => {
    const lab = make();
    await lab.go('');
    expect(openName(lab)).toBe('practice-100-1');
    const { ready, session } = placeOf(lab, 'open');
    expect(ready.problem).not.toBeNull();
    expect(session.getState().answers).toHaveLength(1);
    expect(downloads).toEqual([]);
    expect(addresses).toEqual([]);
  });

  it('an address chooses and downloads nothing', async () => {
    const lab = make();
    await lab.go('?instance=R101');
    expect(placeOf(lab, 'offer')).toMatchObject({ entry: { name: 'R101' }, failed: null });
    await lab.go('?instance=XTW-n101');
    expect(placeOf(lab, 'offer').entry.name).toBe('XTW-n101');
    await lab.go('?file=somewhere');
    expect(placeOf(lab, 'missing').name).toBe('somewhere');
    expect(downloads).toEqual([]);
  });

  it('says when the address asks for something unknown, and opens what it always opens', async () => {
    const lab = make();
    await lab.go('?instance=R999');
    expect(lab.getState().notice).toEqual({ kind: 'unknown', name: 'R999' });
    expect(openName(lab)).toBe('practice-100-1');
    await lab.go('?board=8:nonsense');
    expect(lab.getState().notice).toEqual({ kind: 'unknown', name: '8:nonsense' });
    expect(openName(lab)).toBe('practice-100-1');
    lab.dismiss();
    expect(lab.getState().notice).toBeNull();
  });

  it('loads a published instance when it is picked, and offers it again when that fails', async () => {
    const lab = make();
    await lab.choose({ kind: 'published', entry: entry('R101') });
    expect(downloads).toEqual(['R101']);
    const { failed } = placeOf(lab, 'offer');
    expect(isLabError(failed) && failed.code).toBe('instance-unavailable');
    expect(addresses).toEqual([['?instance=R101', false]]);
    await lab.load();
    expect(downloads).toEqual(['R101', 'R101']);
  });

  it('never asks the publisher for an XTW file: the visitor brings it', async () => {
    const lab = make();
    await lab.choose({ kind: 'published', entry: entry('XTW-n101') });
    expect(downloads).toEqual([]);
    expect(placeOf(lab, 'offer').entry.name).toBe('XTW-n101');
  });

  it('opens what the site was built with', async () => {
    const lab = make({ onSite: new Set(['XTW-n101']), download: async () => mine });
    await lab.go('?instance=XTW-n101');
    expect(openName(lab)).toBe('my-day');
    // Nothing of it is stored: it is there anyway.
    expect(await files.list()).toEqual([]);
  });

  it('a loaded file is kept, and opens without a request the next time', async () => {
    const lab = make({
      download: async ({ name }) => {
        downloads.push(name);
        return mine;
      },
    });
    await lab.choose({ kind: 'published', entry: entry('R101') });
    expect(openName(lab)).toBe('my-day');
    expect(lab.getState().files.map((file) => file.name)).toEqual(['my-day']);
  });

  it('opens a dropped instance, puts it into the address and keeps it', async () => {
    const lab = make();
    await lab.go('');
    await lab.give([{ name: 'day.vrp', text: mine }]);
    expect(openName(lab)).toBe('my-day');
    expect(placeOf(lab, 'open').ready).toMatchObject({ rules: 'xtw', reason: 'no-fleet' });
    expect(addresses).toEqual([['?file=my-day', false]]);
    expect(lab.getState().files.map(({ key }) => key)).toEqual(['own:my-day']);
    // The memory store says that nothing will be there next time.
    const notice = { kind: 'added', names: ['my-day'], refused: [], kept: false, waiting: [] };
    expect(lab.getState().notice).toEqual(notice);

    const again = make();
    await again.go('?file=my-day');
    expect(openName(again)).toBe('my-day');
  });

  it('a file without a name gets the one of the file', async () => {
    const lab = make();
    await lab.give([{ name: 'C:\\data\\monday (2).txt', text: classic.replace('my-fleet', '') }]);
    expect(lab.getState().choice).toEqual({ kind: 'file', name: 'monday' });
  });

  it('scores a file by the rules the visitor chose, also the next time', async () => {
    const lab = make();
    await lab.give([{ name: 'fleet.txt', text: classic }]);
    expect(placeOf(lab, 'open').ready).toMatchObject({ rules: 'tenths', reason: 'fleet-stated' });
    const before = placeOf(lab, 'open').session.getState().answers[0];
    await lab.setRules('xtw');
    expect(placeOf(lab, 'open').ready).toMatchObject({ rules: 'xtw', reason: 'chosen' });
    expect(placeOf(lab, 'open').session.getState().answers[0]?.outcome).not.toEqual(before?.outcome);
    // Back again: the answers made under the other rules are still there.
    await lab.setRules('tenths');
    expect(placeOf(lab, 'open').session.getState().answers[0]).toEqual(before);
    const again = make();
    await again.go('?file=my-fleet');
    expect(placeOf(again, 'open').ready.reason).toBe('chosen');
  });

  it('takes many files at once and says what became of each', async () => {
    const seen: (string | undefined)[] = [];
    const lab = make({
      pause: async () => {
        seen.push(lab.getState().notice?.kind);
      },
    });
    await lab.go('');
    const given: GivenFile[] = ['a', 'b', 'c'].map((name) => ({
      name: `${name}.vrp`,
      text: writeXtw({ ...randomSample(name, 5), name }),
    }));
    const { list } = await lab.give([...given, { name: 'notes.txt', text: 'hello' }]);
    // Nothing was opened: the page cannot know which one is wanted, but in which list they are.
    expect(openName(lab)).toBe('practice-100-1');
    expect(list).toBe('own');
    const { notice } = lab.getState();
    expect(notice).toMatchObject({ kind: 'added', names: ['a', 'b', 'c'], refused: [{ name: 'notes.txt' }] });
    expect(new Set(seen)).toEqual(new Set(['reading']));
    expect(lab.getState().files).toHaveLength(3);
    await lab.forget('own:b');
    expect(lab.getState().files.map((file) => file.name)).toEqual(['a', 'c']);
  });

  it('opens the file it was waiting for, whatever came along', async () => {
    const lab = make();
    await lab.go('?file=b');
    await lab.give(
      ['a', 'b', 'c'].map((name) => ({ name: `${name}.vrp`, text: writeXtw({ ...randomSample(name, 5), name }) }))
    );
    expect(openName(lab)).toBe('b');
    // The address said so already: no new step in the history.
    expect(addresses).toEqual([['?file=b', true]]);
  });

  it('checks a dropped solution on the open instance', async () => {
    const lab = make();
    await lab.give([{ name: 'day.vrp', text: mine }]);
    const alone = Array.from({ length: 9 }, (_, i) => [i + 1]);
    const { solution, program } = await lab.give([{ name: 'day.sol', text: formatSolution(alone, xtwRules, 1) }]);
    expect(solution).toMatchObject({ valid: true, source: { kind: 'file', name: 'day.sol' } });
    expect(program).toBeNull();
    expect(placeOf(lab, 'open').session.getState().recent).toEqual([solution?.id]);
    await lab.give([{ name: 'bad.sol', text: 'Route #1: 1 two 3' }]);
    const { notice } = lab.getState();
    expect(notice?.kind === 'added' && notice.refused[0]?.name).toBe('bad.sol');
  });

  it('an instance and its solution can come together', async () => {
    const lab = make();
    await lab.go('');
    const { solution } = await lab.give([
      { name: 'day.sol', text: 'Route #1: 1 2 3\n' },
      { name: 'day.vrp', text: mine },
    ]);
    expect(openName(lab)).toBe('my-day');
    expect(solution).toMatchObject({ valid: false });
  });

  const text = 'Route #1: 1 2 3\nCost 5\n';

  it('asks before it checks a solution on an instance it was not made for', async () => {
    const lab = make({ onSite: new Set(['XTW-n101']), download: async () => practiceFile({ size: 25, seed: 3 }) });
    await lab.go('');
    expect((await lab.give([{ name: 'XTW-n101 (1).sol', text }])).solution).toBeNull();
    const waits = [{ name: 'XTW-n101 (1).sol', instance: 'XTW-n101' }];
    expect(lab.getState().notice).toMatchObject({ kind: 'added', names: [], refused: [], waiting: waits });
    expect(placeOf(lab, 'open').session.getState().answers).toHaveLength(1);
    expect(await lab.followSolution()).toMatchObject({ source: { kind: 'file', name: 'XTW-n101 (1).sol' } });
    expect(lab.getState().choice).toEqual({ kind: 'published', entry: entry('XTW-n101') });
    expect(lab.getState().notice).toBeNull();
    // It waited once.
    await lab.go('');
    await lab.go('?instance=XTW-n101');
    expect(placeOf(lab, 'open').session.getState().answers).toHaveLength(2);
  });

  it('a solution that comes before its instance waits for it', async () => {
    const lab = make();
    await lab.go('?instance=XTW-n101');
    const given = await lab.give([{ name: 'XTW-n101.sol', text }]);
    expect(given.solution).toBeNull();
    expect(lab.getState().notice).toMatchObject({ waiting: [{ instance: 'XTW-n101' }] });
    // Asking for its instance once more changes nothing: only the file does.
    expect(await lab.followSolution()).toBeNull();
    expect(lab.getState().notice).toMatchObject({ waiting: [{ instance: 'XTW-n101' }] });
    await lab.give([{ name: 'odd.sol', text: 'Route 1: 1' }]);
    // One without a name of its own is for what the page waits for.
    expect(lab.getState().notice).toMatchObject({ waiting: [{ name: 'odd.sol', instance: 'XTW-n101' }] });
    // A solution that cannot be read does not wait.
    await lab.give([{ name: 'XTW-n106.sol', text: 'Route #1: one' }]);
    expect(lab.getState().notice).toMatchObject({ refused: [{ name: 'XTW-n106.sol' }], waiting: [] });
  });

  it('a folder of instances and solutions: each solution is checked where it belongs', async () => {
    const lab = make();
    await lab.go('');
    const names = ['a', 'b', 'c'];
    const given = names.flatMap((name): GivenFile[] => [
      // The last one calls itself something else than its file.
      { name: `${name}.vrp`, text: writeXtw({ ...randomSample(name, 5), name: name === 'c' ? 'carl' : name }) },
      { name: `${name}.sol`, text: `Route #1: ${names.indexOf(name) + 1}` },
    ]);
    expect((await lab.give(given)).solution).toBeNull();
    const { notice } = lab.getState();
    expect(notice).toMatchObject({
      names: ['a', 'b', 'carl'],
      waiting: [{ instance: 'a' }, { instance: 'b' }, { name: 'c.sol', instance: 'carl' }],
    });
    await lab.choose({ kind: 'file', name: 'b' });
    const { answers, recent } = placeOf(lab, 'open').session.getState();
    expect(answers.map(({ source }) => source)).toEqual([{ kind: 'baseline' }, { kind: 'file', name: 'b.sol' }]);
    expect(answers[1]?.routes).toEqual([[2]]);
    expect(recent).toEqual([answers[1]?.id]);
    // The practice instance has a name as well.
    await lab.give([{ name: 'practice-100-1.sol', text }]);
    expect(lab.getState().notice).toMatchObject({ waiting: [{ instance: 'practice-100-1' }] });
    expect(await lab.followSolution()).toMatchObject({ number: 1, routes: [[1, 2, 3]] });
  });

  it('hands a program to the editor', async () => {
    const lab = make();
    await lab.go('');
    expect((await lab.give([{ name: 'solver.py', text: 'def solve(problem, lab): ...' }])).program).toEqual({
      language: 'python',
      name: 'solver.py',
      text: 'def solve(problem, lab): ...',
    });
    expect((await lab.give([{ name: 'solver.js', text: 'x' }])).program?.language).toBe('javascript');
  });

  it('keeps the answers of the visit when another instance is opened in between', async () => {
    const lab = make();
    await lab.go('');
    const { session } = placeOf(lab, 'open');
    session.addSolution('Route #1: 1 2 3', '');
    await lab.choose({ kind: 'practice', practice: { size: 25, seed: 1 } });
    expect(openName(lab)).toBe('practice-25-1');
    expect(placeOf(lab, 'open').session.getState().answers).toHaveLength(1);
    await lab.go('');
    expect(
      placeOf(lab, 'open')
        .session.getState()
        .answers.map(({ source }) => source.kind)
    ).toEqual(['baseline', 'file']);
  });

  it('the last choice wins, however long the one before takes', async () => {
    let arrive: (text: string) => void = () => {};
    let aborted = false;
    const lab = make({
      download: (_, signal) =>
        new Promise((resolve) => {
          arrive = resolve;
          signal.addEventListener('abort', () => (aborted = true));
        }),
    });
    const slow = lab.choose({ kind: 'published', entry: entry('R101') });
    await Promise.resolve();
    await Promise.resolve();
    expect(placeOf(lab, 'loading').name).toBe('R101');
    await lab.choose({ kind: 'practice', practice: { size: 25, seed: 2 } });
    expect(aborted).toBe(true);
    arrive(mine);
    await slow;
    expect(openName(lab)).toBe('practice-25-2');
  });

  it('a kept file that cannot be read is a sentence, not a broken page', async () => {
    await files.put([{ key: 'own:x', name: 'x', text: 'garbage', customers: 3, set: null, rules: null, added: 0 }]);
    const lab = make();
    await lab.go('?file=x');
    const { error } = placeOf(lab, 'failed');
    expect(isLabError(error) && error.code).toBe('unknown-format');
  });
});

describe('files as they come', () => {
  it('knows a file by what it holds', () => {
    expect(kindOf({ name: 'x.txt', text: mine })).toBe('instance');
    expect(kindOf({ name: 'x.txt', text: '# mine\r\nroute 3: 4 5\r\n' })).toBe('solution');
    expect(kindOf({ name: 'x.sol', text: '' })).toBe('solution');
    expect(kindOf({ name: 'x.sol', text: mine })).toBe('instance');
    expect(kindOf({ name: 'x.txt', text: 'hello' })).toBe('instance');
    expect(kindOf({ name: 'X.PY', text: 'Route #1: 1' })).toBe('python');
    expect(kindOf({ name: 'x.mjs', text: '' })).toBe('javascript');
  });

  it('reads the name of an instance off a file name', () => {
    expect(stemOf('XTW-n101.sol')).toBe('XTW-n101');
    expect(stemOf('/tmp/XTW-n101 (12).sol')).toBe('XTW-n101');
    expect(stemOf('C:\\a\\RC2_10_10.vrp')).toBe('RC2_10_10');
    expect(stemOf('my.day.txt')).toBe('my.day');
  });

  it('knows what is at hand', () => {
    const file = { key: 'XTW-n106', name: 'XTW-n106', customers: 105, set: 'xtw', rules: null, added: 0 } as const;
    const own = { ...file, key: 'own:XTW-n111', name: 'XTW-n111', set: null };
    expect([...atHand([file, own], new Set(['XTW-n101']))]).toEqual(['XTW-n101', 'XTW-n106']);
    expect(choiceOf(file)).toEqual({ kind: 'published', entry: entry('XTW-n106') });
    expect(choiceOf(own)).toEqual({ kind: 'file', name: 'XTW-n111' });
  });
});
