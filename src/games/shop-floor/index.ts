// Shop Floor as the shell mounts it. src/games/registry.ts imports this file.
import type { Game } from '@/ui/game';
import Board from './Board';
import type { ShopFloorLevel } from './model';
import { model } from './model';
import { paintBoard } from './paint';
import type { ShopFloorAnswer, ShopFloorInstance } from './plan';

const game: Game<ShopFloorInstance, ShopFloorAnswer, 'jobshop', ShopFloorLevel> = {
  model,
  Board,
  aspect: 0.9,
  wideAspect: 1.36,
  paint: paintBoard,
};

export default game;
