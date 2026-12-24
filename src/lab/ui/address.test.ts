import { describe, expect, it } from 'vitest';
import { findInstance } from '@/lab';
import type { CatalogEntry } from '@/lab';
import { addressOf, choiceKey, readAddress } from './address';
import type { Choice } from './address';
import { firstPractice } from './practice';

const published = (name: string): Choice => ({ kind: 'published', entry: findInstance(name) as CatalogEntry });

describe('the address of the Lab', () => {
  it('opens the first practice instance when it says nothing', () => {
    expect(readAddress('')).toEqual({ choice: { kind: 'practice', practice: firstPractice }, unknown: null });
    expect(readAddress('?utm=x').choice).toEqual({ kind: 'practice', practice: firstPractice });
    expect(readAddress('?instance=').choice).toEqual({ kind: 'practice', practice: firstPractice });
  });

  it.each([
    ['?instance=R101', published('R101')],
    ['?instance=r101', published('R101')],
    ['?instance=XTW-n101', published('XTW-n101')],
    ['?instance=C1_2_1', published('C1_2_1')],
    ['?instance=practice-200-7', { kind: 'practice', practice: { size: 200, seed: 7 } }],
    ['?file=my%20instance', { kind: 'file', name: 'my instance' }],
    ['?board=1:2026-12-24', { kind: 'board', level: '1', seed: '2026-12-24' }],
    ['?board=van:a:b', { kind: 'board', level: 'van', seed: 'a:b' }],
  ] as [string, Choice][])('reads %s', (search, choice) => {
    expect(readAddress(search)).toEqual({ choice, unknown: null });
  });

  it('says what it does not know, and opens the first practice instance', () => {
    expect(readAddress('?instance=R999')).toEqual({
      choice: { kind: 'practice', practice: firstPractice },
      unknown: 'R999',
    });
    expect(readAddress('?board=nonsense').unknown).toBe('nonsense');
    // Text from a link is text: short, on one line.
    const { unknown } = readAddress(`?instance=${encodeURIComponent(`a\u0000b\n${'x'.repeat(500)}`)}`);
    expect(unknown).toHaveLength(80);
    expect(unknown).toMatch(/^abx+$/);
  });

  it.each([
    [{ kind: 'practice', practice: firstPractice }, ''],
    [{ kind: 'practice', practice: { size: 400, seed: 12 } }, '?instance=practice-400-12'],
    [published('RC2_10_10'), '?instance=RC2_10_10'],
    [{ kind: 'file', name: 'a & b' }, '?file=a+%26+b'],
    [{ kind: 'board', level: '3', seed: 'x' }, '?board=3%3Ax'],
  ] as [Choice, string][])('writes %o', (choice, search) => {
    expect(addressOf(choice)).toBe(search);
    expect(readAddress(search).choice).toEqual(choice);
  });

  it('gives every choice a key of its own', () => {
    const choices: Choice[] = [
      { kind: 'practice', practice: { size: 25, seed: 1 } },
      published('R101'),
      { kind: 'file', name: 'R101' },
      { kind: 'board', level: 'R101', seed: '1' },
    ];
    expect(new Set(choices.map(choiceKey)).size).toBe(choices.length);
  });
});
