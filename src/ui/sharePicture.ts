// The result as a picture: the board with both answers, the rank, both numbers and both times. Drawn on a
// canvas in the colours of the page's theme, from the same data as the result card; the board is drawn by
// the game itself (`paint` in src/ui/game.ts), and a game without it gets the numbers alone.
import type { Lang } from '@/i18n';
import { formatClock, formatEngineTime } from '@/lib/format';
import type { PlayResult } from '@/lib/result';
import { formatPercent, rankName } from '@/lib/scoring';
import type { AnyGame } from './game';
import type { MapPalette } from './routeMapPaint';
import { readPalette } from './routeMapPaint';
import { shellText } from './shellText';

export interface SharePicture {
  lang: Lang;
  /** The shell's root element: the theme and the player's colour are read from it. */
  element: Element;
  site: string;
  /** The game's page. */
  address: URL;
  title: string;
  /** Which board it was: "#12 · Jan 4, 2027". */
  name: string;
  result: PlayResult;
  format: (value: number) => string;
  /** Width / height of the board. */
  aspect: number;
  paint?: { draw: NonNullable<AnyGame['paint']>; instance: unknown; answer: unknown; rival: unknown };
}

const WIDTH = 1080;
const MARGIN = 64;
const INNER = WIDTH - 2 * MARGIN;
/** The board's height at most, so a tall board leaves room for the numbers. */
const BOARD_MAX = 820;
/** The board is drawn as if it stood on a page this many times smaller, so its marks have their usual size. */
const BOARD_SCALE = 2;

interface Side {
  who: string;
  value: string;
  time: string;
  color: string;
}

/** The words for the player's side of the picture. */
const whose = (lang: Lang, { outcome }: PlayResult): string =>
  outcome === 'joint' ? shellText[lang].together : shellText[lang].pictureMe;

function sides(input: SharePicture, palette: MapPalette, mine: string): Side[] {
  const { lang, result, format } = input;
  const t = shellText[lang];
  const list: Side[] = [];
  if (result.value !== null) {
    const who = whose(lang, result);
    list.push({ who, value: format(result.value), time: formatClock(result.timeMs), color: mine });
  }
  if (result.par !== null && result.engine) {
    const time = formatEngineTime(result.engine.elapsedMs, lang);
    list.push({ who: t.engine, value: format(result.par), time, color: palette.go });
  }
  return list;
}

/** The result in one line, told to the friend who gets the picture: not "you tied", as the card says. */
function told(lang: Lang, result: PlayResult): string {
  const t = shellText[lang];
  if (result.outcome === 'behind') return t.headBehind(formatPercent(result.gap ?? 0, lang));
  if (result.outcome === 'joint') return t.pictureJoint;
  if (result.outcome === 'tie' || result.outcome === 'beat') {
    return rankName({ rank: 5, outcome: result.outcome }, lang);
  }
  return result.value === null ? t.pictureSeen : t.pictureSolo;
}

