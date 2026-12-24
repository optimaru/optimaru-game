// Every number that bounds a run, in one place. The page checks against them, and the sandbox gets them with its
// setup (sandbox/supervisor.js, sandbox/program.js), so the two sides cannot disagree.

export interface Limits {
  /** The longest program text, in characters. */
  sourceChars: number;
  /** The longest time limit, in milliseconds. */
  longestMs: number;
  /**
   * How long after its time limit a program is killed, in milliseconds: the time a program that watches
   * lab.timeLeft() has to hand over its answer.
   */
  graceMs: number;
  /** How long the page waits for the sandbox to confirm a kill before it removes the whole frame, in milliseconds. */
  killMs: number;
  /** How long a worker that is ready may take to begin with a program (building the problem), in milliseconds. */
  startMs: number;
  /** During a run the supervisor gives a sign of life once a second. After this much silence the page gives it up. */
  silenceMs: number;
  /** The sandbox talks to the page at most once in this many milliseconds, always with the latest report. */
  flushMs: number;
  /** Reports a program may hand over at once without waiting ... */
  reportBurst: number;
  /** ... and the rate at which that allowance comes back. Faster than that, lab.report takes its time. */
  reportsPerSecond: number;
  /** The log of a run: lines, characters in all, and characters of one line. */
  logLines: number;
  logChars: number;
  logLineChars: number;
}

export const LIMITS: Readonly<Limits> = Object.freeze({
  sourceChars: 1_000_000,
  longestMs: 3_600_000,
  graceMs: 500,
  killMs: 1_000,
  startMs: 30_000,
  silenceMs: 10_000,
  flushMs: 50,
  reportBurst: 5_000,
  reportsPerSecond: 1_000,
  logLines: 1_000,
  logChars: 200_000,
  logLineChars: 4_000,
});

/**
 * The most numbers one answer may hold (its routes and its customers together) for a problem of n customers: far
 * more than a right answer needs, so that a wrong one still reaches the checker, and few enough to draw.
 */
export function maxCells(n: number): number {
  return 4 * n + 1_000;
}
