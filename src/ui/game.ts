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
   * A short line for the hint under the board, also read out by a screen reader: what just happened, or
   * what the next tap will do. Null puts the standing hint back.
   */
  say(message: string | null): void;
}

/** What `paint` gets to draw a board into a picture (the share card). */
export interface BoardPicture<Instance, Answer> {
  instance: Instance;
  answer: Answer;
  rival: Answer | null;
  /** The design tokens of the page's theme. */
  palette: MapPalette;
}

export interface Game<Instance, Answer, M extends EngineModuleId = EngineModuleId, L extends Level = Level> {
  model: GameModel<Instance, Answer, M, L>;
  Board: ComponentType<BoardProps<Instance, Answer>>;
  /** Width / height of the box the board is given. Default 1: a square. */
  aspect?: number;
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
