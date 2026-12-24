// How a route map is drawn: one function that paints a scene into a 2D canvas context. No React and no DOM
// beyond the context it is given, so the same code draws the board on the page, the share card, and a test.
//
// The look follows optimaru.com's route figures: a flat field with a faint grid, round routes, round stops
// with their number in the order visited, the depot as a dark tile. Colours come from the design tokens
// (readPalette reads them off an element, so the map follows the theme).

/**
 * A colour by its token: a series number (1..9, --series-N) or a named role. 'go' is the green of a line;
 * 'goInk' is the green that carries a label (a mark filled with 'go' is too light to read a number on).
 */
export type MapColor = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 'ink' | 'go' | 'goInk' | 'idle' | 'wait' | 'danger';

export interface MapNode {
  x: number;
  y: number;
}

export interface MapMarker {
  /** Index into the scene's nodes. */
  node: number;
  /** 'stop' (default) is a round mark; 'home' is the depot's dark tile. */
  shape?: 'stop' | 'home';
  color: MapColor;
  /** A number or a letter inside the mark. Drawn only when the marks are big enough to read. */
  label?: string;
  /**
   * 'open': not visited or served yet, a small plain mark waiting to be taken.
   * 'late': an amber ring around it (pair it with `note`: "+12 min").
   * 'unserved': left out, a dashed red ring with a cross.
   * 'dim': belongs to an answer that is not in focus; drawn faint.
   */
  state?: 'open' | 'late' | 'unserved' | 'dim';
  /** Short text beside the mark. */
  note?: string;
  /** 'head': where the path stands now. 'lifted': picked up, about to be moved. */
  ring?: 'head' | 'lifted';
  /** The mark answers a tap (and Enter, when it has the keyboard focus). */
  tappable?: boolean;
  /** The mark can be dragged. */
  draggable?: boolean;
  /** Its name for a screen reader and for the keyboard: "Stop 7, not visited". */
  name?: string;
}

export interface MapRoute {
  /** Stable across changes: the map animates a route from its previous shape by this id. */
  id: string;
  /** Node indices in the order travelled. A loop repeats its first node at the end. */
  path: readonly number[];
  color: MapColor;
  /** 'ghost': thin and faint, an answer shown under another. 'dashed': a leg not travelled yet. */
  style?: 'solid' | 'ghost' | 'dashed';
}

/** A free mark that can be tapped: a crossing to undo. */
export interface MapSpot {
  id: string;
  x: number;
  y: number;
  kind: 'cross';
  name?: string;
}

export interface RouteMapScene {
  /** The field: nodes lie in 0..width and 0..height, y down. */
  width: number;
  height: number;
  nodes: readonly MapNode[];
  /** Drawn in order: later routes lie over earlier ones. */
  routes: readonly MapRoute[];
  /** Drawn in order, over the routes. A node without a marker is not drawn. */
  markers: readonly MapMarker[];
  spots?: readonly MapSpot[];
  /** Field units between grid lines; no grid when absent. */
  grid?: number;
  /** A map under everything else. */
  ground?: MapGround;
  /** The way from one node to another, in field units, both ends included. Straight when absent. */
  leg?(from: number, to: number): readonly MapNode[];
  /**
   * 'none' when the nodes already keep clear of the field's edge (a generator's margin); the default
   * leaves room for a mark around the outermost node.
   */
  padding?: 'marks' | 'none';
  /**
   * A line from a node to a free point, while that node is dragged. `label` is written beside the point,
   * clear of the finger: what dropping it here would change ("\u22123.1 km"). `good` writes it in green.
   */
  tether?: { node: number; x: number; y: number; label?: string; good?: boolean } | null;
}

/**
 * What a map shows under the routes. A line or shape is a list of whole tenths of a field unit: x and y of its first
 * point, then the step from each point to the next.
 */
export interface MapGround {
  water: readonly (readonly number[])[];
  green: readonly (readonly number[])[];
  /** From the widest roads to the narrowest. */
  roads: readonly (readonly (readonly number[])[])[];
}

