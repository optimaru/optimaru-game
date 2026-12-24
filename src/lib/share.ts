// The result of an attempt as a few lines of text that paste anywhere, ending with the link that opens the
// same board (and carries the sender's number, so the friend's page can say how the sender did).
//
//   optimaru play · Round Trip #12
//   first try  +11.8%  ■■□□□
//   6 fixes     0.0%   ■■■■■  tied optimaru
//   me 1:12 · optimaru 3 ms
//   https://play.optimaru.com/en/round-trip/?d=2026-12-24&vs=4127
//
// Squares, not emoji: they survive every chat, mail and terminal.
import type { Lang } from '@/i18n';
import type { BoardRef } from '@/lib/board';
import { boardQuery } from '@/lib/board';
import { formatClock, formatEngineTime } from '@/lib/format';
import type { PlayResult } from '@/lib/result';
import type { Rank } from '@/lib/scoring';
import { formatGap, squares } from '@/lib/scoring';

const t = {
  en: {
    site: 'optimaru play',
    firstTry: 'first try',
    fixes: (n: number) => (n === 1 ? '1 fix' : `${n} fixes`),
    tied: 'tied optimaru',
    beat: "beat optimaru's answer",
    me: 'me',
    joint: 'finished together with optimaru',
    asked: (n: number) => `asked optimaru ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}`,
    unfinished: "looked at optimaru's answer before finishing",
    solo: 'my answer',
    practice: 'practice',
  },
  ko: {
    site: 'optimaru play',
    firstTry: '첫 시도',
    fixes: (n: number) => `${n}번 수정`,
    tied: 'optimaru와 동점',
    beat: 'optimaru의 답을 이김',
    me: '나',
    joint: 'optimaru와 함께 완성',
    asked: (n: number) => `optimaru에게 ${n}번 물어봄`,
    unfinished: '끝내기 전에 optimaru의 답을 확인함',
    solo: '내 답',
    practice: '연습',
  },
};

export interface ShareInput {
  lang: Lang;
  /** The game's title in `lang`. */
  title: string;
  board: BoardRef;
  /** The level's label in `lang`, named on a free-play board. */
  levelLabel: string;
  result: PlayResult;
  /** Another go at a board whose answer the player has seen: the text says so. */
  practice?: boolean;
  /** The player's final number as the game formats it; the line of a result without a comparison. */
  valueText: string | null;
  /** The address of the game's page in `lang`, without a query: "https://play.optimaru.com/en/round-trip/". */
  pageUrl: string;
}

/** The link that opens the same board, with the sender's final number when there is one of their own. */
export function shareLink(
  pageUrl: string,
  board: BoardRef,
  result: Pick<PlayResult, 'value' | 'outcome'> | null
): string {
  return pageUrl + boardQuery(board, { vs: result && result.outcome !== 'joint' ? result.value : null });
}

function gapLine(label: string, width: number, ratio: number, rank: Rank | 0, lang: Lang, words: string): string {
  const gap = formatGap(ratio, lang);
  // The percentages line up on their right edge: "+11.8%" over " 0.0%".
  const line = `${label.padEnd(width)}  ${gap.padStart(6)}  ${squares(rank)}`;
  return words === '' ? line : `${line}  ${words}`;
}

export function shareText(input: ShareInput): string {
  const { lang, board, result } = input;
  const words = t[lang];
  const lines: string[] = [];
  const name = board.daily ? `${input.title} #${board.daily.number}` : `${input.title} \u00b7 ${input.levelLabel}`;
  lines.push([words.site, name, ...(input.practice ? [words.practice] : [])].join(' \u00b7 '));

  const outcomeWords = result.outcome === 'tie' ? words.tied : result.outcome === 'beat' ? words.beat : '';
  const { first } = result;
  if (result.outcome === 'unfinished') {
    lines.push(words.unfinished);
  } else if (result.outcome === 'joint') {
    // No squares: nobody earned them alone. What the player did before is theirs.
    if (first !== null && first.gap !== null) {
      lines.push(gapLine(words.firstTry, words.firstTry.length, first.gap, first.rank, lang, ''));
    }
    lines.push(result.gap === null ? words.joint : `${words.joint}  ${formatGap(result.gap, lang)}`);
  } else if (result.gap === null || result.par === null) {
    // No par: the number stands alone.
    if (input.valueText !== null) lines.push(`${words.solo}: ${input.valueText}`);
  } else if (first !== null && first.gap !== null && result.edits > 0 && first.value !== result.value) {
    const fixes = words.fixes(result.edits);
    const width = Math.max(words.firstTry.length, fixes.length);
    lines.push(gapLine(words.firstTry, width, first.gap, first.rank, lang, ''));
    lines.push(gapLine(fixes, width, result.gap, result.rank, lang, outcomeWords));
  } else {
    // The first try was the final answer.
    lines.push(gapLine(words.firstTry, words.firstTry.length, result.gap, result.rank, lang, outcomeWords));
  }

  if (result.asked) lines.push(words.asked(result.asked));

  const times: string[] = [];
  if (result.outcome !== 'unfinished') times.push(`${words.me} ${formatClock(result.timeMs)}`);
  if (result.engine) times.push(`optimaru ${formatEngineTime(result.engine.elapsedMs, lang)}`);
  if (times.length > 0) lines.push(times.join(' \u00b7 '));

  lines.push(shareLink(input.pageUrl, board, result));
  return lines.join('\n');
}

export type ShareWay = 'shared' | 'copied' | 'dismissed' | 'failed';

/** What a page can send text with. Each part is absent where the browser lacks it. */
export interface ShareTools {
  /** navigator.share */
  share?: (data: { text: string }) => Promise<void>;
  /** navigator.clipboard.writeText */
  writeText?: (text: string) => Promise<void>;
  /** A last resort for a page that has no clipboard API (an old browser, a page not served over https). */
  legacyCopy?: (text: string) => boolean;
}

/** Copies the text. */
export async function copyText(text: string, tools: ShareTools): Promise<ShareWay> {
  if (tools.writeText) {
    try {
      await tools.writeText(text);
      return 'copied';
    } catch {
      // Refused (no permission, not focused): try the old way below.
    }
  }
  return tools.legacyCopy?.(text) ? 'copied' : 'failed';
}

/** Sends the text through the system's share sheet where there is one, and copies it elsewhere. */
export async function sendText(text: string, tools: ShareTools): Promise<ShareWay> {
  if (tools.share) {
    try {
      await tools.share({ text });
      return 'shared';
    } catch (error) {
      // Closing the sheet is a choice, not a failure. Anything else falls back to copying.
      if (error instanceof Error && error.name === 'AbortError') return 'dismissed';
    }
  }
  return copyText(text, tools);
}
