// Dispatch as the shell mounts it. src/games/registry.ts imports this file.
import type { Game } from '@/ui/game';
import Board from './Board';
import type { DispatchLevel } from './model';
import { model } from './model';
import { paintBoard } from './picture';
import type { DispatchAnswer, DispatchInstance } from './plan';

const game: Game<DispatchInstance, DispatchAnswer, 'routing', DispatchLevel> = {
  model,
  Board,
  // A map of 5 : 4 and under it a row of a finger's height per courier.
  aspect: 0.82,
  wideAspect: 0.94,
  paint: paintBoard,
};

export default game;
