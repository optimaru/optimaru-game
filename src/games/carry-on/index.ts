// Carry-On as the shell mounts it. src/games/registry.ts imports this file.
import type { Game } from '@/ui/game';
import Board from './Board';
import type { CarryOnAnswer, CarryOnInstance, CarryOnLevel } from './model';
import { model } from './model';
import { paintBoard } from './paint';

const game: Game<CarryOnInstance, CarryOnAnswer, 'knapsack', CarryOnLevel> = {
  model,
  Board,
  aspect: 0.88,
  wideAspect: 1.12,
  paint: paintBoard,
};

export default game;
