// The outlines of a truck seen from above, as SVG paths. The page draws them as elements (TruckView.tsx) and the picture
// for sharing on a canvas (paint.ts), so both show the same truck. Everything is measured from the corner of its frame.
import type { Rect, TruckLayout } from './layout';

export interface TruckPaths {
  cab: Rect & { radius: number };
  /** The windshield, the two mirrors, and the bar between the cab and the load. */
  glass: string;
  mirrors: string;
  hitch: string;
  /** Where the name stands on the roof of the cab. */
  name: { x: number; y: number };
  /** The floor inside the walls, and the lines between its cells. */
  floor: Rect;
  grid: string;
  /** The front wall and the two side walls. */
  walls: string;
  /** The two doors as they stand when they are closed, and where each of them hangs. */
  doors: readonly { path: string; hinge: { x: number; y: number } }[];
}

/** Whether a name is written from bottom to top on the cab, which is narrow. One character ("나") has room as it is. */
export function isUpward(name: string): boolean {
  return name.length > 1;
}

export function truckPaths(layout: TruckLayout, cols: number, rows: number): TruckPaths {
  const { cell, frame, cab, wall } = layout;
  const floor = { ...layout.floor, x: layout.floor.x - frame.x, y: layout.floor.y - frame.y };
  const right = floor.x + floor.width;
  const bottom = floor.y + floor.height;
  const middle = floor.y + floor.height / 2;
  const top = Math.round(frame.height * 0.08);
  const end = frame.height - top;
  const hinge = right + wall / 2 + 1;
  // Each door is half as long as the truck is wide, with a gap between them that shows they are two.
  const leaf = frame.height / 2 - 3;

  const lines: string[] = [];
  for (let x = 1; x < cols; x++) lines.push(`M${floor.x + x * cell} ${floor.y}V${bottom}`);
  for (let y = 1; y < rows; y++) lines.push(`M${floor.x} ${floor.y + y * cell}H${right}`);

  return {
    cab: { x: 0, y: top, width: cab, height: end - top, radius: cab / 4 },
    glass: `M${cab * 0.16} ${top + 5}L${cab * 0.36} ${top + 12}V${end - 12}L${cab * 0.16} ${end - 5}z`,
    mirrors: `M${cab * 0.3} ${top - 1}h${cab * 0.2}M${cab * 0.3} ${end + 1}h${cab * 0.2}`,
    hitch: `M${cab + 1} ${middle - cell / 2}v${cell}`,
    name: { x: cab * 0.65, y: middle },
    floor,
    grid: lines.join(''),
    walls: `M${right + wall / 2} ${floor.y - wall / 2}H${floor.x - wall / 2}V${bottom + wall / 2}H${right + wall / 2}`,
    doors: [
      { path: `M${hinge} 2v${leaf}`, hinge: { x: hinge, y: 2 } },
      { path: `M${hinge} ${frame.height - 2}v${-leaf}`, hinge: { x: hinge, y: frame.height - 2 } },
    ],
  };
}
