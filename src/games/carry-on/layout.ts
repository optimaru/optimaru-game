// Where everything goes on Carry-On's board, for a box of any size: the page's board, the home page's, the share
// picture. In pixels of the box. The board on the page and the picture are both laid out by this.
import type { Block } from './view';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The sizes of what is on a card, in pixels; those of its words are steps of the type scale of
 * src/styles/tokens.css.
 */
export interface CardScale {
  id: 's' | 'slim' | 'm' | 'l';
  /** What a drawing keeps from the upper and the lower edge, and all that stands side by side from the other two. */
  pad: number;
  side: number;
  /** Letter size and line height. */
  name: readonly [number, number];
  value: readonly [number, number];
  weight: readonly [number, number];
  /** The width of the longest name there is, "Telescope". */
  longest: number;
  /** The width of the column of numbers beside a drawing: that of "88 pts". */
  numbers: number;
  /** As large as a drawing gets. */
  glyph: number;
  /**
   * Who took it: the tick of the player and the dot of optimaru, the width of each and its distance from the edges.
   * `clear` is what a drawing over the words keeps free of the card's sides. That or `pad` is so much that neither
   * touches it.
   */
  tick: number;
  dot: number;
  inset: number;
  clear: number;
}

export interface CardLayout {
  width: number;
  height: number;
  /** 'tall': the drawing stands over the words. 'wide': the drawing stands beside the numbers. */
  kind: 'tall' | 'wide';
  /** Whether there is room for the thing's name. */
  names: boolean;
  /**
   * The corner of the dot. The tick has the upper left one, and the dot the upper right one, unless the numbers reach
   * into it: then the lower left one.
   */
  dotAt: 'upper right' | 'lower left';
  /** The size of the drawing. */
  glyph: number;
  scale: CardScale;
}

export interface BoardLayout {
  width: number;
  height: number;
  /** The home page's box on a phone, a board on a phone, a board on a desktop. */
  density: 'tiny' | 'plain' | 'roomy';
  /** The line of words over the bag and its handle. */
  read: Rect;
  /** How far the handle stands up from the bag once it is packed. */
  handle: number;
  /** The bag. Its width is the weight limit, as long as nothing sticks out of it. */
  bag: Rect;
  /** Space between two cards; half of it still belongs to the nearest one. */
  gap: number;
  columns: number;
  card: CardLayout;
  /** One place per thing, in rows; the last row is centred. */
  cards: readonly Rect[];
}

const small: CardScale = {
  id: 's',
  pad: 5,
  side: 3,
  name: [11, 14],
  value: [16, 19],
  weight: [12, 15],
  longest: 52,
  numbers: 39,
  glyph: 48,
  tick: 9,
  dot: 7,
  inset: 3,
  clear: 11,
};
/** A narrow card with height to spare: larger numbers, and a drawing as wide as the card, under the tick. */
const slim: CardScale = {
  ...small,
  id: 'slim',
  pad: 12,
  value: [20, 25],
  weight: [13, 18],
  numbers: 44,
  clear: 5,
};
const medium: CardScale = {
  id: 'm',
  pad: 8,
  side: 6,
  name: [13, 18],
  value: [20, 25],
  weight: [13, 18],
  longest: 61,
  numbers: 47,
  glyph: 64,
  tick: 12,
  dot: 8,
  inset: 6,
  clear: 15,
};
const large: CardScale = {
  id: 'l',
  pad: 12,
  side: 10,
  name: [15, 21],
  value: [26, 32],
  weight: [15, 21],
  longest: 71,
  numbers: 58,
  glyph: 88,
  tick: 15,
  dot: 10,
  inset: 8,
  clear: 20,
};

/** What a drawing and the numbers beside it keep between them on a wide card. */
export const BESIDE = 4;
/** A table is laid out so that no drawing is smaller than this, if there is a way. */
const LEAST_GLYPH = 18;
/** What the words beside a drawing keep from the upper and the lower edge of the card, at least. */
const LEAST_AIR = 3;
/** What the tick and the dot keep from a name in their line, or from a drawing between them, on a wide card. */
const MARK_AIR = 1;
/** What a finger needs of a card's width, whatever is on it. */
const LEAST_WIDTH = 44;
/** The width over the height of a card at its best. */
const IDEAL = { tall: 0.72, wide: 1.35 } as const;
/**
 * What a name on the card is worth, in pixels of the drawing, and what empty places in the last row cost: two of them
 * four times as much as one.
 */
