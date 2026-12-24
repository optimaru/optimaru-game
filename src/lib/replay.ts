// The slowed replay of the engine's solve. The engine is done in milliseconds, far too fast to watch, so
// after the reveal the board steps through its real new-best answers at a pace a person can follow. Every
// frame is an answer the engine actually held, shown with its real step and its real time.

export interface ReplayPlan {
  /** Indices into the frames to show, in order. The first and the last frame are always among them. */
  frames: number[];
  /** How long each shown frame stays, in milliseconds. */
  holdMs: number;
}

export interface ReplayOptions {
  /** The most frames to show; a longer solve is thinned evenly. */
  maxFrames?: number;
  /** How long the whole replay should take at most, in milliseconds. */
  targetMs?: number;
  /** The shortest and the longest a frame may stay. */
  minHoldMs?: number;
  maxHoldMs?: number;
}

/**
 * Which frames to show and for how long. Few frames are held long enough to read; many are thinned to
 * `maxFrames` and sped up so the replay never drags.
 */
export function planReplay(frameCount: number, options: ReplayOptions = {}): ReplayPlan {
  const maxFrames = Math.max(2, options.maxFrames ?? 12);
  const targetMs = options.targetMs ?? 6000;
  const minHoldMs = options.minHoldMs ?? 380;
  const maxHoldMs = options.maxHoldMs ?? 1100;
  if (frameCount <= 0) return { frames: [], holdMs: maxHoldMs };
  const frames: number[] = [];
  if (frameCount <= maxFrames) {
    for (let i = 0; i < frameCount; i++) frames.push(i);
  } else {
    // Evenly spread, ends included; rounding never repeats an index because frameCount > maxFrames.
    for (let k = 0; k < maxFrames; k++) frames.push(Math.round((k * (frameCount - 1)) / (maxFrames - 1)));
  }
  const holdMs = Math.min(maxHoldMs, Math.max(minHoldMs, Math.round(targetMs / frames.length)));
  return { frames, holdMs };
}

/** Thins a list to at most `limit` items, keeping the first and the last (for storing a long solve). */
export function thin<T>(items: readonly T[], limit: number): T[] {
  if (items.length <= limit) return [...items];
  return planReplay(items.length, { maxFrames: limit }).frames.map((index) => items[index] as T);
}
