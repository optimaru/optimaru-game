// The Lab's hands in a real browser: what the store (lab.ts) asks for and the tests replace.
import { loadInstance } from '@/lab';
import type { CatalogEntry } from '@/lab';
import { asset } from '@/lib/paths';
import type { CodeRunner } from '../run/types.ts';
import { readBoard } from './board';
import { browserStore } from './files';
import type { LabEnvironment } from './lab';
import { prepare } from './prepare';
import { notLoaded } from './problems';

/** A file that has not arrived after this long will not come from this address; the next one is tried. */
const PATIENCE_MS = 20_000;

/** The text of a published instance's file, held to its fingerprint by the data layer. */
async function download(entry: CatalogEntry, signal: AbortSignal): Promise<string> {
  let text = '';
  await loadInstance(entry, {
    asset,
    signal,
    async fetch(url) {
      const controller = new AbortController();
      const stop = (): void => controller.abort(signal.reason);
      signal.addEventListener('abort', stop);
      const timer = setTimeout(() => controller.abort(new Error('no answer in time')), PATIENCE_MS);
      try {
        const response = await fetch(url, { signal: controller.signal });
        text = response.ok ? await response.text() : '';
        const { ok, status } = response;
        return { ok, status, text: async () => text };
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', stop);
      }
    },
  });
  return text;
}

/**
 * Tells the page before its next frame, and leaves it three quarters of its time: when drawing an answer takes long (a
 * thousand customers, a slow phone), the next one waits longer. Improvements that come meanwhile are drawn together.
 */
export function pacer(): (call: () => void) => () => void {
  let quietUntil = 0;
  return (call) => {
    let frame = 0;
    const draw = (): void => {
      frame = requestAnimationFrame(() => {
        const from = performance.now();
        call();
        // React has drawn what `call` changed by the time this runs: it renders a store's change in a microtask.
        queueMicrotask(() => {
          const now = performance.now();
          quietUntil = now + Math.min(250, 3 * (now - from));
        });
      });
    };
    const wait = quietUntil - performance.now();
    const timer = wait > 4 ? setTimeout(draw, wait) : 0;
    if (timer === 0) draw();
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  };
}

function ticks(call: (sinceMs: number) => void): () => void {
  const from = performance.now();
  const timer = setInterval(() => call(performance.now() - from), 100);
  return () => clearInterval(timer);
}

let runner: Promise<CodeRunner> | null = null;

/** The one runner of the page; its code is loaded when a program is about to run. */
export function getRunner(): Promise<CodeRunner> {
  runner ??= import('../run/index.ts').then(({ createCodeRunner }) => createCodeRunner(), notLoaded);
  // A module that did not arrive is asked for again the next time.
  runner.catch(() => (runner = null));
  return runner;
}

export function getDrive(): Promise<typeof import('../drive/index.ts').driveEngine> {
  return import('../drive/index.ts').then(({ driveEngine }) => driveEngine, notLoaded);
}

export function browserEnvironment(onSite: ReadonlySet<string>): LabEnvironment {
  return {
    files: browserStore(),
    prepare,
    download,
    onSite,
    readBoard,
    session: { drive: getDrive, runner: getRunner, later: pacer(), ticks },
    pause: () => new Promise((resolve) => setTimeout(resolve)),
    setAddress(search, replace) {
      const url = `${location.pathname}${search}`;
      // A sandboxed page may not touch its history; the Lab works without.
      try {
        if (replace) history.replaceState(null, '', url);
        else history.pushState(null, '', url);
      } catch {
        // The address stays as it is.
      }
    },
    now: () => Date.now(),
  };
}
