import { describe, expect, it } from 'vitest';
import { LabError, isLabError } from '@/lab';
import { randomSample, writeClassic, writeXtw } from '../testing/samples.ts';
import { practiceFile } from './practice';
import { prepareHere, prepareMessage, readPrepared } from './prepare';

const recipe = (text: string) => ({ text, fileName: 'mine', rules: null });

describe('from a file to something that can run', () => {
  it('picks the rules by what the file holds, and lets the visitor pick others', () => {
    const xtw = prepareHere(recipe(writeXtw(randomSample('one', 12))));
    expect([xtw.rules, xtw.reason, xtw.problem?.unit]).toEqual(['xtw', 'no-fleet', 1]);
    const classic = writeClassic(randomSample('two', 12, { vehicles: 12 }));
    expect(prepareHere(recipe(classic))).toMatchObject({ rules: 'tenths', reason: 'fleet-stated' });
    const chosen = prepareHere({ ...recipe(classic), rules: 'xtw' });
    expect(chosen).toMatchObject({ rules: 'xtw', reason: 'chosen' });
    expect(chosen.problem?.vehicles).toBeNull();
  });

  it('brings an answer along, so that the first screen has something to beat', () => {
    const { baseline, instance } = prepareHere(recipe(practiceFile({ size: 25, seed: 1 })));
    expect(
      baseline
        ?.flat()
        .slice()
        .sort((a, b) => a - b)
    ).toEqual(Array.from({ length: instance.n }, (_, i) => i + 1));
  });

  it('is the same when it went through a worker', () => {
    const text = practiceFile({ size: 25, seed: 2 });
    expect(readPrepared(structuredClone(prepareMessage(recipe(text))))).toEqual(prepareHere(recipe(text)));
  });

  it('an error crosses with its code, its data and its line', () => {
    const lines = writeXtw(randomSample('three', 5)).split('\n');
    const at = lines.findIndex((line) => /^DEMAND_SECTION/.test(line)) + 2;
    lines[at] = `${lines[at]?.split(/\s+/)[0]} forty`;
    let here: unknown;
    try {
      prepareHere(recipe(lines.join('\n')));
    } catch (error) {
      here = error;
    }
    expect(isLabError(here)).toBe(true);
    let there: unknown;
    try {
      readPrepared(structuredClone(prepareMessage(recipe(lines.join('\n')))));
    } catch (error) {
      there = error;
    }
    const parts = (error: unknown) => {
      const { code, message, data, line } = error as LabError;
      return { code, message, data, line };
    };
    expect(parts(there)).toEqual(parts(here));
    expect(parts(there)).toMatchObject({ code: 'number-bad', line: at + 1 });
    expect(() => readPrepared({ ok: false, code: null, message: 'out of memory' })).toThrow('out of memory');
  });
});