const NAME_WORTH = 8;
const HOLE_COST = 3;

/** The sizes a card of this size can take. */
function scaleFor(width: number, height: number): CardScale {
  if (width >= 124 && height >= 168) return large;
  if (width >= 84) return height >= 118 ? medium : small;
  return width >= 54 && height >= 124 ? slim : small;
}

/** The height for a drawing between the tick, over it, and the dot, under it. The dot is the higher one of the two. */
const betweenMarks = (height: number, { inset, dot }: CardScale): number => height - 2 * (inset + dot + MARK_AIR);

/** A card of this size and kind, or null when its content does not fit. */
function cardOf(kind: CardLayout['kind'], width: number, height: number): CardLayout | null {
  const scale = scaleFor(width, height);
  const words = scale.value[1] + scale.weight[1];
  const glyph = (names: boolean): number => {
    const name = names ? scale.name[1] : 0;
    if (kind === 'tall') {
      return Math.min(scale.glyph, width - 2 * scale.clear, height - 2 * scale.pad - name - words);
    }
    if (name + words > height - 2 * LEAST_AIR) return 0;
    const high = names ? height - 2 * scale.pad - name : betweenMarks(height, scale);
    return Math.min(scale.glyph, width - 2 * scale.side - BESIDE - scale.numbers, high);
  };
  const beside = kind === 'wide' ? scale.inset + Math.max(scale.tick, scale.dot) + MARK_AIR : 0;
  const names = glyph(true) >= 22 && scale.longest + 2 * beside <= width;
  const size = Math.floor(glyph(names));
  const dotAt = kind === 'tall' || names ? 'upper right' : 'lower left';
  return size < LEAST_GLYPH ? null : { width, height, kind, names, dotAt, glyph: size, scale };
}

/** How good a table is: large drawings, names, cards that are neither poles nor ribbons, and a full last row. */
function merit({ kind, width, height, glyph, names }: CardLayout, holes: number): number {
  const slant = Math.abs(Math.log(width / height / IDEAL[kind]));
  return glyph + (names ? NAME_WORTH : 0) - 12 * slant - HOLE_COST * holes * holes;
}

export function layoutBoard(things: number, width: number, height: number): BoardLayout {
  const tiny = height < 345;
  const roomy = width >= 480 && height >= 480;
  const pad = tiny ? 8 : roomy ? 16 : 10;
  const gap = tiny ? 4 : roomy ? 8 : 6;
  const inner = width - 2 * pad;
  const read = { x: pad, y: tiny ? 4 : roomy ? 12 : 8, width: inner, height: tiny ? 17 : roomy ? 24 : 19 };
  const handle = tiny ? 6 : roomy ? 12 : 9;
  const bag = {
    x: pad,
    y: read.y + read.height + 2 + handle,
    width: inner,
    height: tiny ? 30 : Math.round(Math.min(84, Math.max(38, height * 0.115))),
  };
  const top = bag.y + bag.height + (tiny ? 7 : roomy ? 16 : 10);
  const space = height - pad - top;

  let card: CardLayout | null = null;
  let columns = 0;
  let best = -Infinity;
  for (let c = 2; c <= things; c++) {
    const rows = Math.ceil(things / c);
    const w = (inner - (c - 1) * gap) / c;
    const h = (space - (rows - 1) * gap) / rows;
    if (w < LEAST_WIDTH) break;
    // No thing gets a row to itself.
    if (things % c === 1) continue;
    for (const kind of ['tall', 'wide'] as const) {
      const next = cardOf(kind, w, h);
      const worth = next ? merit(next, c * rows - things) : -Infinity;
      if (worth > best) {
        card = next;
        columns = c;
        best = worth;
      }
    }
  }
  if (!card) {
    // The smallest phones, 320 pixels wide, with 20 things or on the home page: small drawings beside the numbers.
    columns = Math.max(1, Math.min(things, Math.floor((inner + gap) / (56 + gap))));
    const rows = Math.ceil(things / columns);
    const w = (inner - (columns - 1) * gap) / columns;
    const h = (space - (rows - 1) * gap) / rows;
    card = {
      width: w,
      height: h,
      kind: 'wide',
      names: false,
      dotAt: 'lower left',
      glyph: Math.floor(Math.max(12, Math.min(LEAST_GLYPH, w - BESIDE - small.numbers - 2, betweenMarks(h, small)))),
      scale: small,
    };
  }

  const cards: Rect[] = [];
  for (let i = 0; i < things; i++) {
    const row = Math.floor(i / columns);
    const inRow = Math.min(columns, things - row * columns);
    const rowWidth = inRow * card.width + (inRow - 1) * gap;
    cards.push({
      x: pad + (inner - rowWidth) / 2 + (i - row * columns) * (card.width + gap),
      y: top + row * (card.height + gap),
      width: card.width,
      height: card.height,
    });
  }
  const density = tiny ? 'tiny' : roomy ? 'roomy' : 'plain';
  return { width, height, density, read, handle, bag, gap, columns, card, cards };
}

