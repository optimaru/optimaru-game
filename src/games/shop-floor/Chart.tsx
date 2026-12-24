// One plan as a chart: a row for every machine, time from left to right, a block for every step. The board shows the
// player's with it, and optimaru's under it at the end. It draws and tells who was pressed; what that means is the
// board's to know.
//
// Every block is a button at all times, and the blocks stand in the document job by job whatever the plan is: so a step
// that changes its place is the same element before and after, and moves there.
import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { Lang } from '@/i18n';
import { format, jobName } from './model';
import type { Block, Plan, ShopFloorInstance } from './plan';
import { jobSeries, machines } from './signs';
import type { Link } from './view';
import { hoursClear } from './view';
import type { Words } from './words';

/**
 * How a block is drawn. 'plain': in its job's colour. 'chain': the same with an outline, for a step that decides the
 * end. 'moved': the same, for a step that has another place in the other plan. 'latest': the same, for the last of the
 * player's steps that optimaru has left where they are. 'pale': a tint of the colour. 'added': the tint with a green
 * edge, for a step that optimaru placed around the player's.
 */
export type Look = 'plain' | 'chain' | 'moved' | 'latest' | 'pale' | 'added';

/** The finishing line of a plan. */
export interface Finish {
  side: 'mine' | 'rival';
  end: number;
}

export function Sign({ machine }: { machine: number }) {
  return (
    <svg className="sf-sign" viewBox="0 0 24 24" aria-hidden="true">
      <path fillRule="evenodd" d={machines[machine]?.sign} />
    </svg>
  );
}

export const share = (part: number, whole: number): string => `${(100 * part) / whole}%`;

/** Where a step stands in the chart. */
export function placeOf(
  { machine, start, end }: Pick<Block, 'machine' | 'start' | 'end'>,
  span: number,
  rows: number
): CSSProperties {
  return {
    left: share(start, span),
    width: share(end - start, span),
    top: share(machine, rows),
    height: share(1, rows),
  };
}

export const colorOf = (job: number): CSSProperties =>
  ({ '--sf-job': `var(--series-${jobSeries[job] ?? 8})` }) as CSSProperties;

export interface ChartProps {
  lang: Lang;
  words: Words;
  instance: ShopFloorInstance;
  plan: Plan;
  /** How much time the chart shows, in units, and on how many pixels. */
  span: number;
  width: number;
  side: 'mine' | 'rival' | 'same';
  /** Read out for the whole chart. */
  label: string;
  /** Whose plan it is, in the chart itself: when there are two of them. */
  caption?: string;
  /** This plan's finishing line, and the other plan's. */
  finish: Finish;
  other?: Finish;
  links?: readonly Link[];
  look(block: Block): Look;
  /** What a block is and what pressing it does. */
  name(block: Block): string;
  /** The block that is picked up, null for none; left out where a press on a block does not pick it up. */
  picked?: number | null;
  held?: { id: number; left: number } | null;
  locked: boolean;
  /** The spot that the Tab key leads to, by its data-spot. */
  tabStop?: string;
  plot?: Ref<HTMLDivElement>;
  on?: HTMLAttributes<HTMLDivElement>;
  /** What stands on top of the blocks: marks, the outline of what is about to land. */
  children?: ReactNode;
}

export default function Chart({
  lang,
  words,
  instance,
  plan,
  span,
  width,
  side,
  label,
  caption,
  finish,
  other,
  links = [],
  look,
  name,
  picked,
  held = null,
  locked,
  tabStop,
  plot,
  on,
  children,
}: ChartProps) {
  const rows = instance.machines;
  const hours = Array.from({ length: Math.floor((span - 1) / 6) }, (_, i) => i + 1);
  const blocks = [...plan.blocks].sort((a, b) => a.id - b.id);

  // The flag stands among the numbers of the hours: the ones it would touch step aside.
  const flag = useRef<HTMLSpanElement>(null);
  const [flagWidth, setFlagWidth] = useState(0);
  useLayoutEffect(() => setFlagWidth(flag.current?.offsetWidth ?? 0), [finish.end, lang, width]);
  const early = finish.end * 2 < span;
  const line = (finish.end * width) / span;
  const clear = hoursClear(span, width, early ? [line, line + flagWidth] : [line - flagWidth, line]);
  return (
    <div className="sf-chart" data-side={side} role="group" aria-label={label}>
      <div className="sf-corner" aria-hidden="true">
        {caption ? null : words.hours}
      </div>
      <div className="sf-axis" aria-hidden="true">
        {caption ? (
          <span className="sf-caption">{caption}</span>
        ) : (
          hours.map((hour) => (
            <span
              key={hour}
              className="sf-hour num"
              data-covered={!clear.includes(hour) || undefined}
              style={{ left: share(hour * 6, span) }}
            >
              {hour}
            </span>
          ))
        )}
      </div>
      <div className="sf-machines" aria-hidden="true">
        {machines.slice(0, rows).map((machine, i) => (
          <span key={machine.name.en} className="sf-machine">
            <span>
              <Sign machine={i} />
              <span className="sf-machine-name">{machine.name[lang]}</span>
            </span>
          </span>
        ))}
      </div>
      <div className="sf-plot" ref={plot} {...on}>
        {hours.map((hour) => (
          <span key={hour} className="sf-line" style={{ left: share(hour * 6, span) }} aria-hidden="true" />
        ))}
        {machines.slice(1, rows).map((machine, i) => (
          <span key={machine.name.en} className="sf-row" style={{ top: share(i + 1, rows) }} aria-hidden="true" />
        ))}
        {blocks.map((block) => {
          const place = placeOf(block, span, rows);
          const lifted = held?.id === block.id;
          return (
            <button
              key={block.id}
              type="button"
              className="sf-block"
              data-block={block.id}
              data-spot={`block-${block.id}`}
              data-row={block.machine}
              data-look={look(block)}
              data-picked={picked === block.id || undefined}
              data-held={lifted || undefined}
              style={{ ...colorOf(block.job), ...place, ...(lifted ? { left: held.left } : null) }}
              disabled={locked}
              tabIndex={tabStop === `block-${block.id}` ? 0 : -1}
              aria-label={name(block)}
              aria-pressed={picked === undefined ? undefined : picked === block.id}
            >
              <span className="sf-face">
                <span className="sf-letter">{jobName(block.job)}</span>
                <span className="sf-minutes num">{(block.end - block.start) * 10}</span>
              </span>
            </button>
          );
        })}
        {links.map(({ from, to }) => {
          const [upper, lower] = from.machine < to.machine ? [from, to] : [to, from];
          return (
            <span
              key={from.id}
              className="sf-link"
              style={{
                left: share(to.start, span),
                top: share(upper.machine + 1, rows),
                height: share(lower.machine - upper.machine - 1, rows),
              }}
              aria-hidden="true"
            />
          );
        })}
        {other && (
          <span className="sf-end" data-side={other.side} data-other style={{ left: share(other.end, span) }} />
        )}
        {finish.end > 0 && (
          <span
            className="sf-end"
            data-side={finish.side}
            data-early={early || undefined}
            style={{ left: share(finish.end, span) }}
            aria-hidden="true"
          >
            <span className="sf-flag num" ref={flag}>
              {format(finish.end, lang)}
            </span>
          </span>
        )}
        {children}
      </div>
    </div>
  );
}
