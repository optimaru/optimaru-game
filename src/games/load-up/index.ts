// Load Up as the shell mounts it. src/games/registry.ts imports this file.
import type { Game } from '@/ui/game';
import Board from './Board';
import type { LoadUpAnswer, LoadUpInstance, LoadUpLevel } from './model';
import { model } from './model';
import { paintBoard } from './paint';

const game: Game<LoadUpInstance, LoadUpAnswer, 'loading', LoadUpLevel> = {
  model,
  Board,
  // The truck stands above the boxes that wait. On a phone the whole board is to be seen at once, also in a browser
  // that shows only 660 px of the page; on a desktop there is room for longer rows.
  aspect: 0.84,
  wideAspect: 1,
  paint: paintBoard,
};

export default game;
