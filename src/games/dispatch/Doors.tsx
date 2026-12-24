// What the map shows about every door besides its mark: the promise as a ring that runs like a timer (the whole ring is
// the working day, from the opening of the depot at the top) with the exact time beside it, the moment the courier is
// there as a tick across the ring, and the parcels as small squares. It is a layer of its own over the route map, which
// draws the marks and the routes and takes the taps.
import { memo } from 'react';
import type { Lang } from '@/i18n';
import type { MapLayout } from '@/ui/routeMapPaint';
import type { DispatchInstance, Visit } from './plan';
import { promiseOf } from './plan';
import type { Label } from './view';
import { SCALE_UNITS, arc, ringOf, share, textWidth } from './view';

export interface DoorsProps {
  lang: Lang;
  instance: DispatchInstance;
  layout: MapLayout;
  labels: readonly Label[];
  /** Font size of the labels, in pixels. */
  size: number;
  /** Per order: what happens at its door in the plan that is shown; none while it is in no route. */
  visits: ReadonlyMap<number, Visit>;
  /** Orders that cannot take part in the next move: drawn faint. */
  faint: ReadonlySet<number>;
  /** The door where the active route ends for now, and the courier's colour. */
  head: { order: number; color: string } | null;
  /** Orders whose courier is another one in optimaru's plan: the letter of that one. */
  moved: ReadonlyMap<number, string> | null;
}

const t = {
  en: { late: (minutes: number) => `\u2715 +${minutes} min`, scale: '5 min' },
  ko: { late: (minutes: number) => `\u2715 +${minutes}분`, scale: '5분' },
};

export default memo(function Doors({ lang, instance, layout, labels, size, visits, faint, head, moved }: DoorsProps) {
  const words = t[lang];
  const ring = ringOf(instance, layout);
  const cell = Math.max(3.5, Math.min(5, layout.radius * 0.36));
  const doors = instance.points.slice(1).map((point, i) => {
    const order = i + 1;
    const visit = visits.get(order);
    const late = visit?.late ?? 0;
    const to = moved?.get(order);
    const label = labels[order] as Label;
    const text = to !== undefined ? `\u2192 ${to}` : late > 0 ? words.late(late) : label.text;
    const half = (size * textWidth(text)) / 2 + 3;
    return {
      order,
      x: layout.offsetX + point.x * layout.scale,
      y: layout.offsetY + point.y * layout.scale,
      visit,
      late,
      to,
      text,
      label: { x: Math.min(layout.width - half, Math.max(half, label.x)), y: label.y },
      promised: promiseOf(instance, order) !== 'none',
      faint: faint.has(order),
    };
  });
  return (
    <svg className="dsp-doors" width={layout.width} height={layout.height} fontSize={size} aria-hidden="true">
      <g className="dsp-scale">
        <path d={`M8 ${layout.height - 12}v4h${SCALE_UNITS * layout.scale}v-4`} />
        <text x={8 + SCALE_UNITS * layout.scale + 4} y={layout.height - 6}>
          {words.scale}
        </text>
      </g>
      {/* The words first, so that the paper around them never covers a ring. */}
      {doors.map(
        (door) =>
          door.text !== '' && (
            <text
              key={door.order}
              className="dsp-label"
              data-late={(door.late > 0 && door.to === undefined) || undefined}
              data-moved={door.to !== undefined || undefined}
              data-faint={door.faint || undefined}
              x={door.label.x}
              y={door.label.y}
            >
              {door.text}
            </text>
          )
      )}
      {doors.map((door) => {
        const { order, x, y, visit } = door;
        const load = instance.load[order] as number;
        const isHead = head?.order === order;
        const tick = visit && 2 * Math.PI * Math.min(1, share(instance, visit.start)) - Math.PI / 2;
        const side = door.promised || isHead ? ring + 3 : visit ? layout.radius + 4 : layout.radius * 0.7 + 4;
        return (
          <g
            key={order}
            className="dsp-door"
            data-late={door.late > 0 || undefined}
            data-faint={door.faint || undefined}
          >
            {(door.promised || isHead) && (
              <circle className="dsp-ring" cx={x} cy={y} r={ring} style={isHead ? { stroke: head.color } : undefined} />
            )}
            {door.promised && (
              <path
                className="dsp-arc"
                d={arc(
                  x,
                  y,
                  ring,
                  share(instance, instance.ready[order] as number),
                  share(instance, instance.due[order] as number)
                )}
              />
            )}
            {door.promised && tick !== undefined && (
              <line
                className="dsp-tick"
                x1={x + (ring - 3) * Math.cos(tick)}
                y1={y + (ring - 3) * Math.sin(tick)}
                x2={x + (ring + 4) * Math.cos(tick)}
                y2={y + (ring + 4) * Math.sin(tick)}
              />
            )}
            {Array.from({ length: load }, (_, i) => (
              <rect
                key={i}
                className="dsp-parcel"
                x={x + side}
                y={y - (load * (cell + 1.5) - 1.5) / 2 + i * (cell + 1.5)}
                width={cell}
                height={cell}
              />
            ))}
            {door.faint && (
              <circle className="dsp-veil" cx={x} cy={y} r={visit ? layout.radius + 0.5 : layout.radius * 0.7 + 1.5} />
            )}
          </g>
        );
      })}
    </svg>
  );
});
