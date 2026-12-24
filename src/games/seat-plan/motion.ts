// The two hooks under the board: numbers that glide to new values, and the size of the box the board is given.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { prefersCalm } from '@/ui/hooks';

const GLIDE_MS = 220;

/**
 * Numbers on their way to `targets`. Each change takes a moment, so the eye can follow it; with reduced motion, or when
 * there are more or fewer numbers than before, it is there at once. The two numbers from `held` on are a tile in the
 * player's hand and never lag behind.
 */
export function useGlide(targets: readonly number[], held: number | null): readonly number[] {
  const [shown, setShown] = useState(targets);
  const at = useRef(targets);
  useEffect(() => {
    const from = at.current;
    if (from.length === targets.length && from.every((value, i) => value === targets[i])) return;
    const show = (values: readonly number[]): void => {
      at.current = values;
      setShown(values);
    };
    // Another number of numbers has nothing to glide from.
    if (from.length !== targets.length) return show(targets);
    const begin = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      const t = prefersCalm() ? 1 : Math.min(1, Math.max(0, now - begin) / GLIDE_MS);
      const left = (1 - t) ** 3;
      const inHand = (i: number): boolean => held !== null && (i === held || i === held + 1);
      show(targets.map((to, i) => (inHand(i) ? to : to + ((from[i] as number) - to) * left)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [targets, held]);
  return shown.length === targets.length ? shown : targets;
}

/** The inner size of an element in whole pixels, followed as it changes; null until it is known. */
export function useSize(element: RefObject<HTMLElement | null>): { width: number; height: number } | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const box = element.current;
    if (!box) return;
    const measure = (): void => {
      const { clientWidth: width, clientHeight: height } = box;
      if (width === 0 || height === 0) return;
      setSize((known) => (known && known.width === width && known.height === height ? known : { width, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [element]);
  return size;
}
