// The contract of a game's model: everything about a game that is not drawing. Plain TypeScript, so the same
// code runs in the page, in the unit tests and in the engine parity test under Node.
//
// A game is a puzzle made from a seed, an answer the player builds, and one scorer (`evaluate`) that scores
// the player's answer and the engine's answer alike. The shell (src/lib/session.ts, src/lib/play.ts,
// src/ui/GameShell.tsx) owns everything else: the phases, undo, par, the gap, results, sharing.
// docs/adding-a-game.md walks through a complete example.
import type { GameId } from '@/games/catalog';
import type { Lang, Text } from '@/i18n';
import type { EngineModuleId, EngineScore, ProblemOf, SolutionOf } from '@/lib/engine/types';

export interface Level {
  /** In the URL (?level=), in storage keys and in seeds' company: never change the id of a level that shipped. */
  id: string;
  /** How the level is named in the level menu and in the share text: "18 stops". */
  label: Text;
  /**
   * Step limit of the par solve. Par is the engine's answer after exactly this many steps from seed 0, which
   * is the same answer in every browser. docs/adding-a-game.md says how the number is chosen.
   */
  parSteps: number;
  /** False keeps the level out of the free-play menu (a daily-only size). Default true. */
  free?: boolean;
}

export interface BrokenRule {
  /** A stable name of the rule, for tests: 'overweight', 'late'. */
  rule: string;
  /** What is wrong, as the status line says it: "3 kg over the limit". */
  text: Text;
}

/** What `evaluate` says about an answer, finished or not. */
export interface Evaluation {
  /** Every decision is made: nothing is left to place, visit or assign. */
  complete: boolean;
  /** No rule is broken. A partial answer is valid when what is there so far breaks nothing. */
  valid: boolean;
  /**
   * The number the game is about, an exact integer in the game's own unit (tenths of a kilometre, grams).
   * For a partial answer it is the running total the board shows while the player builds, or null when the
   * game has none. Only the value of a complete and valid answer is ever compared with par.
   */
  value: number | null;
  /** The broken rules; empty exactly when `valid`. */
  broken: readonly BrokenRule[];
  /** How far a partial answer is: 7 of 18 stops. Optional; shown next to the running total. */
  progress?: { done: number; total: number };
}

/** The texts a game brings. Its title, pitch and textbook name are in the catalog. */
export interface GameText {
  /** One line under the board while the answer is incomplete: what to do. */
  build: Text;
  /** One line once the answer is complete: how to improve it. */
  polish: Text;
  /** What the number is, as a caption beside it: "Loop length". */
  measure: Text;
  /**
   * "About this problem": paragraphs of plain text, rendered by the game's page below the board. The first
   * paragraph says what the puzzle is in the real world. The page adds the links to the optimaru use case
   * the game stands on (from the catalog's engine module).
   */
  about: Record<Lang, readonly string[]>;
}

/**
 * A game's model.
 *
 * Instance is the puzzle (immutable, made by `generate`), Answer the player's decisions (immutable too: every
 * edit makes a new one, which is what undo keeps). Both must survive JSON: plain objects, arrays, numbers,
 * strings and booleans only, because answers are stored for "refresh restores the board".
 */
export interface GameModel<Instance, Answer, M extends EngineModuleId = EngineModuleId, L extends Level = Level> {
  /** The catalog entry this model belongs to. */
  id: GameId;
  /** The engine module that plays the same board. */
  module: M;

  /** Every size the game has, smallest first. */
  levels: readonly L[];
  /** The id of the level of the daily board. */
  dailyLevel: string;

  /**
   * The puzzle of a seed. Every random draw comes from createRng(seed) of src/lib/rng.ts, and all arithmetic
   * that decides the puzzle is integer arithmetic (or Math.sqrt, which is exact everywhere), so one seed is
   * one puzzle in every browser. Pinned by a test: seed in, exact instance out.
   */
  generate(seed: string, level: L): Instance;

  /** The answer before the first move. */
  emptyAnswer(instance: Instance): Answer;

  /**
   * Reads an answer that was stored or sent in a link: returns it when `raw` is an answer of this instance
   * that the board could have produced (partial answers included), null otherwise. Never throws.
   */
  readAnswer(instance: Instance, raw: unknown): Answer | null;

  /**
   * The only scorer, for the player and for the engine. Exact integer arithmetic; never throws on an answer
   * `readAnswer` accepts. A test checks that it agrees with the engine's own score (see `valueOf`).
   */
  evaluate(instance: Instance, answer: Answer): Evaluation;

  /** Which way is better. */
  better: 'lower' | 'higher';

  /** The number as the site shows it: format(4127, 'en') is "412.7 km". */
  format(value: number, lang: Lang): string;

  /** The same board as the engine reads it. Cost data are the integers `evaluate` adds up. */
  toProblem(instance: Instance): ProblemOf<M>;
  /** A complete answer as an engine solution (for the parity test and for starting a search from it). */
  toSolution(instance: Instance, answer: Answer): SolutionOf<M>;
  /** An engine solution as an answer of the game. */
  fromSolution(instance: Instance, solution: SolutionOf<M>): Answer;
  /**
   * The game's number as the engine's score states it, or null when the score says the answer is not
   * complete and valid. For every complete valid answer a,
   * valueOf(engine score of toSolution(a)) === evaluate(a).value: the parity test checks it, and the shell
   * checks it again on every par and refuses a par that disagrees.
   */
  valueOf(score: EngineScore): number | null;

  text: GameText;
}

// A model whose puzzle and answer types are not known here (the registry, the shell's plumbing).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGameModel = GameModel<any, any, any, any>;

/** The level of an id; the daily level when the id is unknown (a mistyped link still opens a board). */
export function levelOf<L extends Level>(model: { levels: readonly L[]; dailyLevel: string }, id: string | null): L {
  const found = model.levels.find((level) => level.id === id) ?? model.levels.find((l) => l.id === model.dailyLevel);
  if (!found) throw new Error(`The game has no level "${model.dailyLevel}".`);
  return found;
}

/** The levels offered in free play. */
export function freeLevels<L extends Level>(model: { levels: readonly L[] }): L[] {
  return model.levels.filter((level) => level.free !== false);
}
