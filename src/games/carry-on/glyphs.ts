// The line drawings of the things, in the manner of the optimaru mark and of the games' own marks
// (src/components/GameGlyph.astro): a 64-unit box, lines of 4 units with round caps and joins, and filled round
// nodes. Plain path data, so the board draws them as SVG and the share picture on a canvas.
import type { ThingKind } from './things';

export interface Glyph {
  /** SVG path data, stroked. */
  line: string;
  /** Filled round nodes: x, y, radius. */
  dots?: ReadonlyArray<readonly [number, number, number]>;
}

/** The box the drawings are made in, and the width of their lines, in the box's units: on a card, on a block. */
export const GLYPH_BOX = 64;
export const GLYPH_LINE = 4;
export const BLOCK_LINE = 4.5;

/** The player's tick beside a drawing: who took a thing. Its box is as large as the ink of the line in it. */
export const TICK = { width: 11.4, height: 9.4, line: 'M1.2 5.2l3 3l6-7', weight: 2.4 } as const;

export const glyphs: Record<ThingKind, Glyph> = {
  umbrella: {
    line: 'M8 36a24 24 0 0 1 48 0c-5-5-11-5-16 0c-5-5-11-5-16 0c-5-5-11-5-16 0ZM32 36v15a6 6 0 0 1-12 0',
    dots: [[32, 8, 4]],
  },
  book: {
    line: 'M50 54H18a7 7 0 0 1 0-14h32V8H18a7 7 0 0 0-7 7v32',
    dots: [[31, 24, 4.5]],
  },
  camera: {
    line: 'M8 22a4 4 0 0 1 4-4h9l4-7h14l4 7h9a4 4 0 0 1 4 4v26a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4ZM43 34a11 11 0 1 1-22 0a11 11 0 0 1 22 0Z',
    dots: [[32, 34, 4.5]],
  },
  headset: {
    line: 'M11 40v-8a21 21 0 0 1 42 0v8M11 36h5a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4h-1a4 4 0 0 1-4-4ZM53 36h-5a4 4 0 0 0-4 4v8a4 4 0 0 0 4 4h1a4 4 0 0 0 4-4ZM53 48c0 7-6 10-15 10',
    dots: [[36, 58, 4]],
  },
  mug: {
    line: 'M12 22h32v22a10 10 0 0 1-10 10H22a10 10 0 0 1-10-10ZM44 27h4a7 7 0 0 1 0 14h-4M22 7v7M34 7v7',
    dots: [[28, 38, 4.5]],
  },
  clock: {
    line: 'M51 37a19 19 0 1 1-38 0a19 19 0 0 1 38 0ZM32 27v10l7 5M8 19l10-10M56 19L46 9M19 52l-5 6M45 52l5 6',
    dots: [[32, 9, 4]],
  },
  teapot: {
    line: 'M16 31h28c3 4 5 7 5 12c0 9-7 14-19 14S11 52 11 43c0-5 2-8 5-12ZM21 31c1-8 17-8 18 0M48 38c7 0 4-12 11-14M12 37c-8-3-9 11 1 14',
    dots: [[30, 20, 4]],
  },
  lamp: {
    line: 'M22 8h20l9 22H13ZM32 30v26M20 56h24M43 30v6',
    dots: [[43, 40, 4]],
  },
  shoes: {
    line: 'M7 24v22a5 5 0 0 0 5 5h41a4 4 0 0 0 4-4c0-8-6-10-13-12L31 19c-4 6-9 8-14 8a17 17 0 0 1-10-3ZM7 42h49M31 32l6-5',
  },
  radio: {
    line: 'M8 28a4 4 0 0 1 4-4h40a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4ZM16 24L44 8M31 40a8 8 0 1 1-16 0a8 8 0 0 1 16 0ZM40 34h8',
    dots: [[44, 46, 4]],
  },
  laptop: {
    line: 'M13 40V16a4 4 0 0 1 4-4h30a4 4 0 0 1 4 4v24L58 52H6L13 40h38',
    dots: [[32, 26, 4.5]],
  },
  guitar: {
    line: 'M39 25c3 3 4 8 1 11c-2 2-3 4-3 7c0 5-1 8-4 11c-6 5-14 5-20-1s-6-14-1-20c3-3 6-4 11-4c3 0 5-1 7-3c3-3 6-4 9-1ZM39 25L54 10M49 6l9 9',
    dots: [[24, 41, 4.5]],
  },
  tent: {
    line: 'M32 12L6 54h52ZM32 31L22 54M32 31l10 23',
    dots: [[32, 10, 4]],
  },
  scooter: {
    line: 'M19 48h16c6 0 9-3 11-8M34 9h8l8 34',
    dots: [
      [13, 51, 6],
      [51, 51, 6],
    ],
  },
  pan: {
    line: 'M7 34h38v4a13 13 0 0 1-13 13H20A13 13 0 0 1 7 38ZM45 36l13-5M19 25c-4-5 4-7 0-13M32 25c-4-5 4-7 0-13',
  },
  shirt: {
    line: 'M23 9L8 17l6 14 7-3v28h22V28l7 3 6-14-15-8a9 9 0 0 1-18 0Z',
    dots: [[32, 33, 4]],
  },
  flask: {
    line: 'M24 8h16v10H24ZM19 25a7 7 0 0 1 7-7h12a7 7 0 0 1 7 7v27a4 4 0 0 1-4 4H23a4 4 0 0 1-4-4ZM19 31h26',
    dots: [[32, 43, 4.5]],
  },
  lantern: {
    line: 'M18 24C16 4 48 4 46 24M15 24h34M20 24v22M44 24v22M14 46h36v10H14Z',
    dots: [[32, 36, 5]],
  },
  cactus: {
    line: 'M18 44h28l-4 13H22ZM26 44V17a6 6 0 0 1 12 0v27M26 36h-5a6 6 0 0 1-6-6v-6M38 32h5a6 6 0 0 0 6-6v-6',
    dots: [[32, 9, 4.5]],
  },
  globe: {
    line: 'M46 26a17 17 0 1 1-34 0a17 17 0 0 1 34 0ZM29 9c-9 9-9 25 0 34c9-9 9-25 0-34M12 26h34M51 10a27 27 0 0 1-38 38M34 53v5M22 58h24',
  },
  drum: {
    line: 'M55 20c0 5-10 9-23 9S9 25 9 20s10-9 23-9s23 4 23 9ZM9 20v26c0 5 10 9 23 9s23-4 23-9V20M20 28v25M44 28v25',
  },
  jam: {
    line: 'M17 8h30v9H17ZM20 17c-7 3-9 8-9 14v19a6 6 0 0 0 6 6h30a6 6 0 0 0 6-6V31c0-6-2-11-9-14M25 41c1-7 5-10 10-11c0 4 2 8 4 11',
    dots: [
      [25, 43, 4.5],
      [39, 43, 4.5],
    ],
  },
  candle: {
    line: 'M32 6c5 6 7 8 7 12a7 7 0 0 1-14 0c0-4 2-6 7-12ZM24 33h16v21H24ZM12 54h34a7 7 0 1 0 0-10',
  },
  ball: {
    line: 'M55 32a23 23 0 1 1-46 0a23 23 0 0 1 46 0ZM9 32h46M32 9v46M17 15c8 9 8 25 0 34M47 15c-8 9-8 25 0 34',
  },
  kite: {
    line: 'M40 6L57 24L31 42L16 14ZM40 6L31 42M16 14l41 10M31 42c-1 7-9 4-12 9',
    dots: [[13, 55, 4.5]],
  },
  telescope: {
    line: 'M8 30L43 14l6 13L14 43ZM43 14l7-4 8 18-9 3M29 36L19 58M29 36l12 22',
    dots: [[29, 37, 4.5]],
  },
  teddy: {
    line: 'M51 38a19 19 0 1 1-38 0a19 19 0 0 1 38 0ZM15 27a8 8 0 1 1 11-9M49 27a8 8 0 1 0-11-9',
    dots: [
      [32, 42, 4.5],
      [24, 33, 2.8],
      [40, 33, 2.8],
    ],
  },
  toaster: {
    line: 'M8 28a8 8 0 0 1 8-8h32a8 8 0 0 1 8 8v22a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4ZM18 20v-6a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v6M18 32h18',
    dots: [[47, 38, 4]],
  },
};
