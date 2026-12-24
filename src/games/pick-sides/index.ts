// Pick Sides as the shell mounts it. src/games/registry.ts imports this file.
import type { Game } from '@/ui/game';
import Board from './Board';
import type { PickSidesAnswer, PickSidesInstance, PickSidesLevel } from './model';
import { model } from './model';
import { paintBoard } from './paint';

const game: Game<PickSidesInstance, PickSidesAnswer, 'maxcut', PickSidesLevel> = {
  model,
  Board,
  // A phone's screen has the height, and every person needs a row a finger can hit; a wide one has the width.
  aspect: 0.86,
  wideAspect: 1,
  paint: paintBoard,
};

export default game;
