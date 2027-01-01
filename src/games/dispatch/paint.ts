// The board as a picture for sharing: the map with both plans, the way the reveal shows them, and under it the couriers'
// days in both. Nothing in it depends on what the page shows at the moment.
import type { BoardPicture } from '@/ui/game';
import type { MapPalette } from '@/ui/routeMapPaint';
import { layoutMap, paintMap } from '@/ui/routeMapPaint';
import { compare } from './compare';
import { courierName } from './model';
import type { DispatchAnswer, DispatchInstance, Round } from './plan';
import { FIELD, roundOf } from './plan';
import { courierColor, share } from './view';
import { boardText } from './words';

/** What stands left and right of a courier's day, and how high its row is at most and at least, in pixels. */
const NAME = 38;
const SUM = 64;
const ROW = { most: 44, least: 20 };

export function paintBoard(
  context: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  { lang, instance, answer, rival, palette }: BoardPicture<DispatchInstance, DispatchAnswer>
): void {
  const { scene, theirs } = compare(instance, answer, rival, 'both');
  const { couriers } = instance;
  // As wide as the box, unless that leaves too little for the days.
  const mapHeight = Math.round(Math.min((box.width * FIELD.height) / FIELD.width, box.height - couriers * ROW.least));
  const row = Math.min(ROW.most, (box.height - mapHeight) / couriers);
  context.save();
  context.beginPath();
  context.rect(box.x, box.y, box.width, box.height);
  context.clip();
  context.translate(box.x, box.y);
  context.save();
  paintMap(context, scene, layoutMap(scene, box.width, mapHeight), palette);
  context.restore();

  context.translate(0, mapHeight);
  context.fillStyle = palette.surface;
  context.fillRect(0, 0, box.width, box.height - mapHeight);
  context.textBaseline = 'middle';
  answer.routes.forEach((route, courier) => {
    const top = courier * row;
    const middle = top + row / 2;
    const color = palette.series[courierColor(courier) as number] as string;
    const round = roundOf(instance, route);
    const other = theirs?.routes[courier];
    // One line where both plans have the same day.
    const second = other && String(other) !== String(route) ? roundOf(instance, other) : null;
    const apart = second ? Math.min(8, row / 4) : 0;

    context.fillStyle = palette.grid;
    context.fillRect(0, top, box.width, 1);
    context.fillStyle = color;
    context.fillRect(10, middle - 8, 18, 16);
    context.textAlign = 'center';
    context.font = `700 11px ${palette.font}`;
    context.fillStyle = palette.surface;
    context.fillText(courierName(courier), 19, middle + 0.5);

    const width = box.width - NAME - SUM;
    const size = second ? Math.min(8, row / 3) : 11;
    paintDay(context, instance, round, { x: NAME, y: middle - apart, width, size, color, palette });
    if (second) {
      const place = { x: NAME, y: middle + apart, width, size, color: palette.goInk, palette };
      paintDay(context, instance, second, place);
    }

    context.textAlign = 'right';
    context.font = `600 ${Math.min(11, second ? row / 2.4 : 11)}px ${palette.font}`;
    context.fillStyle = palette.ink;
    context.fillText(boardText[lang].minutes(round.drive), box.width - 10, middle - apart + 0.5);
    if (second) {
      context.fillStyle = palette.goInk;
      context.fillText(boardText[lang].minutes(second.drive), box.width - 10, middle + apart + 0.5);
    }
  });
  context.restore();
}

/** One courier's day in one plan: a line while they drive, a bar at every door, dots while they wait. */
function paintDay(
  context: CanvasRenderingContext2D,
  instance: DispatchInstance,
  round: Round,
  place: { x: number; y: number; width: number; size: number; color: string; palette: MapPalette }
): void {
  if (round.visits.length === 0) return;
  const { x, y, width, size, color, palette } = place;
  const at = (minutes: number): number => x + width * Math.min(1.02, share(instance, minutes));
  const drive = (from: number, to: number): void => context.fillRect(at(from), y - 1.25, at(to) - at(from), 2.5);
  context.fillStyle = color;
  // The way home first and faint: it is over the last door otherwise.
  const last = round.visits[round.visits.length - 1] as { leave: number };
  context.globalAlpha = 0.5;
  drive(last.leave, round.back);
  context.globalAlpha = 1;
  let from = instance.open;
  for (const { arrive, start, leave, late } of round.visits) {
    context.fillStyle = color;
    drive(from, arrive);
    context.fillStyle = palette.idle;
    for (let dot = at(arrive) + 2; dot + 1.5 < at(start); dot += 4) context.fillRect(dot, y - 0.75, 1.5, 1.5);
    context.fillStyle = late > 0 ? palette.danger : color;
    context.fillRect(at(start), y - size / 2, Math.max(4, at(leave) - at(start)), size);
    from = leave;
  }
}
