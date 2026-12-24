// Exact integer square roots, and the two distance rules built on them.
//
// A benchmark convention is a rounding rule, and a checker that is one unit off is useless, so no distance is
// ever a floating-point result that was rounded "close enough". Math.sqrt gives a first guess; integer
// multiplications, exact below 2^53, settle it. isqrt.test.ts holds every function here to BigInt arithmetic.

/** The largest argument isqrt accepts: (2^26)^2, so the guess and the guess plus one square exactly. */
export const ISQRT_MAX = 2 ** 52;

/** floor(sqrt(v)) for an integer 0 <= v <= ISQRT_MAX. */
export function isqrt(v: number): number {
  let r = Math.floor(Math.sqrt(v));
  // The language does not promise a correctly rounded Math.sqrt, so nothing is taken on trust: the loops end at
  // the one r with r^2 <= v < (r + 1)^2, whatever the guess was, and both products are exact (r <= 2^26).
  while (r * r > v) r -= 1;
  while ((r + 1) * (r + 1) <= v) r += 1;
  return r;
}

/**
 * The TSPLIB EUC_2D distance: floor(sqrt(dx^2 + dy^2) + 0.5), the nearest integer with halves rounded up.
 *
 * sqrt(s) + 1/2 = (sqrt(4s) + 1) / 2, and floor((t + 1) / 2) only depends on floor(t), so the result is
 * (isqrt(4s) + 1) >> 1 with no half-way case left to floating point.
 */
export function roundedDistance(dx: number, dy: number): number {
  return Math.floor((isqrt(4 * (dx * dx + dy * dy)) + 1) / 2);
}

/**
 * The Euclidean distance truncated to one decimal, in tenths: floor(10 * sqrt(dx^2 + dy^2)), which is
 * isqrt(100 * (dx^2 + dy^2)).
 */
export function truncatedTenths(dx: number, dy: number): number {
  return isqrt(100 * (dx * dx + dy * dy));
}
