// Small hooks the shell's components share: the page's store, a number that moves, the motion setting.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DateKey } from '@/lib/daily';
import { localDateKey } from '@/lib/daily';
import type { Store, StoreData } from '@/lib/storage';
import { browserStore, emptyData } from '@/lib/storage';

/** The visitor's date, by the clock of the device. */
export function today(): DateKey {
  return localDateKey(new Date());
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
