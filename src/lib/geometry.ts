// Plane geometry for the boards: do two legs cross, where, what is nearest to a point, and cubic curves.
// Coordinates are numbers in the board's own units; with integer coordinates the crossing test is exact.

export interface Point {
  x: number;
  y: number;
}

/** Twice the signed area of the triangle a, b, c: positive when c is to the left of a -> b. */
function turn(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/**
 * True when the segments a-b and c-d cross at a single point inside both of them. Segments that only touch
 * at an end, or lie along each other, do not cross: two legs that share a stop are not a crossing.
 */
export function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const t1 = turn(a, b, c);
  const t2 = turn(a, b, d);
  const t3 = turn(c, d, a);
  const t4 = turn(c, d, b);
  return ((t1 > 0 && t2 < 0) || (t1 < 0 && t2 > 0)) && ((t3 > 0 && t4 < 0) || (t3 < 0 && t4 > 0));
}

/** The point where the lines through a-b and c-d meet; null when they are parallel. */
export function crossingPoint(a: Point, b: Point, c: Point, d: Point): Point | null {
  const denominator = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (denominator === 0) return null;
  const s = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / denominator;
  return { x: a.x + s * (b.x - a.x), y: a.y + s * (b.y - a.y) };
}

/** The squared distance between two points. */
export function distance2(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** The squared distance from p to the segment a-b. */
export function distanceToSegment2(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (length2 === 0) return distance2(p, a);
  const s = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  return distance2(p, { x: a.x + s * dx, y: a.y + s * dy });
}

/** A cubic curve: from, two controls, to. */
export type Curve = readonly [Point, Point, Point, Point];

/** The point of a curve at t, from 0 (its start) to 1 (its end). */
export function pointOn([a, b, c, d]: Curve, t: number): Point {
  const u = 1 - t;
  const [p, q, r, s] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return { x: p * a.x + q * b.x + r * c.x + s * d.x, y: p * a.y + q * b.y + r * c.y + s * d.y };
}

/** A curve as the `d` of an SVG path. */
export function pathOf([a, b, c, d]: Curve): string {
  const at = ({ x, y }: Point): string => `${x.toFixed(1)} ${y.toFixed(1)}`;
  return `M${at(a)}C${at(b)} ${at(c)} ${at(d)}`;
}

/**
 * The floor of the square root of a non-negative integer, exact: Math.sqrt is correctly rounded everywhere,
 * and the two loops take back the one unit a rounding can be off by. Distances made with it are the same
 * integers in every browser.
 */
export function isqrt(value: number): number {
  let root = Math.floor(Math.sqrt(value));
  while (root * root > value) root -= 1;
  while ((root + 1) * (root + 1) <= value) root += 1;
  return root;
}
