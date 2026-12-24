// The contract between the Lab page and the runner that executes a visitor's own solver in the browser
// (src/lab/run/). The page imports `createCodeRunner` from './index.ts' and knows nothing of how it works.
//
// A visitor's program is untrusted code, also when the visitor wrote it: it runs in a worker inside a sandboxed
// frame of an opaque origin, with no network, no storage and no way to reach the page, and it is killed at its
// time limit. It never starts by itself: only a press of the Run button starts it, never a link.
import type { Text } from '@/i18n';
import type { Problem } from '../problem.ts';

export type CodeLanguage = 'javascript' | 'python';

export interface CodeRequest {
  language: CodeLanguage;
  /**
   * The visitor's program. It defines `solve(problem, lab)` and returns the routes: a list of routes, each a
   * list of customers (1..n) in visit order, without the depot. `problem` is the Problem below as plain data
   * (in Python an object with the same names); `lab` offers
   *   report(routes)   hands over a better answer while the search goes on (it is drawn at once);
   *   timeLeft()       milliseconds until the program is stopped (time_left() in Python, in seconds);
   *   random()         a seeded uniform number in [0, 1), so that a run can be repeated;
   *   start            the answer to start from (CodeRequest.start), or null (None in Python).
   */
  source: string;
  problem: Problem;
  /** Wall-clock budget of `solve`, in milliseconds. Loading the language is not counted. */
  timeLimitMs: number;
  /** Seed of lab.random() (default 0). */
  seed?: number;
  /**
   * An answer the program may improve instead of starting from nothing: another run's, or a solution file the
   * visitor dropped (a published best-known one, say). Routes as in `solve`'s return value.
   */
  start?: readonly (readonly number[])[];
}

export type CodePhase =
  /** The language is being loaded (Python: a download of several megabytes, once). `progress` is 0..1 or null. */
  | { name: 'loading'; progress: number | null }
  /** `solve` is running. */
  | { name: 'running' };

export interface CodeReport {
  /**
   * What the program handed over, as arrays of whole numbers (anything else is refused before it gets here).
   * Nothing else is checked: the page runs the checker on it like on any other answer.
   */
  routes: number[][];
  /** Milliseconds since `solve` was called. */
  elapsedMs: number;
}

export interface CodeLogLine {
  level: 'log' | 'warn' | 'error';
  /** One call of console.log, or one printed line. It can hold line breaks. */
  text: string;
  /** Set on the last line of a log that was cut off. `text` says so in English; the page can say it its own way. */
  cut?: true;
}

export interface CodeEvents {
  onPhase?(phase: CodePhase): void;
  /** Throttled by the runner when a program reports faster than a page can draw; the latest report always arrives. */
  onReport?(report: CodeReport): void;
  /** console.log and print. The runner cuts endless output off and says so in a last line. */
  onLog?(line: CodeLogLine): void;
}

export interface CodeProblemReport {
  /** The message of the error as the language states it: "TypeError: x is not a function". */
  message: string;
  /** Where in the visitor's program (1-based), when known. */
  line?: number;
  column?: number;
  /** What to do about it, in the page's languages, for the mistakes the runner recognizes. */
  hint?: Text;
}

export interface CodeOutcome {
  /**
   * 'finished': solve returned. 'time-limit': it was stopped at its limit. 'stopped': the visitor stopped it.
   * 'error': it threw, returned something that is no list of routes, or the language could not be loaded.
   */
  status: 'finished' | 'time-limit' | 'stopped' | 'error';
  /** What solve returned; for a program that was stopped or failed, its last report. Null when there is neither. */
  routes: number[][] | null;
  /** Milliseconds between the call of solve and its end. */
  elapsedMs: number;
  /** How often the program reported. */
  reports: number;
  error?: CodeProblemReport;
}

export interface CodeHandle {
  /** Resolves when the program has ended, in every case; never rejects. */
  result: Promise<CodeOutcome>;
  /** Kills the program now. Safe to call twice and after the end. */
  stop(): void;
}

export interface CodeRunner {
  /**
   * Loads a language ahead of a run (a hover over the Run button, the choice of the Python tab). Resolves when it
   * is ready, and also when it could not be loaded: the run that needs it tries again and says what is wrong.
   */
  preload(language: CodeLanguage, onProgress?: (progress: number | null) => void): Promise<void>;
  /** Starts a program. One runs at a time: starting another stops the one before. */
  run(request: CodeRequest, events?: CodeEvents): CodeHandle;
  /** Removes the frame. */
  dispose(): void;
}
