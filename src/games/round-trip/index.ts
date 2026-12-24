// Round Trip as the shell mounts it. src/games/registry.ts imports this file.
import type { Game } from '@/ui/game';
import Board, { paintBoard } from './Board';
import type { RoundTripAnswer, RoundTripInstance, RoundTripLevel } from './model';
import { model } from './model';

const game: Game<RoundTripInstance, RoundTripAnswer, 'routing', RoundTripLevel> = {
  model,
  Board,
  aspect: 1,
  paint: paintBoard,
};

export default game;