export async function makeSharePicture(input: SharePicture): Promise<File> {
  const { lang, result, paint } = input;
  const palette = readPalette(input.element);
  const mine = getComputedStyle(input.element).getPropertyValue('--gs-mine').trim() || palette.ink;
  const both = sides(input, palette, mine);
  const words = told(lang, result);
  const asked = result.asked ? shellText[lang].pictureAsked(result.asked) : '';
  const link = input.address.host + input.address.pathname.replace(/\/$/, '');
  const font = (weight: number, size: number): string => `${weight} ${size}px ${palette.font}`;

  // The web font comes in slices: ask for the ones these words need, or the canvas draws a fallback.
  const text = [
    input.site,
    input.title,
    input.name,
    words,
    asked,
    link,
    ...both.flatMap((side) => Object.values(side)),
  ];
  await Promise.all([500, 650].map((weight) => document.fonts.load(font(weight, 40), text.join(' ')))).catch(() => []);

  const boardHeight = paint ? Math.min(BOARD_MAX, Math.round(INNER / input.aspect)) : 0;
  const boardWidth = paint ? Math.min(INNER, Math.round(boardHeight * input.aspect)) : 0;
  const top = MARGIN + 60;
  const scores = top + (paint ? 36 + boardHeight : 0) + 56;
  const height = scores + (result.rank > 0 ? 64 : 0) + 72 + (asked ? 48 : 0) + 190 + MARGIN;

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser has no 2D canvas.');
  const write = (
    what: string,
    x: number,
    y: number,
    style: { weight?: number; size: number; color: string; align?: CanvasTextAlign }
  ): void => {
    context.font = font(style.weight ?? 500, style.size);
    context.fillStyle = style.color;
    context.textAlign = style.align ?? 'left';
    context.textBaseline = 'alphabetic';
    context.fillText(what, x, y);
  };

  context.fillStyle = palette.surface;
  context.fillRect(0, 0, WIDTH, height);
  write(input.title, MARGIN, top - 8, { weight: 650, size: 56, color: palette.ink });
  write(input.name, WIDTH - MARGIN, top - 8, { size: 32, color: palette.muted, align: 'right' });

  if (paint) {
    const x = (WIDTH - boardWidth) / 2;
    const y = top + 36;
    context.save();
    context.translate(x, y);
    context.fillStyle = palette.board;
    context.fillRect(0, 0, boardWidth, boardHeight);
    context.scale(BOARD_SCALE, BOARD_SCALE);
    paint.draw(
      context,
      { x: 0, y: 0, width: boardWidth / BOARD_SCALE, height: boardHeight / BOARD_SCALE },
      {
        lang,
        instance: paint.instance,
        answer: paint.answer,
        rival: paint.rival,
        who: whose(lang, result),
        palette,
      }
    );
    context.restore();
    context.strokeStyle = palette.grid;
    context.lineWidth = 2;
    context.strokeRect(x, y, boardWidth, boardHeight);
  }

  let y = scores;
  if (result.rank > 0) {
    const size = 44;
    context.lineWidth = 4;
    for (let place = 1; place <= 5; place++) {
      const on = place <= result.rank;
      const color = result.rank === 5 ? palette.goInk : on ? palette.ink2 : palette.idle;
      const x = MARGIN + (place - 1) * (size + 10);
      context.strokeStyle = color;
      context.strokeRect(x + 2, y + 2, size - 4, size - 4);
      context.fillStyle = color;
      if (on) context.fillRect(x, y, size, size);
    }
    y += 64;
  }
  write(words, MARGIN, y + 50, { weight: 650, size: 48, color: palette.ink });
  y += 72;
  if (asked) {
    write(asked, MARGIN, y + 34, { size: 32, color: palette.ink2 });
    y += 48;
  }

  const gutter = 32;
  const column = (INNER - gutter) / 2;
  both.forEach((side, index) => {
    const x = MARGIN + index * (column + gutter);
    context.fillStyle = side.color;
    context.fillRect(x, y + 18, column, 6);
    write(side.who, x, y + 66, { weight: 600, size: 28, color: palette.ink2 });
    write(side.value, x, y + 124, { weight: 650, size: 54, color: palette.ink });
    write(side.time, x + column, y + 124, { size: 32, color: palette.muted, align: 'right' });
  });
  write(link, MARGIN, y + 190, { size: 28, color: palette.muted });
  write(input.site, WIDTH - MARGIN, y + 190, { weight: 650, size: 28, color: palette.ink2, align: 'right' });

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The picture could not be written.');
  const slug = `${input.address.pathname.split('/').filter(Boolean).at(-1) ?? 'result'}-${input.name.replace(/[^0-9a-z]+/gi, '-')}`;
  return new File([blob], `optimaru-${slug.replace(/-+/g, '-').replace(/-$/, '').toLowerCase()}.png`, {
    type: 'image/png',
  });
}
