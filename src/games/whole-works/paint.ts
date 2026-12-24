// The finished week as a picture, for the result card: optimaru's week with the player's beside it, as on the board
// (Board.tsx, "both"), or the player's alone when there is no other. Drawn from the same view (view.ts).
import { catalogEntry } from '@/games/catalog';
import type { BoardPicture } from '@/ui/game';
import { allBy, besides, colourName, departmentsOf, paints, viewOf } from './view';
import type { WholeWorksAnswer, WholeWorksInstance } from './week';
import { switchesBetween } from './week';
import { words } from './words';

const LABEL = 56;
const DAYS = 20;
const STORE = 46;
const BOOKS = 40;
const LEGEND = 20;

export function paintBoard(
  context: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  { lang, instance, answer, rival, palette }: BoardPicture<WholeWorksInstance, WholeWorksAnswer>
): void {
  const t = words[lang];
  const view = rival ? viewOf(instance, rival, besides('theirs', answer)) : viewOf(instance, answer, allBy('mine'));
  const mine = palette.series[catalogEntry('whole-works').series] ?? palette.ink;
  const paintOf = (colour: number): string => palette.series[paints[colour] as number] ?? palette.ink;
  const legend = rival ? (switchesBetween(answer, rival) === 0 ? t.same : t.both) : null;
  const column = (box.width - LABEL) / instance.days;
  const free = box.height - DAYS - STORE - BOOKS - (legend ? LEGEND : 0);
  const row = free / (instance.colours + instance.regions);

  const font = (size: number, weight: number): void => {
    context.font = `${weight} ${size}px ${palette.font}`;
  };
  const write = (what: string, x: number, y: number, size: number, color: string, weight = 600): void => {
    font(size, weight);
    context.fillStyle = color;
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    context.fillText(what, x, y + size * 0.36);
  };
  const rule = (y: number, color: string): void => {
    context.fillStyle = color;
    context.fillRect(0, y, box.width, 1);
  };
  const plate = (x: number, y: number, width: number, height: number, look: { fill?: string; line?: string }): void => {
    context.beginPath();
    context.roundRect(x, y, width, height, 3);
    if (look.fill) {
      context.fillStyle = look.fill;
      context.fill();
    }
    if (look.line) {
      context.strokeStyle = look.line;
      context.stroke();
    }
  };

  context.save();
  context.translate(box.x, box.y);
  context.lineWidth = 2;

  t.days.forEach((day, i) => write(day, LABEL + (i + 0.5) * column, DAYS / 2, 11, palette.ink2));
  for (let day = 0; day < instance.days; day++) {
    context.fillStyle = palette.grid;
    context.fillRect(LABEL + day * column, DAYS, 1, free + STORE);
  }

  /** The ground of a switch: whose it is, or that only the player has it. */
  const ground = (x: number, y: number, on: boolean, by: string, fill: string): void => {
    const [left, top, width, height] = [x + 3, y + 3, column - 6, row - 6];
    if (on) plate(left, top, width, height, { fill });
    const line = on ? (by === 'theirs' ? palette.go : by === 'mine' ? mine : palette.idle) : mine;
    if (!on && by !== 'gone') return;
    if (!on) context.setLineDash([4, 3]);
    plate(left + 1, top + 1, width - 2, height - 2, { line });
    context.setLineDash([]);
  };

  // ---- the line ----
  view.line.forEach((cells, colour) => {
    const y = DAYS + colour * row;
    rule(y, palette.grid);
    plate(LABEL / 2 - 10, y + row / 2 - 10, 20, 20, { fill: paintOf(colour) });
    write(colourName(colour), LABEL / 2, y + row / 2, 12, palette.surface, 700);
    cells.forEach(({ on, by, boxes }, day) => {
      const x = LABEL + day * column;
      ground(x, y, on, by, paintOf(colour));
      if (on) write(String(boxes), x + column / 2, y + row / 2, 13, palette.surface, 700);
    });
  });

  // ---- the store ----
  const storeTop = DAYS + instance.colours * row;
  rule(storeTop, palette.idle);
  write(t.departments[1] as string, LABEL / 2, storeTop + STORE / 2, 11, palette.muted);
  view.nights.forEach((boxes, night) => {
    const x = LABEL + (night + 1) * column;
    const tall = Math.min(5, (STORE - 18) / Math.max(1, boxes.length));
    boxes.forEach((colour, i) => {
      context.fillStyle = paintOf(colour);
      context.fillRect(x - 12, storeTop + STORE - 2 - (i + 1) * tall, 24, Math.max(1, tall - 1));
    });
    if (boxes.length > 0) {
      write(String(boxes.length), x, storeTop + STORE - 9 - boxes.length * tall, 10, palette.ink);
    }
  });

  // ---- the road ----
  const roadTop = storeTop + STORE;
  rule(roadTop, palette.idle);
  view.road.forEach((cells, region) => {
    const y = roadTop + region * row;
    if (region > 0) rule(y, palette.grid);
    write(t.region(region), LABEL / 2, y + row / 2, 11, palette.muted);
    cells.forEach(({ on, by, chips }, day) => {
      const x = LABEL + day * column;
      ground(x, y, on, by, palette.board);
      const sent = chips.filter(({ look }) => look !== 'due');
      // As many chips side by side as the cell is wide, and at most as many rows as it is high.
      const across = Math.max(1, Math.floor((column - 10) / 23));
      const rows = Math.ceil(sent.length / across);
      const high = Math.min(15, (row - 10) / Math.max(1, rows));
      sent.forEach((chip, i) => {
        const inRow = Math.floor(i / across);
        const count = Math.min(across, sent.length - inRow * across);
        const cx = x + column / 2 + ((i % across) - (count - 1) / 2) * 23;
        const cy = y + row / 2 + (inRow - (rows - 1) / 2) * high;
        const [paint, late] = [paintOf(chip.colour), chip.daysLate > 0];
        plate(cx - 10.5, cy - high / 2 + 0.5, 21, high - 1, { fill: chip.look === 'sent' ? paint : palette.board });
        const color = chip.look === 'sent' ? palette.surface : paint;
        write(`${colourName(chip.colour)}${chip.boxes}`, cx, cy, Math.min(10, high - 2), color, 700);
        // The red foot of an order that comes late.
        if (late) {
          context.fillStyle = palette.danger;
          context.fillRect(cx - 10.5, cy + high / 2 - 2.5, 21, 2.5);
        }
      });
    });
  });

  // ---- the books ----
  const booksTop = roadTop + instance.regions * row;
  rule(booksTop, palette.idle);
  departmentsOf(view.books).forEach((cost, i) => {
    const x = ((i + 0.5) * box.width) / 4;
    write(t.departments[i] as string, x, booksTop + 12, 10, palette.muted);
    write(String(cost), x, booksTop + 28, 14, palette.ink, 700);
  });
  if (legend) {
    font(11, 500);
    const size = 11 * Math.min(1, (box.width - 12) / context.measureText(legend).width);
    write(legend, box.width / 2, box.height - LEGEND / 2, size, palette.ink2, 500);
  }
  context.restore();
}
