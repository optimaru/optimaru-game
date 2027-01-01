// The finished board as a picture, for the result card: what Board.tsx shows once the attempt is over, drawn on a canvas
// from the same scene and the same geometry.
import { catalogEntry } from '@/games/catalog';
import { signed } from '@/lib/format';
import type { Curve, Point } from '@/lib/geometry';
import { pathOf } from '@/lib/geometry';
import type { BoardPicture } from '@/ui/game';
import { SIGN_SHAPE, bulgesOf, curveOf, endsOf, layoutBoard, placeSigns, placeX, rowY, thickness } from './geometry';
import type { PickSidesAnswer, PickSidesInstance } from './model';
import { WAITING } from './model';
import { names } from './names';
import { endScene, placeOf, sidesOf, stripOf } from './scene';
import { boardText } from './words';

/** How much of a line shows, by its tone: the same as in board.css. */
const APART = { plain: 0.45, lit: 1, faint: 0.2 };
const CLASH = { plain: 1, lit: 1, faint: 0.45 };

export function paintBoard(
  context: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  { lang, instance, answer, rival, palette }: BoardPicture<PickSidesInstance, PickSidesAnswer>
): void {
  const mine = answer.side;
  const people = instance.people.length;
  const scene = endScene(instance, mine, rival && rival.side, 'both');
  const strip = stripOf(lang, instance, mine, rival && rival.side, 'both');
  const layout = layoutBoard(box.width, box.height, people);
  const places = scene.side.map(placeOf);
  const bulges = bulgesOf(instance, sidesOf(instance, scene.side));
  const ends = endsOf(instance);
  const curves = scene.lines.map(({ rivalry }): Curve => {
    const i = instance.rivalries.indexOf(rivalry);
    const [a, b] = rivalry;
    const from = places[a] as number;
    return curveOf(
      layout,
      rivalry,
      from,
      places[b] as number,
      ends[i] as readonly [number, number],
      bulges[i] as number
    );
  });
  const player = palette.series[catalogEntry('pick-sides').series] ?? palette.ink;
  const colorOf = { mine: player, theirs: palette.go };

  const write = (
    what: string,
    at: Point,
    size: number,
    weight: number,
    color: string,
    align: CanvasTextAlign
  ): void => {
    context.font = `${weight} ${size}px ${palette.font}`;
    context.fillStyle = color;
    context.textAlign = align;
    context.textBaseline = 'alphabetic';
    // The middle of a capital letter, not of the line, stands on the point.
    context.fillText(what, at.x, at.y + size * 0.36);
  };
  const pill = (at: Point, width: number, height: number): void => {
    context.beginPath();
    context.roundRect(at.x - width / 2, at.y - height / 2, width, height, height / 2);
  };

  context.save();
  context.translate(box.x, box.y);

  // The rows of those who would switch, and the line between the teams.
  scene.chips.forEach(({ look }, person) => {
    if (look !== 'moved') return;
    context.globalAlpha = 0.12;
    context.fillStyle = palette.go;
    context.fillRect(0, rowY(layout, person) - layout.row / 2, layout.width, layout.row);
  });
  context.globalAlpha = 1;
  context.strokeStyle = palette.grid;
  context.lineWidth = 1;
  context.setLineDash([3, 5]);
  context.beginPath();
  context.moveTo(layout.width / 2, layout.head);
  context.lineTo(layout.width / 2, layout.height);
  context.stroke();
  context.setLineDash([]);

  context.lineCap = 'round';
  scene.lines.forEach(({ rivalry, kind, tone, by }, i) => {
    context.globalAlpha = (kind === 'clash' ? CLASH : APART)[tone];
    context.strokeStyle = kind === 'clash' ? palette.danger : colorOf[by];
    context.lineWidth = thickness(layout, rivalry[2]);
    context.stroke(new Path2D(pathOf(curves[i] as Curve)));
  });
  context.globalAlpha = 1;

  const clashes = scene.lines.flatMap((line, i) => (line.kind === 'clash' ? [{ ...line, i }] : []));
  const signs = placeSigns(
    layout,
    clashes.map(({ i }) => curves[i] as Curve),
    places
  );
  clashes.forEach(({ rivalry, tone }, i) => {
    const at = signs[i] as Point;
    const filled = tone !== 'faint';
    pill(at, 2 * layout.sign * SIGN_SHAPE, 2 * layout.sign);
    context.fillStyle = filled ? palette.danger : palette.board;
    context.fill();
    context.strokeStyle = filled ? palette.board : palette.danger;
    context.lineWidth = filled ? 1.5 : 1.25;
    context.stroke();
    write(signed(-rivalry[2]), at, layout.sign * 1.45, 700, filled ? palette.board : palette.danger, 'center');
  });

  const chip = (person: number, place: number, border: string, fill: string, ink: string, dashed = false): void => {
    const at = { x: placeX(layout, place), y: rowY(layout, person) };
    pill(at, layout.chipWidth - 1.5, layout.chipHeight - 1.5);
    context.fillStyle = fill;
    context.fill();
    context.strokeStyle = border;
    context.lineWidth = 1.5;
    context.setLineDash(dashed ? [4, 3] : []);
    context.stroke();
    context.setLineDash([]);
    write(names[lang][instance.people[person] as number] as string, at, layout.font, 600, ink, 'center');
  };
  scene.chips.forEach(({ look, place }, person) => {
    if (look === 'moved') {
      chip(person, placeOf(mine[person] ?? WAITING), player, palette.board, player, true);
      chip(person, place, palette.goInk, palette.goInk, palette.board);
    } else {
      const border = look === 'mine' || look === 'theirs' ? colorOf[look] : palette.idle;
      chip(person, place, border, palette.surface, palette.ink);
    }
  });

  // The strip on top.
  const y = layout.head / 2 + 2;
  const t = boardText[lang];
  const size = 12;
  write(strip.middle, { x: layout.width / 2, y }, size, 600, palette.ink2, 'center');
  write(t.team[0], { x: 10, y }, size, 550, palette.muted, 'left');
  write(t.team[1], { x: layout.width - 10, y }, size, 550, palette.muted, 'right');
  context.font = `550 ${size}px ${palette.font}`;
  const [left, right] = t.team.map((word) => context.measureText(word).width) as [number, number];
  if (strip.lost[0] > 0) write(signed(-strip.lost[0]), { x: 16 + left, y }, size, 650, palette.danger, 'left');
  if (strip.lost[1] > 0)
    write(signed(-strip.lost[1]), { x: layout.width - 16 - right, y }, size, 650, palette.danger, 'right');
  context.restore();
}
