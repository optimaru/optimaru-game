// The finished board as a picture, for the result card: what Board.tsx shows once the attempt is over, drawn on a canvas
// from the same scene and the same geometry.
import { catalogEntry } from '@/games/catalog';
import type { Point } from '@/lib/geometry';
import { pathOf } from '@/lib/geometry';
import type { BoardPicture } from '@/ui/game';
import type { Place } from './geometry';
import { centreOf, curveOf, layoutBoard, noteSize, placeNotes, routerOf, tagDrop, wallsOf } from './geometry';
import { names } from './names';
import type { SeatPlanAnswer, SeatPlanInstance } from './plan';
import { endScene, verdictOf } from './scene';
import { boardText } from './words';

export function paintBoard(
  context: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  { lang, instance, answer, rival, palette }: BoardPicture<SeatPlanInstance, SeatPlanAnswer>
): void {
  const layout = layoutBoard(box.width, box.height, instance.rows);
  const scene = endScene(instance, answer.rooms, rival && rival.rooms, 'both');
  const route = routerOf(layout);
  const player = palette.series[catalogEntry('seat-plan').series] ?? palette.ink;
  const [team, teamInk] = scene.whose === 'theirs' ? [palette.go, palette.goInk] : [player, player];
  const nameOf = (index: number): string => names[lang][instance.teams[index] as number] as string;

  const write = (what: string, at: Point, size: number, color: string): void => {
    context.font = `600 ${size}px ${palette.font}`;
    context.fillStyle = color;
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    // The middle of a capital letter, not of the line, stands on the point.
    context.fillText(what, at.x, at.y + size * 0.36);
  };
  const plate = (
    at: Point,
    width: number,
    height: number,
    radius: number,
    fill: string,
    border: string,
    dashed = false
  ): void => {
    context.beginPath();
    context.roundRect(at.x - width / 2, at.y - height / 2, width, height, radius);
    context.fillStyle = fill;
    context.fill();
    context.strokeStyle = border;
    context.lineWidth = 1.5;
    context.setLineDash(dashed ? [4, 3] : []);
    context.stroke();
    context.setLineDash([]);
  };

  context.save();
  context.translate(box.x, box.y);

  context.strokeStyle = palette.grid;
  context.lineWidth = 1.5;
  for (const [x1, y1, x2, y2] of wallsOf(layout)) {
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }

  const placeOf = (index: number): Place => scene.tiles[index]?.place as Place;
  const lines = scene.lines.flatMap((line) => {
    if (!line) return [];
    const [from, to] = [placeOf(line.walk[0]), placeOf(line.walk[1])];
    return [{ line, curve: curveOf(centreOf(layout, from), centreOf(layout, to), route(from, to)) }];
  });
  context.lineCap = 'round';
  for (const { line, curve } of lines) {
    const path = new Path2D(pathOf(curve));
    context.lineWidth = line.walk[2] * layout.stroke;
    // The two colours of board.css, mixed by laying one over the other.
    context.strokeStyle = palette.idle;
    context.stroke(path);
    context.globalAlpha = line.strain ?? 0;
    context.strokeStyle = team;
    context.stroke(path);
    context.globalAlpha = 1;
  }

  const noted = lines.flatMap(({ line: { note } }, i) => (note ? [{ line: i, text: note, at: 0.5 }] : []));
  const curves = lines.map(({ curve }) => curve);
  placeNotes(layout, curves, noted).forEach((at, i) => {
    const text = noted[i]?.text ?? '';
    const { width, height } = noteSize(layout, text);
    plate(at, width, height, height / 2, teamInk, palette.board);
    write(text, at, layout.small, palette.board);
  });

  scene.before.forEach((index, room) => {
    if (index === null) return;
    const centre = centreOf(layout, room);
    const at = { x: centre.x, y: centre.y + tagDrop(layout) };
    context.font = `600 ${layout.small}px ${palette.font}`;
    const width = context.measureText(nameOf(index)).width + layout.small + 2;
    plate(at, width, layout.small * 1.55, 4, palette.board, player, true);
    write(nameOf(index), at, layout.small, player);
  });

  scene.tiles.forEach((tile, index) => {
    if (!tile) return;
    const at = centreOf(layout, tile.place);
    const theirs = tile.look === 'theirs';
    plate(
      at,
      layout.tileWidth - 1.5,
      layout.tileHeight - 1.5,
      4,
      theirs ? palette.goInk : palette.surface,
      theirs ? palette.goInk : team
    );
    write(nameOf(index), at, layout.font, theirs ? palette.board : palette.ink);
  });

  // Whoever gets the picture is not the player.
  const verdict = verdictOf(boardText[lang], scene, boardText[lang].dashedMine);
  if (verdict) {
    context.font = `600 ${layout.small}px ${palette.font}`;
    const size = layout.small * Math.min(1, (layout.width - 16) / context.measureText(verdict).width);
    write(verdict, { x: layout.width / 2, y: layout.head / 2 }, size, palette.ink2);
  }
  context.restore();
}
