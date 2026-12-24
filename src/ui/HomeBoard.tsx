// The home page's playable board: today's puzzle of one live game, ready before any click. The game changes
// with the day (featuredGame), so everyone sees the same one, and the board is the same as on the game's own
// page: what is begun here goes on there.
// Mounted by src/pages/[lang]/index.astro with client:only="react". The props are a contract with that page,
// and so is the box: this component is null until a board is ready (the page shows a still drawing until
// then), and from then on it fills the box the page keeps for it, at every height.
import { useEffect, useState } from 'react';
import type { GameId } from '@/games/catalog';
import { catalog } from '@/games/catalog';
import { games, openGame } from '@/games/registry';
import type { Lang } from '@/i18n';
import { dailyBoard } from '@/lib/board';
import { featuredGame } from '@/lib/daily';
import type { AnyGame } from './game';
import GameShell from './GameShell';
import { today } from './hooks';

export interface HomeBoardProps {
  lang: Lang;
}

/** The games that take turns here: the live ones, without those that have to download more than their code. */
const live: GameId[] = catalog
  .filter((game) => game.status === 'live' && games[game.id] && !game.download)
  .map((game) => game.id);

export default function HomeBoard({ lang }: HomeBoardProps) {
  // The day the page was opened: a board does not change under the visitor's hands at midnight.
  const [date] = useState(today);
  const [game, setGame] = useState<AnyGame | null>(null);
  const id = featuredGame(date, live);

  useEffect(() => {
    if (id === null) return;
    let gone = false;
    openGame(id).then(
      (loaded) => {
        if (!gone) setGame(loaded);
      },
      // The still drawing stays, and the games are one click away below it.
      (problem: unknown) => console.error(problem)
    );
    return () => {
      gone = true;
    };
  }, [id]);

  if (!game) return null;
  return <GameShell variant="home" game={game} lang={lang} board={dailyBoard(game.model, date)} />;
}
