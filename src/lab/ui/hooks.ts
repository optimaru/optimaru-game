// The Lab's small hooks: reading a session, the size of a box, the text in the editor.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';
import type { CodeLanguage } from '../run/types.ts';
import type { Desk, DeskText } from './desk';
import { readDesk, writeDesk } from './desk';
import type { Session, SessionState } from './session';

const nothing: SessionState = { answers: [], shown: null, recent: [], engineRun: null, codeRun: null };
const silent = (): (() => void) => () => {};
const none = (): SessionState => nothing;

/** The state of the open instance's session; empty while there is none. */
export function useSession(session: Session | null): SessionState {
  return useSyncExternalStore(session?.subscribe ?? silent, session?.getState ?? none, none);
}

/** The width of an element, in whole CSS pixels; 0 until it is known. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = (): void => setWidth(Math.round(element.getBoundingClientRect().width));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function drawer(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    // Blocked: reading the property itself throws.
    return null;
  }
}

/** How long the editor has to rest before its text is written down. */
const REST_MS = 400;

export interface DeskHands {
  desk: Desk;
  setLanguage(language: CodeLanguage): void;
  /** Null goes back to the starter program. */
  setText(language: CodeLanguage, text: DeskText | null): void;
}

/** What the visitor wrote, read once and written down shortly after every change, and when the page is left. */
export function useDesk(): DeskHands {
  const [desk, setDesk] = useState(() => readDesk(drawer()));
  const waiting = useRef<Desk | null>(null);
  useEffect(() => {
    const write = (): void => {
      if (waiting.current !== null) writeDesk(drawer(), waiting.current);
      waiting.current = null;
    };
    // A phone may never come back to a page that was put aside.
    document.addEventListener('visibilitychange', write);
    window.addEventListener('pagehide', write);
    return () => {
      write();
      document.removeEventListener('visibilitychange', write);
      window.removeEventListener('pagehide', write);
    };
  }, []);
  useEffect(() => {
    if (waiting.current === null) return;
    const timer = setTimeout(() => {
      writeDesk(drawer(), desk);
      waiting.current = null;
    }, REST_MS);
    return () => clearTimeout(timer);
  }, [desk]);
  const change = useCallback((next: (desk: Desk) => Desk): void => {
    setDesk((before) => {
      const after = next(before);
      waiting.current = after;
      return after;
    });
  }, []);
  const setLanguage = useCallback((language: CodeLanguage) => change((before) => ({ ...before, language })), [change]);
  const setText = useCallback(
    (language: CodeLanguage, text: DeskText | null) =>
      change((before) => ({ ...before, texts: { ...before.texts, [language]: text } })),
    [change]
  );
  return { desk, setLanguage, setText };
}

/** Scrolls to a part of the page unless its beginning is in view: a page that moves without need is a nuisance. */
export function bringIntoView(element: HTMLElement | null): void {
  if (element === null) return;
  const { top } = element.getBoundingClientRect();
  // The header stays on top of the page; the page's own padding for it leaves some air besides.
  const covered = (Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) - 20;
  if (top < covered || top > window.innerHeight / 2) element.scrollIntoView({ block: 'start' });
}

/** Hands text to the visitor as a file. */
export function saveFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the address only after the click has been dealt with.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
