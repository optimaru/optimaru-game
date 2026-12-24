// Seeded random numbers. Every puzzle is generated from a seed alone, so the same seed must give the same
// puzzle in every browser and under Node: only 32-bit integer arithmetic (Math.imul, shifts) is used, never
// Math.random, and a float is always one 32-bit integer divided by 2^32.

export interface Rng {
  /** Uniform in [0, 1). */
  next(): number;
  /** An integer in [lo, hi], both ends included. */
  int(lo: number, hi: number): number;
  /** A float in [lo, hi). */
  float(lo: number, hi: number): number;
  /** True with probability p. */
  chance(p: number): boolean;
  /** One element of a non-empty list. */
  pick<T>(items: readonly T[]): T;
  /** Shuffles the list in place (Fisher-Yates) and returns it. */
  shuffle<T>(items: T[]): T[];
  /** An independent generator derived from this one's seed and a label; drawing from it does not advance this one. */
  fork(label: string): Rng;
}

/** xmur3: a string to a stream of 32-bit hashes. */
function hasher(text: string): () => number {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
}

/** A 32-bit hash of a string (stable across platforms). */
export function hash32(text: string): number {
  return hasher(text)();
}

export function createRng(seed: string | number): Rng {
  const seedText = String(seed);
  const h = hasher(seedText);
  // sfc32 state.
  let a = h();
  let b = h();
  let c = h();
  let d = h();
  const nextU32 = (): number => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  // The first outputs of sfc32 are weakly mixed.
  for (let i = 0; i < 12; i++) nextU32();

  const rng: Rng = {
    next: () => nextU32() / 4294967296,
    int(lo, hi) {
      if (!Number.isInteger(lo) || !Number.isInteger(hi) || hi < lo) {
        throw new RangeError(`int(${lo}, ${hi}): need integers with lo <= hi`);
      }
      return lo + Math.floor(rng.next() * (hi - lo + 1));
    },
    float: (lo, hi) => lo + rng.next() * (hi - lo),
    chance: (p) => rng.next() < p,
    pick(items) {
      if (items.length === 0) throw new RangeError('pick: empty list');
      return items[Math.floor(rng.next() * items.length)] as (typeof items)[number];
    },
    shuffle(items) {
      for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        const tmp = items[i] as (typeof items)[number];
        items[i] = items[j] as (typeof items)[number];
        items[j] = tmp;
      }
      return items;
    },
    fork: (label) => createRng(`${seedText}/${label}`),
  };
  return rng;
}