export interface MapPalette {
  board: string;
  /** The ground of a map: water, parks, small roads and big ones. */
  water: string;
  green: string;
  road: string;
  roadMain: string;
  grid: string;
  surface: string;
  ink: string;
  ink2: string;
  muted: string;
  idle: string;
  go: string;
  goInk: string;
  wait: string;
  danger: string;
  /** Dark in both themes: what is written on amber. */
  chrome: string;
  /** series[1..9]; series[0] is unused. */
  series: readonly string[];
  font: string;
}

/** The light theme's values, for a canvas that has no element to read them from. */
export const lightPalette: MapPalette = {
  board: '#ffffff',
  water: '#d3e4f1',
  green: '#dcefe0',
  road: '#e3e5e8',
  roadMain: '#cdd1d6',
  grid: '#dfe1e4',
  surface: '#ffffff',
  ink: '#161a1e',
  ink2: '#3b424a',
  muted: '#5c646d',
  idle: '#9aa3ad',
  go: '#00c25a',
  goInk: '#007a38',
  wait: '#f2b400',
  danger: '#c4352b',
  chrome: '#1d2228',
  series: ['', '#2a6fb0', '#c2571a', '#2e8b57', '#7a52b3', '#b0375a', '#8a6a12', '#1f7f8c', '#5d6470', '#a8328f'],
  font: 'sans-serif',
};

/** Reads the design tokens as they apply to an element (so: in the current theme). */
export function readPalette(element: Element): MapPalette {
  const style = getComputedStyle(element);
  const token = (name: string, fallback: string): string => style.getPropertyValue(name).trim() || fallback;
  const series = [''];
  for (let i = 1; i <= 9; i++) series.push(token(`--series-${i}`, lightPalette.series[i] as string));
  return {
    board: token('--board', lightPalette.board),
    water: token('--map-water', lightPalette.water),
    green: token('--map-green', lightPalette.green),
    road: token('--map-road', lightPalette.road),
    roadMain: token('--map-road-main', lightPalette.roadMain),
    grid: token('--board-grid', lightPalette.grid),
    surface: token('--surface', lightPalette.surface),
    ink: token('--ink', lightPalette.ink),
    ink2: token('--ink-2', lightPalette.ink2),
    muted: token('--muted', lightPalette.muted),
    idle: token('--idle', lightPalette.idle),
    go: token('--go', lightPalette.go),
    goInk: token('--go-ink', lightPalette.goInk),
    wait: token('--wait', lightPalette.wait),
    danger: token('--danger', lightPalette.danger),
    chrome: token('--chrome', lightPalette.chrome),
    series,
    font: style.fontFamily || lightPalette.font,
  };
}

function colorOf(palette: MapPalette, color: MapColor): string {
  if (typeof color === 'number') return palette.series[color] ?? palette.ink;
  return palette[color];
}

export interface MapLayout {
  /** The canvas box in CSS pixels. */
  width: number;
  height: number;
  /** Field units to pixels: px = offset + unit * scale. */
  scale: number;
  offsetX: number;
  offsetY: number;
  /** The radius of a stop's mark, in pixels. */
  radius: number;
  /** Whether marks are big enough to carry their label. */
  labels: boolean;
}

const nearestPairs = new WeakMap<readonly MapNode[], number>();

/** The smallest distance between two nodes, in field units (cached per node list). */
function nearestPair(nodes: readonly MapNode[]): number {
  const known = nearestPairs.get(nodes);
  if (known !== undefined) return known;
  let best = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i] as MapNode;
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j] as MapNode;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
  }
  best = Math.sqrt(best);
  nearestPairs.set(nodes, best);
  return best;
}

/** The biggest a mark gets, and the smallest it may shrink to on a crowded map. */
const MAX_RADIUS = 13;
function minRadius(count: number): number {
  return count <= 60 ? 8 : count <= 150 ? 5 : count <= 400 ? 3.5 : 2.5;
}
/** Marks smaller than this carry no label. */
const LABEL_RADIUS = 7.5;

