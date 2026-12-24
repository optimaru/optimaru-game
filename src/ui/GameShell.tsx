// The game shell: everything around a game's board. It starts the board in play (src/lib/play.ts), shows the
// player's live number and, after the first try, the gap to optimaru's answer; it owns undo, redo and start
// over, the reveal, the result card and sharing. A game only brings its model and its board component
// (src/ui/game.ts).
//
// The board is playable from the first render: nothing here waits for the engine.
//
// It comes in two sizes. 'page' is a game's own page (GamePage.tsx), result card and all. 'home' fills the
// box the home page keeps for it (HomeBoard.tsx), at whatever height that box has: the same play and the same
// reveal, and a way to the full result instead of the card.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { SITE_NAME } from '@/components/site';
import { catalogEntry } from '@/games/catalog';
import type { GameId } from '@/games/catalog';
import type { Lang } from '@/i18n';
import type { BoardRef } from '@/lib/board';
import { boardKey, boardQuery } from '@/lib/board';
import { formatDay } from '@/lib/daily';
import { getEngine } from '@/lib/engine';
import { page } from '@/lib/paths';
import type { Play } from '@/lib/play';
import { startPlay } from '@/lib/play';
import { formatPercent, gapTo } from '@/lib/scoring';
import type { SessionState } from '@/lib/session';
import { REMATCH_FACTOR, canRedo, canReveal, canUndo, currentAnswer } from '@/lib/session';
import { shareText } from '@/lib/share';
import { currentStreak, dayRecord, finished } from '@/lib/storage';
import type { AnyGame } from './game';
import { pageStore, prefersCalm, today, useStoreData } from './hooks';
import Icon from './Icon';
import type { IconName } from './Icon';
import ResultCard, { headline, sentText } from './ResultCard';
import { makeSharePicture } from './sharePicture';
import { shellText } from './shellText';
import Status from './Status';
import { useReveal } from './useReveal';
import { useShare } from './useShare';
import './game-shell.css';

export interface GameShellProps {
  game: AnyGame;
  lang: Lang;
  board: BoardRef;
  /** The friend's final number, when the link carried one. */
  vs?: number | null;
  variant?: 'page' | 'home';
  /** The board menu of a game's page: beside the title on a wide screen, under everything on a phone. */
  menu?: ReactNode;
  /** One more way on in the result card: a new board. */
  after?: ReactNode;
}

type View = 'both' | 'mine' | 'rival';

function frameStyle(id: GameId, aspect: number): CSSProperties {
  // The player's side is in the game's own colour, optimaru's in green.
  return { '--gs-aspect': String(aspect), '--gs-mine': `var(--series-${catalogEntry(id).series})` } as CSSProperties;
}

function boardName(board: BoardRef, levelLabel: string, lang: Lang): string {
  return board.daily ? `#${board.daily.number} \u00b7 ${formatDay(board.daily.date, lang)}` : levelLabel;
}

function Tool({ icon, label, act, off }: { icon: IconName; label: string; act: () => void; off: boolean }) {
  return (
    <button
      type="button"
      className="btn btn--ghost gs-tool"
      onClick={act}
      disabled={off}
      aria-label={label}
      title={label}
    >
      <Icon name={icon} />
      <span className="gs-tool-text" aria-hidden="true">
        {label}
      </span>
    </button>
  );
}

