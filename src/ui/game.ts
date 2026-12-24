// A game as the shell mounts it: its model (src/lib/game.ts) plus the component that draws its board.
// A game's folder exports one of these by default, and src/games/registry.ts names it.
import type { ComponentType } from 'react';
import type { Lang } from '@/i18n';
import type { EngineModuleId } from '@/lib/engine/types';
import type { Evaluation, GameModel, Level } from '@/lib/game';
import type { MapPalette } from './routeMapPaint';

/**
 * What a board component gets. The board draws the answer and turns taps, drags and keys into new answers;
 * it keeps no history and knows no phases. Whatever it shows of its own (a stop picked up, a drag in
 * progress) is its own state.
 */
export interface BoardProps<Instance, Answer> {
  lang: Lang;
  instance: Instance;
  /** The player's answer, as it stands. */
  answer: Answer;
  /** evaluate(instance, answer): computed once by the shell, never again by the board. */
  evaluation: Evaluation;
  /**
   * Puts a new answer on the board: one undo step. Call it once per finished gesture (a tap, a drop), not
   * while a drag is under way. Ignored once the attempt is over.
   */
  commit(next: Answer): void;
  /** True once the attempt is over: the board shows and takes no more moves. */
  locked: boolean;
  /**
   * The engine's answer to draw, once it is revealed; null before. During the replay the shell passes the
   * engine's earlier answers here one after another, so drawing it must not assume it is the final one.
   */
  rival: Answer | null;
  /** Which answers to draw once `rival` is there. */
  show: 'both' | 'mine' | 'rival';
  /**
   * The engine's number, from the moment the page shows it beside the player's own (after the first try); null
   * before, and where there is none. For a board on which the number is a place: a finishing line in a chart.
   */
  target?: number | null;
  /**
   * "Optimize from here": the board as optimaru fills it in around decisions of the player, null while nobody asks for
   * it. `keep` holds the decisions that stay, `answer` is a whole answer that contains them (or `keep` once more, for as
   * long as the engine works on it). It is drawn in the place of the player's `answer`: what is in `keep` in the player's
   * colour, all the rest in optimaru's green. The board is `locked` and `rival` is null meanwhile. When a finished answer
   * is looked back at, `keep` runs from nothing to all of it, and the board may show `answer` faintly beside the fill.
   * Only a game whose model has `decisions` ever gets one.
   */
  fill?: { keep: Answer; answer: Answer } | null;
  /**
   * A short line for the hint under the board, also read out by a screen reader: what just happened, or
   * what the next tap will do. Null puts the standing hint back.
   */
  say(message: string | null): void;
}

/** What `paint` gets to draw a board into a picture (the share card). */
export interface BoardPicture<Instance, Answer> {
  /** The language of the page, for a board with words on it. */
  lang: Lang;
  instance: Instance;
  answer: Answer;
  rival: Answer | null;
  /**
   * The words for the player's side, for a board that names the two: "Me", or "Together" where optimaru filled in a part
   * of the answer. The shell always gives them. The other side is "optimaru".
   */
  who?: string;
  /** The design tokens of the page's theme. */
  palette: MapPalette;
}

export interface Game<Instance, Answer, M extends EngineModuleId = EngineModuleId, L extends Level = Level> {
  model: GameModel<Instance, Answer, M, L>;
  Board: ComponentType<BoardProps<Instance, Answer>>;
  /**
   * For a game whose puzzles need more than its code (a road network): loads it, and `model.generate` may be called once
   * it is there. A page calls it through `openGame`; the static pages are built without it.
   */
  prepare?(): Promise<void>;
  /** Width / height of the box the board is given. Default 1: a square. */
  aspect?: number;
  /**
   * The same where the window is wide enough (900px) for the board to stand beside its numbers, and in the picture
   * of the result. For a board with rows of a finger's height, which is taller than wide on a phone. Default: `aspect`.
   */
  wideAspect?: number;
  /**
   * Draws the board into a box of a canvas, for a picture of the result. The context is in CSS pixels and
   * the box is clear. Optional: a game without it gets a card with the numbers only.
   */
  paint?(
    context: CanvasRenderingContext2D,
    box: { x: number; y: number; width: number; height: number },
    picture: BoardPicture<Instance, Answer>
  ): void;
}

// A game whose puzzle and answer types are not known here (the registry, the pages).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGame = Game<any, any, any, any>;
