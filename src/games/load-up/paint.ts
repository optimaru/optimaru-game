// The board as a picture, for the result card's image: the player's truck, and optimaru's under it when there is one.
// The page draws the board with elements (Board.tsx, board.css); this is the same drawing on a canvas, from the same
// layout and outlines, without what only a hand needs.
import { catalogEntry } from '@/games/catalog';
import type { BoardPicture } from '@/ui/game';
import type { MapPalette } from '@/ui/routeMapPaint';
import type { Box, Load } from './floor';
import { emptyCells, has, placeOf } from './floor';
import type { Rect, TruckLayout } from './layout';
import { labelIn, layoutPair, rectOn } from './layout';
import type { LoadUpAnswer, LoadUpInstance } from './model';
import { isUpward, truckPaths } from './truckPaths';
import { sizeName, wordsOf } from './words';

/** How one side is drawn: the player's boxes are tinted, optimaru's are solid. */
interface Side {
  name: string;
  color: string;
  solid: boolean;
}

/** The sizes of the labels (--text-2xs, --text-caption and --text-ui on the page). */
const LABEL = { s: 11, m: 13, l: 15 } as const;

function rounded(context: CanvasRenderingContext2D, { x, y, width, height }: Rect, radius: number): void {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

/** Words in the middle of a point, from left to right or from bottom to top. */
function write(context: CanvasRenderingContext2D, words: string, x: number, y: number, upward: boolean): void {
  context.save();
  context.translate(x, y);
  if (upward) context.rotate(-Math.PI / 2);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(words, 0, 0);
  context.restore();
}

/** Strokes across the empty cells, in one pattern from cell to cell. */
function hatch(context: CanvasRenderingContext2D, floor: Rect, cells: readonly Rect[], color: string): void {
  if (cells.length === 0) return;
  context.save();
  context.beginPath();
  for (const { x, y, width, height } of cells) context.rect(x, y, width, height);
  context.clip();
  context.strokeStyle = color;
  context.lineWidth = 1.75;
  context.beginPath();
  for (let x = floor.x; x < floor.x + floor.width + floor.height; x += 10) {
    context.moveTo(x, floor.y);
    context.lineTo(x - floor.height, floor.y + floor.height);
  }
  context.stroke();
  context.restore();
}

function paintBox(context: CanvasRenderingContext2D, at: Rect, words: string, palette: MapPalette, side: Side): void {
  const face = { x: at.x + 1.5, y: at.y + 1.5, width: at.width - 3, height: at.height - 3 };
  rounded(context, face, 3);
  context.fillStyle = palette.surface;
  context.fill();
  context.fillStyle = side.color;
  context.globalAlpha = side.solid ? 1 : 0.3;
  context.fill();
  context.globalAlpha = 1;
  if (!side.solid) {
    context.strokeStyle = side.color;
    context.lineWidth = 1.5;
    context.stroke();
  }
  const { scale, upward } = labelIn(at);
  context.fillStyle = side.solid ? palette.surface : palette.ink;
  context.font = `600 ${LABEL[scale]}px ${palette.font}`;
  write(context, words, at.x + at.width / 2, at.y + at.height / 2, upward);
}

function paintTruck(
  context: CanvasRenderingContext2D,
  layout: TruckLayout,
  truck: LoadUpInstance,
  loaded: readonly Load[],
  palette: MapPalette,
  side: Side
): void {
  const { frame, cell } = layout;
  const { cab, floor, ...paths } = truckPaths(layout, truck.cols, truck.rows);
  const line = (path: string, width: number, color: string, cap: CanvasLineCap = 'butt'): void => {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.lineCap = cap;
    context.lineJoin = 'round';
    context.stroke(new Path2D(path));
  };

  context.save();
  context.translate(frame.x, frame.y);
  line(paths.hitch, 6, palette.ink2);
  line(paths.mirrors, 3, palette.ink2, 'round');
  context.fillStyle = side.color;
  rounded(context, cab, cab.radius);
  context.fill();
  context.fillStyle = palette.surface;
  context.globalAlpha = 0.85;
  context.fill(new Path2D(paths.glass));
  context.globalAlpha = 1;
  context.font = `650 11px ${palette.font}`;
  write(context, side.name, paths.name.x, paths.name.y, isUpward(side.name));

  line(paths.grid, 1, palette.grid);
  const empty = emptyCells(truck, loaded);
  const holes: Rect[] = [];
  for (let y = 0; y < truck.rows; y++) {
    for (let x = 0; x < truck.cols; x++) {
      if (has(empty, x, y)) holes.push({ x: floor.x + x * cell, y: floor.y + y * cell, width: cell, height: cell });
    }
  }
  hatch(context, floor, holes, palette.wait);
  line(paths.walls, layout.wall, palette.ink2);
  for (const { path } of paths.doors) line(path, 3, palette.ink2, 'round');
  context.restore();

  for (const load of loaded) {
    const box = truck.boxes[load[0]] as Box;
    paintBox(context, rectOn(layout, box, placeOf(load)), sizeName(box), palette, side);
  }
}

export function paintBoard(
  context: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  { lang, instance, answer, rival, palette }: BoardPicture<LoadUpInstance, LoadUpAnswer>
): void {
  const words = wordsOf(lang);
  const color = palette.series[catalogEntry('load-up').series] ?? palette.ink;
  const mine: Side = { name: words.me, color, solid: false };
  const pair = layoutPair(box.width, box.height, instance);
  context.save();
  context.translate(box.x, box.y);
  if (rival) {
    const theirs: Side = { name: words.engine, color: palette.goInk, solid: true };
    paintTruck(context, pair.rival, instance, rival.loaded, palette, theirs);
  } else {
    // One truck stands in the middle.
    context.translate(0, (box.height - pair.mine.frame.height) / 2 - pair.mine.frame.y);
  }
  paintTruck(context, pair.mine, instance, answer.loaded, palette, mine);
  context.restore();
}