function Shell({
  play,
  game,
  lang,
  board,
  vs = null,
  variant = 'page',
  menu,
  after,
}: GameShellProps & { play: Play<unknown, unknown> }) {
  const t = shellText[lang];
  const { model, Board } = game;
  const entry = catalogEntry(model.id);
  const home = variant === 'home';
  const state: SessionState<unknown> = useSyncExternalStore(play.subscribe, play.getState);
  const data = useStoreData();
  const root = useRef<HTMLElement>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [view, setView] = useState<View>('both');
  const [armed, setArmed] = useState(false);
  const format = useCallback((value: number) => model.format(value, lang), [model, lang]);

  const { evaluation, result, practice } = state;
  const done = state.phase === 'done';
  const early = state.first === null;
  const untouched = state.answers.length === 1;
  const par = state.par.status === 'ready' ? state.par.par : null;
  const rematch = state.rematch.status === 'ready' ? state.rematch.par : null;
  const answer = currentAnswer(state);
  const reveal = useReveal(result, done && par && !rematch ? par.frames : null);
  const { stage, frame } = reveal;

  useEffect(() => {
    if (!done) setView('both');
  }, [done]);

  // On a phone the numbers and the board move to the top of the window for the reveal, so both are in view. A
  // board that starts while the page is scrolled down (another try, a new board from the card) comes back into it.
  useEffect(() => {
    const shell = root.current;
    if (!shell || stage === 'settled') return;
    const top = shell.getBoundingClientRect().top;
    if (stage === 'play' ? top >= 0 : window.matchMedia('(min-width: 900px)').matches) return;
    const target = home ? shell : shell.querySelector('.status');
    target?.scrollIntoView({ block: home ? 'nearest' : 'start', behavior: prefersCalm() ? 'auto' : 'smooth' });
  }, [stage, home]);

  // ---- "give up" asks twice ----
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);

  /** An action of the player: whatever the hint said or the button asked is over. */
  const act = useCallback((action: () => void) => {
    setSaid(null);
    setArmed(false);
    action();
  }, []);
  const commit = useCallback((next: unknown) => act(() => play.edit(next)), [act, play]);
  const showAnswer = (): void => {
    if (par && early && !armed) setArmed(true);
    else act(play.reveal);
  };

  // Ctrl+Z (Cmd+Z) and its opposites, as everywhere else.
  useEffect(() => {
    if (done) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]'))
        return;
      const key = event.key.toLowerCase();
      const redo = (key === 'z' && event.shiftKey) || key === 'y';
      if (!redo && key !== 'z') return;
      event.preventDefault();
      act(redo ? play.redo : play.undo);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [done, act, play]);

  // ---- the lines around the board ----
  const levelLabel = play.level.label[lang];
  const name = boardName(board, levelLabel, lang);
  const offDay = board.daily !== null && board.daily.date !== state.startedOn ? board.daily.date : null;
  const recorded = board.daily ? dayRecord(data, model.id, board.daily.date) : null;
  // A streak is told with the result that keeps it going, not with one that was only looked at.
  const streak = recorded?.counted && finished(recorded.result) && !practice ? currentStreak(data, today()) : 0;

  let friend: string | null = null;
  if (vs !== null && !done) {
    if (!par) friend = t.friendSealed;
    else {
      const theirs = gapTo(vs, par.value, model.better);
      friend =
        theirs.outcome === 'beat'
          ? t.friendBeat
          : theirs.outcome === 'tie'
            ? t.friendTie
            : t.friendGap(formatPercent(theirs.behind, lang));
      if (!early) friend += ` ${t.friendValue(format(vs))}`;
    }
  }

  let hint = '';
  if (stage === 'play') {
    hint = said ?? (evaluation.complete ? model.text.polish[lang] : model.text.build[lang]);
  } else if (stage === 'opening') {
    hint = result?.outcome === 'tie' ? t.openingNote : result?.outcome === 'beat' ? t.beatOpeningNote : t.replayNote;
  } else if (result) {
    hint = headline(lang, result);
  }

  // ---- sharing ----
  const words = useMemo(() => {
    if (!result) return '';
    return shareText({
      lang,
      title: entry.title[lang],
      board,
      levelLabel,
      result,
      practice,
      valueText: result.value === null ? null : format(result.value),
      pageUrl: new URL(page(lang, model.id), window.location.href).href,
    });
  }, [result, practice, lang, entry, board, levelLabel, format, model]);
  const sharing = useShare(words);
  const makePicture = useCallback((): Promise<File> => {
    if (!result || !root.current) return Promise.reject(new Error('There is no result to draw.'));
    return makeSharePicture({
      lang,
      element: root.current,
      site: SITE_NAME,
      address: new URL(page(lang, model.id), window.location.href),
      title: entry.title[lang],
      name: practice ? `${name} \u00b7 ${t.practice}` : name,
      result,
      format,
      aspect: game.aspect ?? 1,
      paint: game.paint && {
        draw: game.paint,
        instance: play.instance,
        answer,
        rival: par ? par.answer : null,
      },
    });
  }, [lang, model, entry, name, practice, t, result, format, game, play, answer, par]);

  // ---- what stands where the tools are ----
  let tools: ReactNode;
  if (stage === 'play') {
    tools = (
      <>
        <Tool icon="undo" label={t.undo} act={() => act(play.undo)} off={!canUndo(state)} />
        <Tool icon="redo" label={t.redo} act={() => act(play.redo)} off={!canRedo(state)} />
        <Tool icon="reset" label={t.reset} act={() => act(play.reset)} off={!canUndo(state)} />
        {untouched ? (
          // Nobody gives up before the first move: its place is kept, and nothing is offered in it.
          <span className="gs-main" />
        ) : (
          <button
            type="button"
            className={early || state.par.status === 'pending' ? 'btn btn--ghost gs-main' : 'btn btn--go gs-main'}
            onClick={showAnswer}
            disabled={!canReveal(state)}
            data-testid="reveal"
          >
            {state.par.status === 'failed'
              ? t.finish
              : early
                ? armed
                  ? t.revealSure
                  : t.revealEarly
                : state.par.status === 'pending'
                  ? t.revealWaiting
                  : t.reveal}
          </button>
        )}
      </>
    );
  } else if (stage === 'opening') {
    tools = (
      <button type="button" className="btn btn--ghost gs-main" onClick={reveal.skip} data-testid="skip">
        <Icon name="skip" />
        {t.skip}
      </button>
    );
  } else if (home) {
    tools = (
      <>
        <button
          type="button"
          className="btn btn--ghost"
          onClick={sharing.canShare ? sharing.share : sharing.copy}
          data-testid="copy"
        >
          {sharing.canShare ? t.share : t.copy}
        </button>
        <a className="btn btn--go gs-main" href={page(lang, model.id) + boardQuery(board, { today: today() })}>
          {t.fullResult}
        </a>
      </>
    );
  } else if (par) {
    tools = (
      <>
        <div className="gs-view" role="group" aria-label={t.viewLabel}>
          {(['both', 'mine', 'rival'] as const).map((option) => (
            <button key={option} type="button" aria-pressed={view === option} onClick={() => setView(option)}>
              {option === 'both' ? t.viewBoth : option === 'mine' ? t.viewMine : t.viewRival}
            </button>
          ))}
        </div>
        {reveal.canReplay && (
          <button
            type="button"
            className="btn btn--ghost gs-replay"
            onClick={() => {
              if (frame) return reveal.skip();
              if (view === 'mine') setView('both');
              reveal.replay();
            }}
            aria-label={frame ? t.skip : t.replayLabel}
            data-testid="replay"
          >
            <Icon name={frame ? 'skip' : 'play'} />
            {frame ? t.skip : t.replay}
          </button>
        )}
      </>
    );
  }

  const title = (
    <header className="gs-head">
      {home ? <h2 className="gs-title">{entry.title[lang]}</h2> : <h1 className="gs-title">{entry.title[lang]}</h1>}
      <span className="tag num" data-testid="board-name">
        {name}
      </span>
      {practice && <span className="tag">{t.practice}</span>}
      {home ? (
        <a className="link gs-open" href={page(lang, model.id)}>
          {t.open}
          <span className="arrow" aria-hidden="true">
            {'\u2192'}
          </span>
        </a>
      ) : (
        <p className="gs-pitch">{entry.pitch[lang]}</p>
      )}
    </header>
  );

  return (
    <section
      className="gs"
      ref={root}
      data-variant={variant}
      data-phase={state.phase}
      data-stage={stage}
      data-game={model.id}
      style={frameStyle(model.id, game.aspect ?? 1)}
    >
      <div className="gs-top">
        {title}
        {menu && <div className="gs-menu">{menu}</div>}
      </div>

      <div className="gs-board" data-testid="board">
        <Board
          lang={lang}
          instance={play.instance}
          answer={answer}
          evaluation={evaluation}
          commit={commit}
          locked={done}
          rival={!done ? null : frame ? frame.answer : ((rematch ?? par)?.answer ?? null)}
          show={view}
          say={setSaid}
        />
      </div>

      <div className="gs-side">
        {friend && <p className="gs-friend">{friend}</p>}
        <Status lang={lang} state={state} better={model.better} format={format} frame={frame} />
        <p
          className={stage === 'settled' && !home ? 'visually-hidden' : 'gs-hint'}
          role="status"
          data-testid="hint"
          data-headline={stage === 'settled' || undefined}
        >
          {hint}
          {home && sharing.sent && ` ${sentText(lang, sharing.sent)}`}
        </p>
        {tools && <div className="gs-tools">{tools}</div>}
        {state.par.status === 'failed' && !done && (
          <p className="gs-notice" data-testid="engine-off">
            <span className="lamp lamp--off" aria-hidden="true" />
            <span>{state.par.reason === 'mismatch' ? t.mismatch : t.unavailable}</span>
          </p>
        )}
        {stage === 'settled' && !home && result && (
          <ResultCard
            lang={lang}
            result={result}
            format={format}
            better={model.better}
            measure={model.text.measure[lang]}
            shareText={words}
            makePicture={makePicture}
            practice={practice}
            note={offDay ? t.notCounted(formatDay(offDay, lang)) : null}
            streak={streak}
            vs={vs}
            found={par?.frames.at(-1) ?? null}
            rematch={state.rematch}
            rematchSteps={play.level.parSteps * REMATCH_FACTOR}
            onRematch={play.rematch}
            onAgain={() => act(play.again)}
          >
            {after}
          </ResultCard>
        )}
      </div>
    </section>
  );
}

