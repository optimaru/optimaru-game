import { describe, expect, it, vi } from 'vitest';
import type { BoardRef } from './board';
import type { PlayResult } from './result';
import type { ShareInput } from './share';
import { copyText, sendText, shareLink, shareText } from './share';

const daily: BoardRef = {
  game: 'round-trip',
  level: '18',
  seed: 'round-trip:2027-01-04',
  daily: { date: '2027-01-04', number: 12 },
  free: null,
};
const free: BoardRef = { game: 'round-trip', level: '25', seed: 'round-trip/k3x9qf', daily: null, free: 'k3x9qf' };
const pageUrl = 'https://play.optimaru.com/en/round-trip/';

const engine = { steps: 20_000, stepLimit: 20_000, elapsedMs: 3.2, limitedByTime: false, version: '0.20.0' };
const tie: PlayResult = {
  outcome: 'tie',
  value: 4127,
  par: 4127,
  gap: 0,
  rank: 5,
  first: { value: 4614, gap: 0.118, rank: 1, timeMs: 40_000 },
  edits: 6,
  timeMs: 72_000,
  engine,
};

function text(result: PlayResult, more: Partial<ShareInput> = {}): string[] {
  return shareText({
    lang: 'en',
    title: 'Round Trip',
    board: daily,
    levelLabel: '18 stops',
    result,
    valueText: '412.7 km',
    pageUrl,
    ...more,
  }).split('\n');
}

describe('shareText', () => {
  it('tells the whole attempt in five lines', () => {
    expect(text(tie)).toEqual([
      'optimaru play \u00b7 Round Trip #12',
      'first try  +11.8%  \u25a0\u25a1\u25a1\u25a1\u25a1',
      '6 fixes      0.0%  \u25a0\u25a0\u25a0\u25a0\u25a0  tied optimaru',
      'me 1:12 \u00b7 optimaru 3.2 ms',
      'https://play.optimaru.com/en/round-trip/?d=2027-01-04&vs=4127',
    ]);
  });

  it('is the same story in Korean', () => {
    expect(text(tie, { lang: 'ko', title: '한 바퀴', pageUrl: 'https://play.optimaru.com/ko/round-trip/' })).toEqual([
      'optimaru play \u00b7 한 바퀴 #12',
      '첫 시도   +11.8%  \u25a0\u25a1\u25a1\u25a1\u25a1',
      '6번 수정    0.0%  \u25a0\u25a0\u25a0\u25a0\u25a0  optimaru와 동점',
      '나 1:12 \u00b7 optimaru 3.2 ms',
      'https://play.optimaru.com/ko/round-trip/?d=2027-01-04&vs=4127',
    ]);
  });

  it('has one line when the first try was the last', () => {
    const lines = text({ ...tie, outcome: 'beat', value: 4000, gap: -0.0308, edits: 0, first: null });
    expect(lines[1]).toBe("first try   \u22123.1%  \u25a0\u25a0\u25a0\u25a0\u25a0  beat optimaru's answer");
    expect(lines).toHaveLength(4);
    // Changes that led nowhere better are not a second line either.
    const same = { ...tie, outcome: 'behind', value: 4614, gap: 0.118, rank: 1, edits: 3 } as const;
    expect(text(same)).toHaveLength(4);
  });

  it('says "fix" for one', () => {
    expect(text({ ...tie, edits: 1 })[2]).toBe('1 fix        0.0%  \u25a0\u25a0\u25a0\u25a0\u25a0  tied optimaru');
  });

  it('names the size of a free-play board and links to it', () => {
    const lines = text(tie, { board: free, levelLabel: '25 stops' });
    expect(lines[0]).toBe('optimaru play \u00b7 Round Trip \u00b7 25 stops');
    expect(lines.at(-1)).toBe(`${pageUrl}?seed=k3x9qf&level=25&vs=4127`);
  });

  it('says so when it was practice', () => {
    expect(text(tie, { practice: true })[0]).toBe('optimaru play \u00b7 Round Trip #12 \u00b7 practice');
    expect(text(tie, { practice: true, lang: 'ko' })[0]).toBe('optimaru play \u00b7 Round Trip #12 \u00b7 연습');
  });

  it('claims nothing for a player who looked at the answer first', () => {
    const lines = text({ ...tie, outcome: 'unfinished', value: null, gap: null, rank: 0, first: null, edits: 0 });
    expect(lines).toEqual([
      'optimaru play \u00b7 Round Trip #12',
      "looked at optimaru's answer before finishing",
      'optimaru 3.2 ms',
      `${pageUrl}?d=2027-01-04`,
    ]);
  });

  it('says so when optimaru was asked on the way', () => {
    expect(text({ ...tie, asked: 2 })).toEqual([
      'optimaru play \u00b7 Round Trip #12',
      'first try  +11.8%  \u25a0\u25a1\u25a1\u25a1\u25a1',
      '6 fixes      0.0%  \u25a0\u25a0\u25a0\u25a0\u25a0  tied optimaru',
      'asked optimaru twice',
      'me 1:12 \u00b7 optimaru 3.2 ms',
      `${pageUrl}?d=2027-01-04&vs=4127`,
    ]);
    expect(text({ ...tie, asked: 1 })).toContain('asked optimaru once');
    expect(text({ ...tie, asked: 3 }, { lang: 'ko' })).toContain('optimaru에게 3번 물어봄');
  });

  it('gives an answer that both of them made no squares, no rank and no number to beat', () => {
    const joint: PlayResult = { ...tie, outcome: 'joint', rank: 0, asked: 1 };
    expect(text(joint)).toEqual([
      'optimaru play \u00b7 Round Trip #12',
      'first try  +11.8%  \u25a0\u25a1\u25a1\u25a1\u25a1',
      'finished together with optimaru  0.0%',
      'asked optimaru once',
      'me 1:12 \u00b7 optimaru 3.2 ms',
      `${pageUrl}?d=2027-01-04`,
    ]);
    // Nothing of the player's own: only that.
    const lines = text({ ...joint, first: null }, { lang: 'ko' });
    expect(lines[1]).toBe('optimaru와 함께 완성  0.0%');
    expect(lines.join('\n')).not.toMatch(/[\u25a0\u25a1]|동점|vs=/);
  });

  it('compares with nothing when there was no engine', () => {
    const solo: PlayResult = { ...tie, outcome: 'solo', par: null, gap: null, rank: 0, engine: null };
    expect(text(solo)).toEqual([
      'optimaru play \u00b7 Round Trip #12',
      'my answer: 412.7 km',
      'me 1:12',
      `${pageUrl}?d=2027-01-04&vs=4127`,
    ]);
  });

  it('uses no emoji and always writes the name in lowercase', () => {
    for (const lang of ['en', 'ko'] as const) {
      const all = text(tie, { lang }).join('\n');
      expect(all).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(all).not.toMatch(/Optimaru|OPTIMARU/);
    }
  });
});

