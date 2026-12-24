// From a file to something that can run: parse it, choose its rules, build the matrix, and solve it once with the
// baseline. For a thousand customers that takes longer than a frame, so above a few hundred it happens in a worker; a
// browser that will not start one gets the same answer from the page's own thread.
import { LabError, baseline, buildProblem, chooseRules, isLabError, parseInstance, rulesById } from '@/lab';
import type { Instance, LabErrorCode, LabErrorData, Problem, RulesId, RulesReason } from '@/lab';
import type { Routes } from './session';

/** What an instance is made from: a file, and the rules when the visitor chose them. */
export interface Recipe {
  text: string;
  /** Names the instance when the text does not. */
  fileName: string;
  /** Null: the ones its data ask for (chooseRules). */
  rules: RulesId | null;
}

/** An instance ready to run. Plain data: it crosses from the worker as it is. */
export interface Ready {
  instance: Instance;
  rules: RulesId;
  /** Why it has these rules; 'chosen' when the visitor said so, 'board' for one of the Dispatch game (board.ts). */
  reason: RulesReason | 'chosen' | 'board';
  /** Null when it is too large for a distance matrix: solutions can be checked, nothing can run. */
  problem: Problem | null;
  baseline: Routes | null;
}

/** Throws the parser's LabError when the text is no instance. */
export function prepareHere({ text, fileName, rules }: Recipe): Ready {
  const instance = parseInstance(text, { fileName });
  const chosen = chooseRules(instance);
  const id = rules ?? chosen.rules.id;
  const reason = rules === null ? chosen.reason : 'chosen';
  let problem: Problem;
  try {
    problem = buildProblem(instance, rulesById(id));
  } catch (error) {
    if (isLabError(error) && error.code === 'matrix-size') {
      return { instance, rules: id, reason, problem: null, baseline: null };
    }
    throw error;
  }
  return { instance, rules: id, reason, problem, baseline: baseline(problem) };
}

/** What the worker answers. An error crosses as its parts: a class does not survive the trip. */
export type Prepared =
  | { ok: true; ready: Ready }
  | { ok: false; code: LabErrorCode; message: string; data: LabErrorData; line: number | null }
  | { ok: false; code: null; message: string };

export function prepareMessage(recipe: Recipe): Prepared {
  try {
    return { ok: true, ready: prepareHere(recipe) };
  } catch (error) {
    if (isLabError(error)) {
      const { code, message, data, line } = error;
      return { ok: false, code, message, data, line };
    }
    return { ok: false, code: null, message: error instanceof Error ? error.message : String(error) };
  }
}

export function readPrepared(prepared: Prepared): Ready {
  if (prepared.ok) return prepared.ready;
  if (prepared.code === null) throw new Error(prepared.message);
  // The message has its line already.
  const error = new LabError(prepared.code, prepared.message, prepared.data);
  throw Object.assign(error, { line: prepared.line });
}

/** A file longer than this goes to the worker: about two hundred customers. */
const SMALL = 12_000;

/** Prepares an instance without holding up the page. Rejects with the parser's LabError. */
export async function prepare(recipe: Recipe): Promise<Ready> {
  if (recipe.text.length <= SMALL) return prepareHere(recipe);
  let answer: Prepared;
  try {
    answer = await inWorker(recipe);
  } catch {
    answer = prepareMessage(recipe);
  }
  return readPrepared(answer);
}

function inWorker(recipe: Recipe): Promise<Prepared> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./prepare.worker.ts', import.meta.url), {
      type: 'module',
      name: 'lab instance',
    });
    const over = (settle: () => void): void => {
      worker.terminate();
      settle();
    };
    worker.onmessage = (event: MessageEvent<Prepared>) => over(() => resolve(event.data));
    worker.onerror = (event) => {
      event.preventDefault();
      over(() => reject(new Error(event.message)));
    };
    worker.onmessageerror = () => over(() => reject(new Error('unreadable')));
    worker.postMessage(recipe);
  });
}
