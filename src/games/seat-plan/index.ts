// Seat Plan as the shell mounts it. src/games/registry.ts imports this file.
import type { Game } from '@/ui/game';
import Board from './Board';
import type { SeatPlanLevel } from './model';
import { model } from './model';
import { paintBoard } from './paint';
import type { SeatPlanAnswer, SeatPlanInstance } from './plan';

const game: Game<SeatPlanInstance, SeatPlanAnswer, 'qap', SeatPlanLevel> = {
  model,
  Board,
  paint: paintBoard,
};

export default game;