/**
 * A game's page before its board is there: the title and the pitch, readable without a script, and boxes of
 * the sizes the board, the numbers and the tools will have.
 */
export function ShellSkeleton({
  lang,
  id,
  aspect = 1,
  failed = false,
}: {
  lang: Lang;
  id: GameId;
  aspect?: number;
  failed?: boolean;
}) {
  const t = shellText[lang];
  const entry = catalogEntry(id);
  return (
    <section className="gs gs--waiting" data-variant="page" style={frameStyle(id, aspect)}>
      <div className="gs-top">
        <header className="gs-head">
          <h1 className="gs-title">{entry.title[lang]}</h1>
          <span className="tag">{failed ? t.failed : t.loading}</span>
          <p className="gs-pitch">{entry.pitch[lang]}</p>
        </header>
      </div>
      <div className="gs-board" />
      <div className="gs-side" aria-hidden="true">
        <div className="status">
          {[t.you, t.engine].map((who, side) => (
            <div key={who} className={side === 0 ? 'status-cell status-cell--mine' : 'status-cell status-cell--engine'}>
              <span className="status-who">{who}</span>
              <span className="status-number">{'\u2013'}</span>
            </div>
          ))}
        </div>
        <p className="gs-hint" />
        <div className="gs-tools" />
      </div>
    </section>
  );
}

