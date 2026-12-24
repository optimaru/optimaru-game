// The truck, seen from above: the cab with its name, the walls, the doors and the floor with its cells. The boxes are
// not drawn here: they are elements of their own over it, because they move (Board.tsx).
import { useId } from 'react';
import type { CSSProperties } from 'react';
import type { Taken } from './floor';
import { has } from './floor';
import type { TruckLayout } from './layout';
import { isUpward, truckPaths } from './truckPaths';

export interface TruckViewProps {
  layout: TruckLayout;
  cols: number;
  rows: number;
  /** Whose truck it is, on the roof of the cab. */
  name: string;
  side: 'mine' | 'rival';
  /** Nothing that is left fits any more. */
  closed: boolean;
  /** The truck is being loaded before the visitor's eyes: its doors close after so many milliseconds. */
  closesAfter?: number | null;
  /** Empty cells that no box left can fill: hatched. */
  holes: Taken;
  /** Cells that the box in hand can cover. */
  reach?: Taken | null;
}

export default function TruckView({
  layout,
  cols,
  rows,
  name,
  side,
  closed,
  closesAfter = null,
  holes,
  reach = null,
}: TruckViewProps) {
  const hatch = `lu-hatch-${useId().replace(/[^a-z0-9-]/gi, '')}`;
  const { cell, frame } = layout;
  const { cab, floor, ...paths } = truckPaths(layout, cols, rows);

  const cells = (bits: Taken, className: string, fill?: string) => {
    const squares = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (!has(bits, x, y)) continue;
        const at = { x: floor.x + x * cell, y: floor.y + y * cell, width: cell, height: cell };
        squares.push(<rect key={`${x}-${y}`} className={className} fill={fill} {...at} />);
      }
    }
    return squares;
  };

  return (
    <svg
      className="lu-truck"
      data-side={side}
      data-fresh={closesAfter !== null || undefined}
      style={
        {
          left: frame.x,
          top: frame.y,
          width: frame.width,
          height: frame.height,
          '--lu-after': `${closesAfter ?? 0}ms`,
        } as CSSProperties
      }
      viewBox={`0 0 ${frame.width} ${frame.height}`}
      aria-hidden="true"
    >
      <defs>
        <pattern id={hatch} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path className="lu-hatch" d="M1 0V7" />
        </pattern>
      </defs>
      <path className="lu-hitch" d={paths.hitch} />
      <path className="lu-mirrors" d={paths.mirrors} />
      <rect className="lu-cab" x={cab.x} y={cab.y} width={cab.width} height={cab.height} rx={cab.radius} />
      <path className="lu-glass" d={paths.glass} />
      <text
        className="lu-name"
        transform={`translate(${paths.name.x} ${paths.name.y})${isUpward(name) ? ' rotate(-90)' : ''}`}
      >
        {name}
      </text>

      <rect className="lu-floor" {...floor} />
      <path className="lu-grid" d={paths.grid} />
      {reach && cells(reach, 'lu-reach')}
      {cells(holes, 'lu-hole', `url(#${hatch})`)}
      <path className="lu-walls" strokeWidth={layout.wall} d={paths.walls} />
      <g className="lu-doors" data-closed={closed || undefined}>
        {paths.doors.map(({ path, hinge }) => (
          <path key={path} style={{ transformOrigin: `${hinge.x}px ${hinge.y}px` }} d={path} />
        ))}
      </g>
    </svg>
  );
}
