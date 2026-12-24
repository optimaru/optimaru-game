// Gangnam Run as the shell mounts it. src/games/registry.ts imports this file.
import type { LoopAnswer } from '@/lib/loop';
import { loadRoads } from '@/lib/roads/browser';
import type { Game } from '@/ui/game';
import Board, { paintBoard } from './Board';
import { network, openCity } from './city';
import type { GangnamRunInstance, GangnamRunLevel } from './model';
import { model } from './model';

const game: Game<GangnamRunInstance, LoopAnswer, 'routing', GangnamRunLevel> = {
  model,
  Board,
  prepare: () => openCity(() => loadRoads(network.name, network.version)),
  aspect: 1,
  paint: paintBoard,
};

export default game;
