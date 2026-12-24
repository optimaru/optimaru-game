// Whole Works as the shell mounts it. src/games/registry.ts imports this file.
import type { Game } from '@/ui/game';
import Board from './Board';
import type { WholeWorksLevel } from './model';
import { model } from './model';
import { paintBoard } from './paint';
import type { WholeWorksAnswer, WholeWorksInstance } from './week';

const game: Game<WholeWorksInstance, WholeWorksAnswer, 'works', WholeWorksLevel> = {
  model,
  Board,
  // Up to ten rows of a finger's height on a phone, with the store between them and the books below.
  aspect: 0.53,
  wideAspect: 0.98,
  paint: paintBoard,
};

export default game;
