// A game's page: loads the game, reads from the address which board to open, and puts the board menu around
// the shell: today's puzzle, the days before it, and free play at every level. The address always names the
// board (src/lib/board.ts), so "back" goes to the board before and any address can be sent to a friend.
// Mounted by src/pages/[lang]/[game].astro.
import { useEffect, useState } from 'react';
import type { GameId } from '@/games/catalog';
import { openGame } from '@/games/registry';
import type { Lang } from '@/i18n';
import type { BoardLink, BoardRef } from '@/lib/board';
import { boardQuery, dailyBoard, freeBoard, randomSeed, readBoard } from '@/lib/board';
import { DAILY_EPOCH, addDays, formatDay } from '@/lib/daily';
import type { Level } from '@/lib/game';
import { freeLevels } from '@/lib/game';
import type { AnyGame } from './game';
import GameShell, { ShellSkeleton } from './GameShell';
import { today, useToday } from './hooks';
import Icon from './Icon';
import './game-page.css';

const t = {
  en: {
    menu: 'Which board to play',
    daily: "Today's puzzle",
    free: 'Free play',
    levels: 'Size',
    fresh: 'New board',
    puzzleOf: (day: string) => `The puzzle of ${day}`,
    newDay: 'a new puzzle is out',
    playFree: (level: string) => `Free play: ${level}`,
    playNext: 'Another board',
  },
  ko: {
    menu: '플레이할 문제',
    daily: '오늘의 퍼즐',
    free: '자유 플레이',
    levels: '크기',
    fresh: '새 문제',
    puzzleOf: (day: string) => `${day} 퍼즐`,
    newDay: '새 퍼즐이 나왔습니다',
    playFree: (level: string) => `자유 플레이: ${level}`,
    playNext: '다른 문제 풀기',
  },
};

export interface GamePageProps {
  lang: Lang;
  id: GameId;
  /** The board's width / height (Game.aspect, Game.wideAspect), for the box shown until the game's code is there. */
  aspect?: number;
  wideAspect?: number;
  /** Whether the site has the page the game leads to (GameText.next); only the server can tell. */
  nextIsOpen?: boolean;
}

export default function GamePage({ lang, id, aspect, wideAspect, nextIsOpen = false }: GamePageProps) {
  const [game, setGame] = useState<AnyGame | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    openGame(id).then(
      (loaded) => {
        if (!gone) setGame(loaded);
      },
      (problem: unknown) => {
        console.error(problem);
        if (!gone) setFailed(true);
      }
    );
    return () => {
      gone = true;
    };
  }, [id]);
  if (!game) return <ShellSkeleton lang={lang} id={id} aspect={aspect} wideAspect={wideAspect} failed={failed} />;
  return <Boards game={game} lang={lang} nextIsOpen={nextIsOpen} />;
}

function Boards({ game, lang, nextIsOpen }: { game: AnyGame; lang: Lang; nextIsOpen: boolean }) {
  const words = t[lang];
  const { model } = game;
  const [link, setLink] = useState<BoardLink>(() => readBoard(model, window.location.search, today()));
  const date = useToday();
  const [arrived] = useState(date);
  const { board } = link;

  useEffect(() => {
    const read = (): void => setLink(readBoard(model, window.location.search, today()));
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, [model]);

  const open = (next: BoardRef): void => {
    window.history.pushState(null, '', window.location.pathname + boardQuery(next, { today: today() }));
    setLink({ board: next, vs: null });
  };
  const openDaily = (day: string): void => open(dailyBoard(model, day));
  const openFree = (level: string): void => open(freeBoard(model, level, randomSeed()));

  const levels: Level[] = freeLevels(model);
  const day = board.daily?.date ?? null;
  const isToday = day === date;

  const dayButton = (to: string, icon: 'back' | 'forward', off: boolean) => (
    <button
      type="button"
      disabled={off}
      onClick={() => openDaily(to)}
      aria-label={words.puzzleOf(formatDay(to, lang))}
      title={words.puzzleOf(formatDay(to, lang))}
    >
      <Icon name={icon} />
    </button>
  );

  const menu = (
    <div className="gp-menu">
      {day === null && (
        <div className="gp-levels" role="group" aria-label={words.levels}>
          {levels.map((level) => (
            <button
              key={level.id}
              type="button"
              aria-pressed={level.id === board.level}
              onClick={() => level.id !== board.level && openFree(level.id)}
            >
              {level.label[lang]}
            </button>
          ))}
        </div>
      )}
      {day === null && (
        <button type="button" className="btn btn--ghost gp-new" onClick={() => openFree(board.level)}>
          {words.fresh}
        </button>
      )}
      {day !== null && (day > DAILY_EPOCH || day < date) && (
        <div className="gp-group">
          {dayButton(addDays(day, -1), 'back', day <= DAILY_EPOCH)}
          {dayButton(addDays(day, 1), 'forward', day >= date)}
        </div>
      )}
      <div className="gp-group gp-modes" role="group" aria-label={words.menu}>
        <button type="button" aria-pressed={isToday} onClick={() => !isToday && openDaily(date)} data-testid="daily">
          {date !== arrived && !isToday && <span className="lamp" aria-hidden="true" />}
          {words.daily}
          {date !== arrived && !isToday && <span className="visually-hidden">: {words.newDay}</span>}
        </button>
        <button
          type="button"
          aria-pressed={day === null}
          onClick={() => day !== null && levels[0] && openFree(levels[0].id)}
          data-testid="free"
        >
          {words.free}
        </button>
      </div>
    </div>
  );

  // The way on from a result: today's puzzle after an older one, another board after a free one, and once
  // today's puzzle is done free play at the next size up from it, or at the largest there is.
  const sizeOf = (id: string): number => model.levels.findIndex((level) => level.id === id);
  const next = levels.find((level) => sizeOf(level.id) > sizeOf(model.dailyLevel)) ?? levels.at(-1);
  const onward =
    day === null
      ? { words: words.playNext, go: () => openFree(board.level) }
      : !isToday
        ? { words: words.daily, go: () => openDaily(date) }
        : next && { words: words.playFree(next.label[lang]), go: () => openFree(next.id) };
  const after = onward && (
    <button type="button" className="btn btn--ghost" onClick={onward.go} data-testid="onward">
      {onward.words}
    </button>
  );

  return (
    <GameShell
      game={game}
      lang={lang}
      board={board}
      vs={link.vs}
      menu={menu}
      after={after}
      next={nextIsOpen ? model.text.next : undefined}
    />
  );
}