describe('shareLink', () => {
  it('names the day even when it is today', () => {
    expect(shareLink(pageUrl, daily, null)).toBe(`${pageUrl}?d=2027-01-04`);
  });
});

describe('sending', () => {
  const abort = Object.assign(new Error('closed'), { name: 'AbortError' });

  it('uses the share sheet where there is one', async () => {
    const share = vi.fn(() => Promise.resolve());
    const writeText = vi.fn(() => Promise.resolve());
    expect(await sendText('x', { share, writeText })).toBe('shared');
    expect(share).toHaveBeenCalledWith({ text: 'x' });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('takes a closed sheet for a choice, not for a failure', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    expect(await sendText('x', { share: () => Promise.reject(abort), writeText })).toBe('dismissed');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('copies when sharing is refused or absent', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    expect(await sendText('x', { share: () => Promise.reject(new Error('no')), writeText })).toBe('copied');
    expect(await sendText('x', { writeText })).toBe('copied');
    expect(writeText).toHaveBeenCalledTimes(2);
  });

  it('falls back to the old way of copying and says when nothing worked', async () => {
    const refused = (): Promise<void> => Promise.reject(new Error('not allowed'));
    expect(await copyText('x', { writeText: refused, legacyCopy: () => true })).toBe('copied');
    expect(await copyText('x', { writeText: refused, legacyCopy: () => false })).toBe('failed');
    expect(await copyText('x', {})).toBe('failed');
  });
});
