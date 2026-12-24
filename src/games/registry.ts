// The games that are built, by catalog id. Registering a game is one line here; its catalog entry turns
// 'live' in the same change. Each game is loaded on demand, so a page carries only the game it shows.
// docs/adding-a-game.md says what a game's folder must export.
import type { AnyGame } from '@/ui/game';
import type { GameId } from './catalog';

export const games: Partial<Record<GameId, () => Promise<{ default: AnyGame }>>> = {
  'round-trip': () => import('./round-trip'),
  dispatch: () => import('./dispatch'),
  'pick-sides': () => import('./pick-sides'),
  'carry-on': () => import('./carry-on'),
  'load-up': () => import('./load-up'),
  'shop-floor': () => import('./shop-floor'),
  'seat-plan': () => import('./seat-plan'),
  'whole-works': () => import('./whole-works'),
  'gangnam-run': () => import('./gangnam-run'),
};

/** Loads a game; rejects when the catalog names a game that is not registered here. */
export async function loadGame(id: GameId): Promise<AnyGame> {
  const load = games[id];
  if (!load) throw new Error(`The game "${id}" is not registered in src/games/registry.ts.`);
  return (await load()).default;
}

/** Loads a game and whatever its puzzles are made of: a board can be generated once this is there. */
export async function openGame(id: GameId): Promise<AnyGame> {
  const game = await loadGame(id);
  await game.prepare?.();
  return game;
}
