// Small hooks the shell and the boards share: the page's store, numbers that move, the motion setting, the size of an
// element.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';
import type { DateKey } from '@/lib/daily';
import { localDateKey } from '@/lib/daily';
import type { Store, StoreData } from '@/lib/storage';
import { browserStore, emptyData } from '@/lib/storage';

/** The visitor's date, by the clock and the time zone of the device. */
export function today(): DateKey {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  // A device without a known zone reports 'Etc/Unknown', a name that Intl refuses.
  return localDateKey(new Date(), timeZone === 'Etc/Unknown' ? 'UTC' : timeZone);
}

/** The page's one store (local storage; memory where there is none). */
export function pageStore(): Store {
  return browserStore(today);
}

/**
 * The visitor's date, kept up to date: a page left open past midnight, or shown again the next morning,
 * finds out within a minute.
 */
export function useToday(): DateKey {
  const [date, setDate] = useState(today);
  useEffect(() => {
    const check = (): void => setDate(today());
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return date;
}

const nothingStored = emptyData();

/**
 * What the site remembers, kept up to date: results, the streak, best ranks. On the server and in the
 * first render after it, it is empty, so a server-rendered component hydrates cleanly.
 */
export function useStoreData(): StoreData {
  const store = pageStore();
  return useSyncExternalStore(store.subscribe, store.read, () => nothingStored);
}

/** True when the visitor asked for less motion. Safe to call anywhere in the browser. */
export function prefersCalm(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const TWEEN_MS = 280;

/**
 * A whole number that runs to its new value instead of jumping: the live score. Returns the value to show
 * now. With reduced motion (or with nothing to run from) it is the target at once.
 */
export function useTween(target: number | null): number | null {
  const [shown, setShown] = useState(target);
  const last = useRef(target);
  useEffect(() => {
    const from = last.current;
    if (target === null || from === null || from === target || prefersCalm()) {
      last.current = target;
      setShown(target);
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / TWEEN_MS);
      const value = Math.round(from + (target - from) * (1 - (1 - t) * (1 - t)));
      last.current = value;
      setShown(value);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

const GLIDE_MS = 220;

/**
 * Numbers on their way to `targets`. Each change takes a moment, so the eye can follow it; with reduced motion, or when
 * there are more or fewer numbers than before, it is there at once. The `heldCount` numbers from `held` on are in the
 * player's hand and never lag behind.
 */
export function useGlide(targets: readonly number[], held: number | null, heldCount = 1): readonly number[] {
  const [shown, setShown] = useState(targets);
  const at = useRef(targets);
  useEffect(() => {
    const from = at.current;
    if (from.length === targets.length && from.every((value, i) => value === targets[i])) return;
    const show = (values: readonly number[]): void => {
      at.current = values;
      setShown(values);
    };
    if (from.length !== targets.length) return show(targets);
    const begin = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      const t = prefersCalm() ? 1 : Math.min(1, Math.max(0, now - begin) / GLIDE_MS);
      const left = (1 - t) ** 3;
      const inHand = (i: number): boolean => held !== null && i >= held && i < held + heldCount;
      show(targets.map((to, i) => (inHand(i) ? to : to + ((from[i] as number) - to) * left)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [targets, held, heldCount]);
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