/** The board in play for `board`: started when the board changes, stored and stopped when it leaves the page. */
function usePlay(
  game: AnyGame,
  board: BoardRef
): { play: Play<unknown, unknown> | null; failed: boolean; key: string } {
  const [play, setPlay] = useState<Play<unknown, unknown> | null>(null);
  const [failed, setFailed] = useState(false);
  const key = `${game.model.id}|${boardKey(board)}`;

  useEffect(() => {
    let made: Play<unknown, unknown>;
    try {
      made = startPlay(game.model, board, {
        engine: getEngine,
        store: pageStore(),
        now: Date.now,
        today,
        report: (problem) => console.warn('optimaru play: the engine did not answer.', problem),
      });
    } catch (problem) {
      console.error(problem);
      setFailed(true);
      return;
    }
    setFailed(false);
    setPlay(made);
    const follow = (): void => {
      if (document.visibilityState === 'visible') made.resume();
      else made.pause();
    };
    follow();
    document.addEventListener('visibilitychange', follow);
    window.addEventListener('pagehide', made.pause);
    return () => {
      document.removeEventListener('visibilitychange', follow);
      window.removeEventListener('pagehide', made.pause);
      made.dispose();
    };
    // The key says which board it is: a new object for the same board must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // A board of another key is another board: never show the old play under the new name.
  const current = play && `${play.board.game}|${boardKey(play.board)}` === key ? play : null;
  return { play: failed ? null : current, failed, key };
}

export default function GameShell(props: GameShellProps) {
  const { game, board, lang, variant = 'page' } = props;
  const { play, failed, key } = usePlay(game, board);
  if (!play) {
    // The home page has a still drawing in the box until a board stands there.
    if (variant === 'home') return null;
    return <ShellSkeleton lang={lang} id={game.model.id} aspect={game.aspect} failed={failed} />;
  }
  return <Shell key={key} {...props} play={play} />;
}
