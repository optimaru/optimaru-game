// Shop Floor's board as a picture, for the result card: the player's chart over optimaru's on one scale of time, or a
// single chart when there is one plan to show: both found it, there was no engine, or the player gave up half way. Laid
// out like the board on the page and drawn in the looks of board.css.
import { catalogEntry } from '@/games/catalog';
import type { BoardPicture } from '@/ui/game';
import { format, jobName } from './model';
import type { Plan, ShopFloorAnswer, ShopFloorInstance } from './plan';
import { planOf, slackOf, stepCount } from './plan';
import { jobSeries, machines } from './signs';
import { hoursClear, linksOf, movedSteps, samePlan } from './view';
import { t } from './words';

/** The column of the machines, the axis over a chart, the line under both charts, and what is free on the right. */
const LABEL = 58;
const AXIS = 20;
const LEGEND = 22;
const SIDE = 10;
const ROUND = 3;
/** The side of a sign, and of the field it is drawn on (signs.ts). */
const SIGN = 16;
const FIELD = 24;

interface Line {
  end: number;
  color: string;
  flag: string;
}

export function paintBoard(
  context: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  { lang, instance, answer, rival, palette }: BoardPicture<ShopFloorInstance, ShopFloorAnswer>
): void {
  const words = t[lang];
  const rows = instance.machines;
  const mine = planOf(instance, answer);
  const theirs = rival && planOf(instance, rival);
  const whole = mine.blocks.length === stepCount(instance);
  const alike = theirs !== null && samePlan(mine, theirs);
  const moved = theirs && whole && !alike ? movedSteps(mine, theirs) : null;
  const span = Math.max(whole ? mine.end : 0, theirs?.end ?? 0, 6) + 1;
  const colors = {
    mine: palette.series[catalogEntry('shop-floor').series] ?? palette.ink,
    rival: palette.go,
  };
  const plot = box.width - LABEL - SIDE;
  const px = (time: number): number => (time * plot) / span;

  const font = (size: number, weight: number): string => `${weight} ${size}px ${palette.font}`;
  /** Words whose capital letters have their middle on y. */
  const write = (
    what: string,
    x: number,
    y: number,
    style: { size: number; weight?: number; color: string; align?: CanvasTextAlign }
  ): void => {
    context.font = font(style.size, style.weight ?? 500);
    context.fillStyle = style.color;
    context.textAlign = style.align ?? 'left';
    context.textBaseline = 'alphabetic';
    context.fillText(what, x, y + style.size * 0.36);
  };
  const rule = (x: number, y: number, width: number, height: number, color: string): void => {
    context.fillStyle = color;
    context.fillRect(x, y, width, height);
  };

  /** One plan, in a strip as wide as the box. */
  const chart = (plan: Plan, top: number, height: number, caption: string | null, own: Line, other: Line | null) => {
    const y0 = top + AXIS;
    const row = (height - AXIS) / rows;
    const slack = slackOf(plan);
    const strong = (id: number): boolean => (moved ? moved.has(id) : slack.get(id) === 0);

    // ---- the axis: whose plan it is or the hours, and when it ends ----
    context.font = font(11, 650);
    const end = format(plan.end, lang);
    const flagWidth = context.measureText(end).width + 12;
    const early = plan.end * 2 < span;
    const flagLeft = early ? px(plan.end) - 1 : px(plan.end) + 1 - flagWidth;
    if (caption) write(caption, 2, top + AXIS / 2, { size: 12, weight: 650, color: palette.ink });
    else {
      write(words.hours, -6, top + AXIS / 2, { size: 11, color: palette.muted, align: 'right' });
      for (const hour of hoursClear(span, plot, plan.end > 0 ? [flagLeft, flagLeft + flagWidth] : null)) {
        write(String(hour), px(hour * 6), top + AXIS / 2, { size: 11, color: palette.muted, align: 'center' });
      }
    }

    // ---- the ground: every hour, every machine ----
    for (let hour = 1; hour * 6 < span; hour++) rule(px(hour * 6), y0, 1, height - AXIS, palette.grid);
    for (let k = 1; k < rows; k++) rule(-LABEL, y0 + k * row, box.width, 1, palette.grid);
    if (other && other.end > 0) {
      context.save();
      context.setLineDash([5, 4]);
      context.strokeStyle = other.color;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(px(other.end), y0);
      context.lineTo(px(other.end), top + height);
      context.stroke();
      context.restore();
    }
    machines.slice(0, rows).forEach((machine, k) => {
      const named = row >= 32;
      const middle = y0 + (k + 0.5) * row - (named ? 6 : 0);
      context.save();
      context.translate(-LABEL / 2 - SIGN / 2, middle - SIGN / 2);
      context.scale(SIGN / FIELD, SIGN / FIELD);
      context.fillStyle = palette.ink2;
      context.fill(new Path2D(machine.sign), 'evenodd');
      context.restore();
      if (named) {
        write(machine.name[lang], -LABEL / 2, middle + SIGN / 2 + 6, {
          size: 10,
          color: palette.ink2,
          align: 'center',
        });
      }
    });

    // ---- the steps ----
    for (const block of plan.blocks) {
      const x = px(block.start) + 1;
      const width = px(block.end - block.start) - 2;
      const y = y0 + block.machine * row + 3;
      const tall = row - 6;
      const color = palette.series[jobSeries[block.job] ?? 8] ?? palette.ink;
      const full = strong(block.id);
      context.beginPath();
      context.roundRect(x, y, width, tall, ROUND);
      context.fillStyle = palette.board;
      context.fill();
      context.globalAlpha = full ? 1 : 0.24;
      context.fillStyle = color;
      context.fill();
      context.globalAlpha = 1;
      if (full) {
        context.beginPath();
        context.roundRect(x + 1, y + 1, width - 2, tall - 2, ROUND - 1);
        context.strokeStyle = palette.ink;
        context.lineWidth = 2;
        context.stroke();
      }
      const ink = full ? palette.surface : palette.ink;
      const name = jobName(block.job);
      if (width < 16) write(name, x + width / 2, y + 11, { size: 10, weight: 700, color: ink, align: 'center' });
      else {
        write(name, x + 4, y + 11, { size: 13, weight: 700, color: ink });
        context.font = font(13, 700);
        const from = 4 + context.measureText(name).width + 3;
        const minutes = String((block.end - block.start) * 10);
        context.font = font(10, 500);
        if (from + context.measureText(minutes).width + 4 <= width) {
          write(minutes, x + from, y + 12, { size: 10, color: ink });
        }
      }
    }
    for (const { from, to } of moved ? [] : linksOf(plan, slack)) {
      const upper = Math.min(from.machine, to.machine) + 1;
      const lower = Math.max(from.machine, to.machine);
      rule(px(to.start) - 1, y0 + upper * row - 3, 2, (lower - upper) * row + 6, palette.ink);
    }

    // ---- the finishing line and its flag ----
    if (plan.end > 0) {
      rule(px(plan.end) - 1, y0, 2, height - AXIS, own.color);
      context.beginPath();
      context.roundRect(
        flagLeft,
        top + 2,
        flagWidth,
        AXIS - 2,
        early ? [ROUND, ROUND, ROUND, 0] : [ROUND, ROUND, 0, ROUND]
      );
      context.fillStyle = own.flag;
      context.fill();
      write(end, flagLeft + 6, top + 2 + (AXIS - 2) / 2, { size: 11, weight: 650, color: palette.surface });
    }

    // ---- the frame between the machines and time ----
    rule(-LABEL, y0 - 1, box.width, 1, palette.idle);
    rule(-1, y0, 1, height - AXIS, palette.idle);
  };

  const own: Line = { end: mine.end, color: colors.mine, flag: colors.mine };
  const green: Line = { end: theirs?.end ?? 0, color: colors.rival, flag: palette.goInk };
  context.save();
  context.translate(box.x + LABEL, box.y);
  if (theirs && moved) {
    const height = (box.height - LEGEND) / 2;
    chart(mine, 0, height, words.me, own, green);
    rule(-LABEL, height, box.width, 1, palette.idle);
    chart(theirs, height, height, 'optimaru', green, own);
    rule(-LABEL, 2 * height, box.width, 1, palette.idle);
    write(words.legend, 2, box.height - LEGEND / 2, { size: 11, color: palette.ink2 });
  } else if (theirs) chart(theirs, 0, box.height, alike ? words.meToo : 'optimaru', green, null);
  else chart(mine, 0, box.height, null, own, null);
  context.restore();
}