/** Fits a scene into a box of CSS pixels. */
export function layoutMap(scene: RouteMapScene, width: number, height: number): MapLayout {
  const fit = (pad: number): number =>
    Math.max(0.0001, Math.min((width - 2 * pad) / scene.width, (height - 2 * pad) / scene.height));
  const radiusAt = (scale: number): number => {
    const gap = nearestPair(scene.nodes) * scale;
    const wanted = Number.isFinite(gap) ? gap * 0.38 : MAX_RADIUS;
    return Math.max(minRadius(scene.nodes.length), Math.min(MAX_RADIUS, wanted));
  };
  let scale = fit(0);
  let radius = radiusAt(scale);
  if (scene.padding !== 'none') {
    scale = fit(radius + 8);
    radius = radiusAt(scale);
  }
  return {
    width,
    height,
    scale,
    offsetX: (width - scene.width * scale) / 2,
    offsetY: (height - scene.height * scale) / 2,
    radius,
    labels: radius >= LABEL_RADIUS,
  };
}

/** The effects of the moment: what is halfway through an animation. All optional; absent is "at rest". */
export interface MapEffects {
  /** Node -> 0..1: how far a mark's pop has come. */
  pop?: ReadonlyMap<number, number>;
  /** Route id -> how many of its legs are drawn (a fraction draws part of a leg). */
  drawn?: ReadonlyMap<string, number>;
  /** Routes on their way out, with their opacity. */
  fading?: ReadonlyArray<{ route: MapRoute; alpha: number }>;
  /** Spot id -> 0..1: how far a spot's pop has come. */
  spotPop?: ReadonlyMap<string, number>;
  /** 0..1 while the head's ring pulses. */
  pulse?: number;
  /** A mark or spot under the mouse. */
  hover?: { kind: 'node'; node: number } | { kind: 'spot'; id: string } | null;
}

/** The size of a waiting mark beside one that is taken. */
const OPEN_SIZE = 0.68;

/** Ends past 1 before settling: the small overshoot of a mark popping in. */
function overshoot(t: number): number {
  const s = 1.9;
  const u = t - 1;
  return 1 + u * u * ((s + 1) * u + s);
}

