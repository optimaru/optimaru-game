// Carry-On's board as a picture, for the result card: the bag and the table as they stand when a board is over, with
// optimaru's bag beside the player's when there is one. Laid out like the board on the page (layout.ts, view.ts) and
// drawn in the looks of carry-on.css.
import { catalogEntry } from '@/games/catalog';
import type { BoardPicture } from '@/ui/game';
import { BLOCK_LINE, GLYPH_BOX, GLYPH_LINE, TICK, glyphs } from './glyphs';
import type { Rect } from './layout';
import { BESIDE, bagScale, blockGlyph, blockRect, cardLines, layoutBoard } from './layout';
import type { CarryOnAnswer, CarryOnInstance, TableThing } from './model';
import { kilos, valueOfBag, weightOf } from './model';
import type { ThingKind } from './things';
import { compareBags, oneBag, sameBag, twoBags } from './view';
import { nameOf, words } from './words';

/** The corners: those of --radius and --board-radius in src/styles/tokens.css. */
const ROUND = 3;
const BAG_ROUND = 6;
/** Half the width of the bag's handle. */
const HANDLE = 28;

export function paintBoard(
  context: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  { lang, who, instance, answer, rival, palette }: BoardPicture<CarryOnInstance, CarryOnAnswer>
): void {
  const t = words[lang];
  // "Me", or another word where optimaru filled in a part of the bag.
  const me = who ?? t.me;
  const layout = layoutBoard(instance.things.length, box.width, box.height);
  const { bag, card, read } = layout;
  const { scale } = card;
  const mine = answer.taken;
  const theirs = rival && !sameBag(mine, rival.taken) ? rival.taken : null;
  const view = theirs ? twoBags(instance, mine, theirs) : oneBag(instance, mine, rival ? 'both' : 'mine');
  // One bag that both packed is optimaru's green; of two, what is in both belongs to neither side.
  const ground = {
    mine: palette.series[catalogEntry('carry-on').series] ?? palette.ink,
    rival: palette.goInk,
    both: theirs ? palette.ink2 : palette.goInk,
  };

  // ---- what is drawn more than once ----
  const font = (size: number, weight: number): string => `${weight} ${size}px ${palette.font}`;
  const widthOf = (what: string, size: number, weight: number): number => {
    context.font = font(size, weight);
    return context.measureText(what).width;
  };
  /** Words whose capital letters have their middle on y. */
  const write = (
    what: string,
    x: number,
    y: number,
    style: { size: number; weight: number; color: string; align?: CanvasTextAlign }
  ): void => {
    context.font = font(style.size, style.weight);
    context.fillStyle = style.color;
    context.textAlign = style.align ?? 'left';
    context.textBaseline = 'alphabetic';
    context.fillText(what, x, y + style.size * 0.36);
  };
  const outline = ({ x, y, width, height }: Rect, radius: number): void => {
    context.beginPath();
    context.roundRect(x, y, width, height, radius);
  };
  /** Line art made in a box of its own, with its upper left corner on (x, y). */
  const lineArt = (path: string, x: number, y: number, zoom: number, weight: number, color: string): void => {
    context.save();
    context.translate(x, y);
    context.scale(zoom, zoom);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.lineWidth = weight;
    context.strokeStyle = color;
    context.stroke(new Path2D(path));
    context.restore();
  };
  const dot = (x: number, y: number, radius: number, color: string): void => {
    context.beginPath();
    context.arc(x, y, radius, 0, 2 * Math.PI);
    context.fillStyle = color;
    context.fill();
  };
  const drawing = (kind: ThingKind, x: number, y: number, size: number, weight: number, color: string): void => {
    const zoom = size / GLYPH_BOX;
    lineArt(glyphs[kind].line, x, y, zoom, weight, color);
    for (const [cx, cy, radius] of glyphs[kind].dots ?? []) dot(x + cx * zoom, y + cy * zoom, radius * zoom, color);
  };
  const tick = (x: number, y: number, width: number, color: string): void =>
    lineArt(TICK.line, x, y, width / TICK.width, TICK.weight, color);

  context.save();
  context.translate(box.x, box.y);

  // ---- the line over the bag ----
  const y = read.y + read.height / 2;
  const left = read.x + 2;
  const right = read.x + read.width - 2;
  if (theirs) {
    const { onlyMine, onlyRival } = compareBags(mine, theirs);
    const points = (things: readonly number[]): string => t.points(valueOfBag(instance, things));
    const [size, plain, strong] = [13, 500, 650];
    const mineWords = `${me === t.me ? t.onlyMe : me} `;
    tick(left, y - 4.5, 11, ground.mine);
    write(mineWords, left + 15, y, { size, weight: plain, color: ground.mine });
    const mineAt = left + 15 + widthOf(mineWords, size, plain);
    write(points(onlyMine), mineAt, y, { size, weight: strong, color: ground.mine });
    const rivalAt = right - widthOf(points(onlyRival), size, strong);
    const rivalWords = `${t.onlyEngine} `;
    write(points(onlyRival), rivalAt, y, { size, weight: strong, color: ground.rival });
    const wordsAt = rivalAt - widthOf(rivalWords, size, plain);
    write(rivalWords, wordsAt, y, { size, weight: plain, color: ground.rival });
    dot(wordsAt - 8, y, 4, ground.rival);
  } else {
    const load = weightOf(instance, mine);
    const room = instance.limit - load;
    const weights = `${(load / 10).toFixed(1)} / ${kilos(instance.limit, lang)}`;
    write(weights, left, y, { size: 13, weight: 500, color: palette.ink2 });
    const rest = room === 0 ? t.full : t.left(kilos(room, lang));
    write(rest, right, y, { size: 16, weight: 650, color: palette.ink, align: 'right' });
  }

  // ---- the bag ----
  const inside = bagScale(bag, instance.limit, view.end);
  for (const block of view.blocks) {
    const at = blockRect(bag, inside, block);
    const [x, top] = [bag.x + at.x, bag.y + at.y];
    outline({ ...at, x, y: top }, ROUND);
    context.fillStyle = ground[block.owner];
    context.fill();
    const size = blockGlyph(at);
    const { kind } = instance.things[block.thing] as TableThing;
    if (size > 0) {
      drawing(kind, x + (at.width - size) / 2, top + (at.height - size) / 2, size, BLOCK_LINE, palette.surface);
    }
  }
  context.strokeStyle = palette.ink;
  context.lineWidth = 2;
  outline({ x: bag.x + 1, y: bag.y + 1, width: inside.width - 2, height: bag.height - 2 }, BAG_ROUND - 1);
  context.stroke();
  const [from, to] = [bag.x + inside.width / 2 - HANDLE + 1, bag.x + inside.width / 2 + HANDLE - 1];
  const above = bag.y - layout.handle + 1;
  context.beginPath();
  context.moveTo(from, bag.y);
  context.arcTo(from, above, to, above, BAG_ROUND - 1);
  context.arcTo(to, above, to, bag.y, BAG_ROUND - 1);
  context.lineTo(to, bag.y);
  context.stroke();

  // ---- the table ----
  const lines = cardLines(card);
  instance.things.forEach((thing, i) => {
    const at = layout.cards[i] as Rect;
    const owner = view.owners[i] ?? null;
    const filled = owner !== null && (owner !== 'both' || theirs === null);
    const ink = filled ? palette.surface : owner ? palette.ink : palette.muted;
    const quiet = filled ? palette.surface : owner ? palette.ink2 : palette.muted;
    context.save();
    context.translate(at.x, at.y);

    outline({ x: 0.5, y: 0.5, width: at.width - 1, height: at.height - 1 }, ROUND);
    context.fillStyle = filled ? ground[owner] : palette.board;
    context.fill();
    context.strokeStyle = filled ? ground[owner] : owner ? palette.ink2 : palette.grid;
    context.lineWidth = 1;
    context.stroke();

    // The number and its unit stand together, in the middle under a drawing or at the left beside one.
    const [valueSize, unitSize, weightSize] = [scale.value[0], scale.name[0], scale.weight[0]];
    const value = String(thing.value);
    const weight = kilos(thing.weight, lang);
    const numberWidth = widthOf(value, valueSize, 700);
    const valueWidth = numberWidth + 2 + widthOf(t.unit, unitSize, 550);
    const numbersWidth = Math.max(valueWidth, widthOf(weight, weightSize, 500));
    const middle = at.width / 2;
    const tall = card.kind === 'tall';
    const start = middle - (card.glyph + BESIDE + numbersWidth) / 2;
    const numbers = start + card.glyph + BESIDE;
    const valueAt = tall ? middle - valueWidth / 2 : numbers;

    const color = owner ? ink : palette.idle;
    drawing(thing.kind, tall ? middle - card.glyph / 2 : start, lines.glyph, card.glyph, GLYPH_LINE, color);
    if (lines.name !== null) {
      const taker = theirs === null ? null : owner === 'mine' ? me : owner === 'rival' ? t.engine : null;
      const style = { size: scale.name[0], weight: taker ? 700 : 500, color: quiet, align: 'center' as const };
      write(taker ?? nameOf(instance, i, lang), middle, lines.name, style);
    }
    write(value, valueAt, lines.value, { size: valueSize, weight: 700, color: ink });
    // On the baseline of the number.
    const unitAt = lines.value + (valueSize - unitSize) * 0.36;
    write(t.unit, valueAt + numberWidth + 2, unitAt, { size: unitSize, weight: 550, color: ink });
    write(weight, tall ? middle : numbers, lines.weight, {
      size: weightSize,
      weight: 500,
      color: quiet,
      align: tall ? 'center' : 'left',
    });

    if (owner === 'mine' || owner === 'both') tick(scale.inset, scale.inset, scale.tick, ink);
    if (owner === 'rival' || (owner === 'both' && rival)) {
      const near = scale.inset + scale.dot / 2;
      if (card.dotAt === 'upper right') dot(at.width - near, near, scale.dot / 2, ink);
      else dot(near, at.height - near, scale.dot / 2, ink);
    }
    context.restore();
  });
  context.restore();
}