export interface CardLines {
  /** The upper edge of the drawing. */
  glyph: number;
  /** The middle of every line of words; null for a name there is no room for. */
  name: number | null;
  value: number;
  weight: number;
}

/**
 * Where the parts of a card stand, from its upper edge: everything together in the middle. The page's cards come out
 * the same by the rules of carry-on.css; this is for the picture.
 */
export function cardLines({ kind, height, names, glyph, scale }: CardLayout): CardLines {
  const [name, value, weight] = [names ? scale.name[1] : 0, scale.value[1], scale.weight[1]];
  const body = kind === 'tall' ? glyph + name + value + weight : name + Math.max(glyph, value + weight);
  const top = (height - body) / 2;
  if (kind === 'tall') {
    const words = top + glyph;
    return {
      glyph: top,
      name: names ? words + name / 2 : null,
      value: words + name + value / 2,
      weight: words + name + value + weight / 2,
    };
  }
  const middle = top + name + (body - name) / 2;
  const numbers = middle - (value + weight) / 2;
  return {
    glyph: middle - glyph / 2,
    name: names ? top + name / 2 : null,
    value: numbers + value / 2,
    weight: numbers + value + weight / 2,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Inside the bag

/** The wall of the bag and the air inside it, in pixels. */
const WALL = 4;
/** Between two things that lie side by side, or one over the other. */
const SEAM = 2;

export interface BagScale {
  /** Pixels per 100 g. */
  unit: number;
  /** Where the first thing begins, from the left edge of the bag. */
  start: number;
  /** How wide the bag itself is drawn: narrower than its place when something sticks out of it. */
  width: number;
}

/** The bag as wide as its place, or, when its things reach beyond the limit, the things as wide as its place. */
export function bagScale(bag: Rect, limit: number, end: number): BagScale {
  const unit = (bag.width - 2 * WALL) / Math.max(limit, end);
  return { unit, start: WALL, width: limit * unit + 2 * WALL };
}

/** Where a block lies, from the bag's upper left corner. */
export function blockRect(bag: Rect, { unit, start }: BagScale, block: Block): Rect {
  const high = bag.height - 2 * WALL;
  const half = Math.floor((high - SEAM) / 2);
  return {
    x: start + block.from * unit,
    y: block.lane === 'lower' ? bag.height - WALL - half : WALL,
    width: Math.max(2, block.weight * unit - SEAM),
    height: block.lane === 'whole' ? high : half,
  };
}

/** The size of the drawing on a block, or 0 where there is no room for one. */
export function blockGlyph({ width, height }: Rect): number {
  const size = Math.floor(Math.min(width - 2, height - 2, 34));
  return size < 12 ? 0 : size;
}

/** The card next to `from` in a direction (the arrow keys), or `from` itself at the edge of the table. */
export function neighbour(
  { cards, columns }: BoardLayout,
  from: number,
  step: 'left' | 'right' | 'up' | 'down'
): number {
  if (step === 'left') return Math.max(0, from - 1);
  if (step === 'right') return Math.min(cards.length - 1, from + 1);
  const row = Math.floor(from / columns) + (step === 'up' ? -1 : 1);
  const at = cards[from];
  let best = from;
  let bestDistance = Infinity;
  // The last row may be shorter, and stands in the middle: the nearest card of it.
  for (let i = Math.max(0, row * columns); i < Math.min(cards.length, (row + 1) * columns); i++) {
    const distance = Math.abs((cards[i] as Rect).x - (at as Rect).x);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  }
  return best;
}