/** Continues the path along a line of field points, up to a share of its length. */
function lineAlong(ctx: CanvasRenderingContext2D, layout: MapLayout, line: readonly MapNode[], share: number): void {
  const at = (p: MapNode): [number, number] => [
    layout.offsetX + p.x * layout.scale,
    layout.offsetY + p.y * layout.scale,
  ];
  if (share >= 1) {
    for (const p of line) ctx.lineTo(...at(p));
    return;
  }
  const lengths = line.slice(1).map((p, i) => Math.hypot(p.x - line[i]!.x, p.y - line[i]!.y));
  let left = share * lengths.reduce((sum, length) => sum + length, 0);
  if (line[0]) ctx.lineTo(...at(line[0]));
  for (const [i, length] of lengths.entries()) {
    const [a, b] = [line[i]!, line[i + 1]!];
    const t = length > left ? left / length : 1;
    ctx.lineTo(...at({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
    left -= length;
    if (left <= 0) return;
  }
}

/** The ground as paths in tenths of a field unit, made once. */
interface GroundPaths {
  water: Path2D;
  green: Path2D;
  roads: Path2D[];
}
const groundPaths = new WeakMap<MapGround, GroundPaths>();

function pathsOf(ground: MapGround): GroundPaths {
  const known = groundPaths.get(ground);
  if (known) return known;
  const trace = (lines: readonly (readonly number[])[], closed: boolean): Path2D => {
    const path = new Path2D();
    for (const line of lines) {
      let x = 0;
      let y = 0;
      for (let i = 0; i < line.length; i += 2) {
        x += line[i]!;
        y += line[i + 1]!;
        if (i === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
      if (closed) path.closePath();
    }
    return path;
  };
  const made = {
    water: trace(ground.water, true),
    green: trace(ground.green, true),
    roads: ground.roads.map((lines) => trace(lines, false)),
  };
  groundPaths.set(ground, made);
  return made;
}

/** The width of a road by its class, in field units, and the least it is drawn with, in pixels. */
const ROAD_WIDTHS: readonly (readonly [number, number])[] = [
  [12, 3],
  [8, 2],
  [6, 1.5],
  [3, 0.75],
];

function paintGround(ctx: CanvasRenderingContext2D, ground: MapGround, layout: MapLayout, palette: MapPalette): void {
  const paths = pathsOf(ground);
  const scale = layout.scale / 10;
  ctx.save();
  ctx.translate(layout.offsetX, layout.offsetY);
  ctx.scale(scale, scale);
  ctx.fillStyle = palette.green;
  ctx.fill(paths.green);
  ctx.fillStyle = palette.water;
  ctx.fill(paths.water);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = paths.roads.length - 1; i >= 0; i--) {
    const [width, least] = ROAD_WIDTHS[i] ?? [3, 0.75];
    ctx.lineWidth = Math.max(width * layout.scale, least) / scale;
    ctx.strokeStyle = i < 2 ? palette.roadMain : palette.road;
    ctx.stroke(paths.roads[i]!);
  }
  ctx.restore();
}

function strokeRoute(
  ctx: CanvasRenderingContext2D,
  scene: RouteMapScene,
  layout: MapLayout,
  route: MapRoute,
  legs: number
): void {
  const { nodes } = scene;
  const px = (node: number): number => layout.offsetX + (nodes[node]?.x ?? 0) * layout.scale;
  const py = (node: number): number => layout.offsetY + (nodes[node]?.y ?? 0) * layout.scale;
  const { path } = route;
  if (path.length < 2 || legs <= 0) return;
  ctx.beginPath();
  ctx.moveTo(px(path[0] as number), py(path[0] as number));
  const whole = Math.min(path.length - 1, Math.floor(legs));
  const part = legs - whole;
  for (let i = 1; i <= whole; i++) {
    if (scene.leg) lineAlong(ctx, layout, scene.leg(path[i - 1] as number, path[i] as number), 1);
    else ctx.lineTo(px(path[i] as number), py(path[i] as number));
  }
  if (part > 0 && whole < path.length - 1) {
    const from = path[whole] as number;
    const to = path[whole + 1] as number;
    if (scene.leg) lineAlong(ctx, layout, scene.leg(from, to), part);
    else ctx.lineTo(px(from) + (px(to) - px(from)) * part, py(from) + (py(to) - py(from)) * part);
  }
  ctx.stroke();
}

function routeStyle(
  ctx: CanvasRenderingContext2D,
  layout: MapLayout,
  palette: MapPalette,
  route: MapRoute,
  alpha: number
): void {
  const width = Math.max(1.25, Math.min(3.5, layout.radius * 0.3));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = colorOf(palette, route.color);
  if (route.style === 'ghost') {
    ctx.lineWidth = Math.max(1, width * 0.7);
    ctx.globalAlpha = 0.45 * alpha;
    ctx.setLineDash([]);
  } else if (route.style === 'dashed') {
    ctx.lineWidth = Math.max(1, width * 0.6);
    ctx.globalAlpha = 0.7 * alpha;
    ctx.setLineDash([1, width * 2]);
  } else {
    ctx.lineWidth = width;
    ctx.globalAlpha = 0.9 * alpha;
    ctx.setLineDash([]);
  }
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function paintHome(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, palette: MapPalette): void {
  // The depot: a dark tile with a small house, as on optimaru.com's maps.
  const half = r + 2;
  roundedRect(ctx, x - half, y - half, half * 2, half * 2, Math.max(2, half * 0.28));
  ctx.fillStyle = palette.ink;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.surface;
  ctx.stroke();
  if (r < 6) return;
  const s = half * 0.56;
  ctx.beginPath();
  ctx.moveTo(x - s, y - s * 0.05);
  ctx.lineTo(x, y - s * 0.95);
  ctx.lineTo(x + s, y - s * 0.05);
  ctx.lineTo(x + s * 0.68, y - s * 0.05);
  ctx.lineTo(x + s * 0.68, y + s * 0.85);
  ctx.lineTo(x - s * 0.68, y + s * 0.85);
  ctx.lineTo(x - s * 0.68, y - s * 0.05);
  ctx.closePath();
  ctx.fillStyle = palette.surface;
  ctx.fill();
}

function paintMarker(
  ctx: CanvasRenderingContext2D,
  marker: MapMarker,
  x: number,
  y: number,
  layout: MapLayout,
  palette: MapPalette,
  popped: number | undefined,
  pulse: number | undefined,
  hovered: boolean
): void {
  const base = layout.radius;
  const lifted = marker.ring === 'lifted';
  // A mark grows from the dot it was. Until its pop begins (the line has not reached it) it still is that dot.
  const waits = popped === 0 && marker.shape !== 'home';
  const scale =
    (popped === undefined || waits ? 1 : OPEN_SIZE + (1 - OPEN_SIZE) * overshoot(popped)) * (lifted ? 1.12 : 1);
  const r = base * scale;
  const color = colorOf(palette, marker.color);
  const dim = marker.state === 'dim';
  ctx.setLineDash([]);
  ctx.globalAlpha = dim ? 0.38 : 1;

  /** The outline of the mark, `gap` pixels away from it: round for a stop, square for the home tile. */
  const outline = (size: number, gap: number): void => {
    if (marker.shape === 'home') {
      const half = size + 2 + gap;
      roundedRect(ctx, x - half, y - half, half * 2, half * 2, Math.max(2, half * 0.34));
    } else {
      ctx.beginPath();
      ctx.arc(x, y, size + gap, 0, Math.PI * 2);
    }
  };

  if (marker.ring === 'head' && pulse !== undefined && pulse < 1) {
    // A ring that grows and fades: here is where the path stands.
    outline(base, 3 + pulse * base * 1.3);
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.globalAlpha = (1 - pulse) * 0.7;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  if (marker.shape === 'home') {
    paintHome(ctx, x, y, r, palette);
  } else if (marker.state === 'unserved') {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.lineWidth = Math.min(2.5, Math.max(1, r * 0.3));
    ctx.strokeStyle = palette.danger;
    ctx.setLineDash([4, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
    const c = r * 0.42;
    ctx.beginPath();
    ctx.moveTo(x - c, y - c);
    ctx.lineTo(x + c, y + c);
    ctx.moveTo(x + c, y - c);
    ctx.lineTo(x - c, y + c);
    ctx.lineCap = 'round';
    ctx.stroke();
  } else if (marker.state === 'open' || waits) {
    // Waiting: a plain dot, smaller than a mark that is taken, so taking it is a visible change.
    ctx.beginPath();
    ctx.arc(x, y, r * (hovered ? 0.86 : OPEN_SIZE), 0, Math.PI * 2);
    ctx.fillStyle = hovered ? palette.ink2 : waits ? palette.idle : color;
    ctx.fill();
    if (r >= 4) {
      ctx.lineWidth = r >= 7 ? 2 : 1;
      ctx.strokeStyle = palette.surface;
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    if (r >= 4) {
      ctx.lineWidth = r >= 7 ? 2 : 1;
      ctx.strokeStyle = palette.surface;
      ctx.stroke();
    }
  }

  if (marker.state === 'late') {
    ctx.beginPath();
    ctx.arc(x, y, r + Math.max(3, r * 0.5), 0, Math.PI * 2);
    ctx.lineWidth = Math.min(3, Math.max(1.5, r * 0.3));
    ctx.strokeStyle = palette.wait;
    ctx.stroke();
  }

  if (lifted || marker.ring === 'head' || hovered) {
    outline(r, 4);
    ctx.lineWidth = lifted ? 2.5 : 2;
    ctx.strokeStyle = lifted || hovered ? palette.ink : color;
    ctx.globalAlpha = hovered && !lifted && marker.ring !== 'head' ? 0.45 : dim ? 0.38 : 1;
    ctx.stroke();
    ctx.globalAlpha = dim ? 0.38 : 1;
  }

  if (
    layout.labels &&
    !waits &&
    marker.label !== undefined &&
    marker.shape !== 'home' &&
    marker.state !== 'open' &&
    marker.state !== 'unserved'
  ) {
    const size = Math.round(Math.max(9, r * (marker.label.length > 2 ? 0.78 : 0.95)));
    ctx.font = `700 ${size}px ${palette.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = palette.surface;
    ctx.fillText(marker.label, x, y + size * 0.06);
  }

  if (marker.note) {
    const size = Math.round(Math.max(11, base));
    ctx.font = `650 ${size}px ${palette.font}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = palette.surface;
    ctx.strokeText(marker.note, x + r + 8, y);
    ctx.fillStyle = palette.ink;
    ctx.fillText(marker.note, x + r + 8, y);
  }
  ctx.globalAlpha = 1;
}

/** The radius of a spot's mark, in pixels. */
export function spotRadius(layout: MapLayout): number {
  return Math.max(8, Math.min(11, layout.radius * 0.85));
}

/**
 * Where the spots' marks stand, in field units. A spot that lies under a node's mark or under another spot is
 * moved out from there, just far enough to be seen and tapped; the others stay where they are.
 */
export function placeSpots(scene: RouteMapScene, layout: MapLayout): MapNode[] {
  const spots = scene.spots ?? [];
  if (spots.length === 0) return [];
  const mark = spotRadius(layout);
  const placed: MapNode[] = [];
  for (const spot of spots) {
    let { x, y } = spot;
    // Pushed off one mark it may land on the next: a few rounds settle it, and a crowded corner stays crowded.
    for (let round = 0; round < 4; round++) {
      let moved = false;
      const leave = (from: MapNode, reach: number): void => {
        const apart = reach / layout.scale;
        const dx = x - from.x;
        const dy = y - from.y;
        const d = Math.hypot(dx, dy);
        if (d >= apart) return;
        // Exactly on top of it there is no direction to go: up.
        x = from.x + (d === 0 ? 0 : (dx / d) * apart);
        y = from.y + (d === 0 ? -apart : (dy / d) * apart);
        moved = true;
      };
      for (const node of scene.nodes) leave(node, layout.radius + mark + 1);
      for (const other of placed) leave(other, 2 * mark + 1);
      if (!moved) break;
    }
    placed.push({ x: Math.min(scene.width, Math.max(0, x)), y: Math.min(scene.height, Math.max(0, y)) });
  }
  return placed;
}

function paintSpot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  layout: MapLayout,
  palette: MapPalette,
  popped: number | undefined,
  hovered: boolean
): void {
  const r = spotRadius(layout) * (popped === undefined ? 1 : Math.max(0.2, overshoot(popped))) * (hovered ? 1.12 : 1);
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = palette.wait;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.surface;
  ctx.stroke();
  const c = r * 0.38;
  ctx.beginPath();
  ctx.moveTo(x - c, y - c);
  ctx.lineTo(x + c, y + c);
  ctx.moveTo(x + c, y - c);
  ctx.lineTo(x - c, y + c);
  ctx.lineWidth = Math.max(1.5, r * 0.2);
  ctx.lineCap = 'round';
  ctx.strokeStyle = palette.chrome;
  ctx.stroke();
}

/** A small sign above the dragged point, where the finger does not cover it; below it near the top edge. */
function paintTetherLabel(
  ctx: CanvasRenderingContext2D,
  label: string,
  x: number,
  y: number,
  layout: MapLayout,
  palette: MapPalette,
  good = false
): void {
  const height = 26;
  ctx.font = `650 14px ${palette.font}`;
  const width = Math.ceil(ctx.measureText(label).width) + 18;
  const left = Math.max(4, Math.min(layout.width - width - 4, x - width / 2));
  const above = y - 34 - height;
  const top = above >= 4 ? above : Math.min(layout.height - height - 4, y + 30);
  roundedRect(ctx, left, top, width, height, 4);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = good ? palette.goInk : palette.ink2;
  ctx.stroke();
  ctx.fillStyle = good ? palette.goInk : palette.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, left + width / 2, top + height / 2 + 1);
}

/**
 * Paints a scene. The context must already be scaled so that one unit is one CSS pixel (the caller applies
 * the device pixel ratio). Everything in the layout's box is painted over, the field included.
 */
export function paintMap(
  ctx: CanvasRenderingContext2D,
  scene: RouteMapScene,
  layout: MapLayout,
  palette: MapPalette,
  effects: MapEffects = {}
): void {
  const { nodes } = scene;
  const px = (x: number): number => layout.offsetX + x * layout.scale;
  const py = (y: number): number => layout.offsetY + y * layout.scale;

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.fillStyle = palette.board;
  ctx.fillRect(0, 0, layout.width, layout.height);

  if (scene.ground) paintGround(ctx, scene.ground, layout, palette);

  const cell = (scene.grid ?? 0) * layout.scale;
  if (cell >= 6) {
    // From the field's corner outwards, over the whole box: a box of another shape than the field shows more
    // of the same ground, not a bare margin. A line right beside the box's own border would double it.
    const lines = (offset: number, length: number): number[] => {
      const list: number[] = [];
      for (let at = offset - Math.floor(offset / cell) * cell; at < length; at += cell) {
        if (at > 3 && at < length - 3) list.push(Math.round(at) + 0.5);
      }
      return list;
    };
    ctx.beginPath();
    for (const x of lines(layout.offsetX, layout.width)) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, layout.height);
    }
    for (const y of lines(layout.offsetY, layout.height)) {
      ctx.moveTo(0, y);
      ctx.lineTo(layout.width, y);
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = palette.grid;
    ctx.stroke();
  }

  for (const fade of effects.fading ?? []) {
    routeStyle(ctx, layout, palette, fade.route, fade.alpha);
    strokeRoute(ctx, scene, layout, fade.route, fade.route.path.length - 1);
  }
  for (const route of scene.routes) {
    routeStyle(ctx, layout, palette, route, 1);
    strokeRoute(ctx, scene, layout, route, effects.drawn?.get(route.id) ?? route.path.length - 1);
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);

  if (scene.tether) {
    const from = nodes[scene.tether.node];
    if (from) {
      ctx.beginPath();
      ctx.moveTo(px(from.x), py(from.y));
      ctx.lineTo(px(scene.tether.x), py(scene.tether.y));
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = palette.ink2;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(px(scene.tether.x), py(scene.tether.y), Math.max(4, layout.radius * 0.5), 0, Math.PI * 2);
      ctx.fillStyle = palette.ink2;
      ctx.globalAlpha = 0.5;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  const places = placeSpots(scene, layout);
  (scene.spots ?? []).forEach((spot, index) => {
    const at = places[index] ?? spot;
    const hovered = effects.hover?.kind === 'spot' && effects.hover.id === spot.id;
    paintSpot(ctx, px(at.x), py(at.y), layout, palette, effects.spotPop?.get(spot.id), hovered);
  });

  for (const marker of scene.markers) {
    const node = nodes[marker.node];
    if (!node) continue;
    const hovered = effects.hover?.kind === 'node' && effects.hover.node === marker.node;
    paintMarker(
      ctx,
      marker,
      px(node.x),
      py(node.y),
      layout,
      palette,
      effects.pop?.get(marker.node),
      marker.ring === 'head' ? effects.pulse : undefined,
      hovered
    );
  }

  if (scene.tether?.label) {
    paintTetherLabel(
      ctx,
      scene.tether.label,
      px(scene.tether.x),
      py(scene.tether.y),
      layout,
      palette,
      scene.tether.good
    );
  }
  ctx.restore();
}
