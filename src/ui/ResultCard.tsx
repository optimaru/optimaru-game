// The result card: how the attempt went, told in one look. The rank and the gap, the way from the first try to
// the final answer beside optimaru's, the two times, what the engine did, and the ways on: share, play again,
// a rematch after a win. It appears once the board has shown what happened (useReveal.ts).
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { Lang } from '@/i18n';
import { formatClock, formatCount, formatEngineTime, timeRatio } from '@/lib/format';
import type { PlayResult } from '@/lib/result';
import type { Better, Rank } from '@/lib/scoring';
import { formatGap, formatPercent, gapTo, rankName } from '@/lib/scoring';
import type { RematchState } from '@/lib/session';
import Ranks from './Ranks';
import { shellText } from './shellText';
import type { Sent } from './useShare';
import { useShare } from './useShare';
import './result-card.css';

export interface ResultCardProps {
  lang: Lang;
  result: PlayResult;
  /** The game's number as text: model.format bound to the language. */
  format: (value: number) => string;
  better: Better;
  /** What the number is: "Loop length". */
  measure: string;
  /** The text "Share" sends. */
  shareText: string;
  /** Draws the picture "Save image" sends. */
  makePicture: () => Promise<File>;
  /** True on a practice attempt, which is not recorded. */
  practice: boolean;
  /** A line about this board: "This was the puzzle of Dec 23 ...". */
  note: string | null;
  /** Days in a row, shown when this result counted; 0 hides it. */
  streak: number;
  /** The friend's number the link carried. */
  vs: number | null;
  /** Where in its solve the engine found its answer; null when that is not known (any more). */
  found: { step: number; elapsedMs: number } | null;
  rematch: RematchState<unknown>;
  /** The step limit a rematch gets, all its solves together. */
  rematchSteps: number;
  onRematch: () => void;
  onAgain: () => void;
  /**
   * Opens "Optimize from here" for a look back at where the gap opened, and closes it again; null where there is
   * nothing to look for.
   */
  onWhere: (() => void) | null;
  whereOpen: boolean;
  /** More ways on, after the buttons (a new board, a link to the game's page). */
  children?: ReactNode;
}

/** The result in one line. */
export function headline(lang: Lang, result: PlayResult): string {
  const t = shellText[lang];
  switch (result.outcome) {
    case 'tie':
      return t.headTie;
    case 'beat':
      return t.headBeat;
    case 'joint':
      return t.headJoint;
    case 'unfinished':
      return t.headUnfinished;
    case 'solo':
      return t.headSolo;
    case 'behind':
      return t.headBehind(formatPercent(result.gap ?? 0, lang));
  }
}

export function sentText(lang: Lang, sent: Sent): string {
  const t = shellText[lang];
  if (sent === 'copied') return t.copied;
  if (sent === 'shared') return t.shared;
  if (sent === 'saved') return t.saved;
  if (sent === 'failed') return t.shareFailed;
  return '';
}

interface Bar {
  key: 'first' | 'mine' | 'engine';
  label: string;
  value: number;
  text: string;
  gap?: string;
  /** Names the figures for the tests: "result-<name>". */
  name?: string;
}

/** Rows of one measure: a name, a bar from zero, the figure. The figures carry it; the bars show the sizes. */
function Bars({ title, bars }: { title: string; bars: Bar[] }) {
  const most = Math.max(...bars.map((bar) => bar.value));
  return (
    <tbody>
      <tr>
        <th colSpan={4} scope="rowgroup" className="rcard-measure">
          {title}
        </th>
      </tr>
      {bars.map((bar) => (
        <tr key={bar.key} data-side={bar.key}>
          <th scope="row">{bar.label}</th>
          <td className="rcard-bar" aria-hidden="true">
            <span style={{ width: `${most > 0 ? (100 * Math.max(0, bar.value)) / most : 0}%` }} />
          </td>
          <td className="rcard-figure" data-testid={bar.name && `result-${bar.name}`}>
            {bar.text}
          </td>
          <td className="rcard-gap" data-testid={bar.key === 'mine' && bar.gap ? 'result-gap' : undefined}>
            {bar.gap}
          </td>
        </tr>
      ))}
    </tbody>
  );
}

export default function ResultCard(props: ResultCardProps) {
  const { lang, result, format, better, rematch } = props;
  const t = shellText[lang];
  const sharing = useShare(props.shareText);
  const { first, engine } = result;

  // The button that was pressed is gone. A keyboard goes on from the card's title; a pointer notices nothing.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === null || document.activeElement === document.body) {
      title.current?.focus({ preventScroll: true });
    }
  }, []);

  // ---- the numbers and the times ----
  const joint = result.outcome === 'joint';
  const scores: Bar[] = [];
  if (result.value !== null && result.par !== null && result.gap !== null) {
    const improved = first !== null && first.gap !== null && (joint || first.value !== result.value);
    if (improved) {
      scores.push({
        key: 'first',
        label: t.firstTry,
        value: first.value,
        text: format(first.value),
        gap: formatGap(first.gap ?? 0, lang),
      });
    }
    scores.push({
      key: 'mine',
      label: joint ? t.together : improved ? t.fixes(result.edits) : t.firstTry,
      value: result.value,
      text: format(result.value),
      gap: formatGap(result.gap, lang),
      name: 'mine',
    });
    scores.push({ key: 'engine', label: t.engine, value: result.par, text: format(result.par), name: 'par' });
  }
  const times: Bar[] = [];
  if (scores.length > 0 && engine) {
    times.push({ key: 'mine', label: t.you, value: result.timeMs, text: formatClock(result.timeMs) });
    times.push({
      key: 'engine',
      label: t.engine,
      value: engine.elapsedMs,
      text: formatEngineTime(engine.elapsedMs, lang),
    });
  }

  // ---- what the engine did, in one sentence ----
  const solves = engine?.solves ?? 1;
  let engineLine: string | null = null;
  if (engine) {
    const steps = formatCount(engine.steps, lang);
    const time = formatEngineTime(engine.elapsedMs, lang);
    const alone = result.outcome !== 'unfinished' && !joint;
    const ratio = alone ? timeRatio(result.timeMs, engine.elapsedMs) : null;
    engineLine = engine.limitedByTime
      ? t.engineLimited(steps, formatCount(engine.stepLimit, lang), time)
      : ratio === null
        ? t.engineDid(steps, time)
        : t.engineDidFaster(steps, time, formatCount(ratio, lang));
    if (solves > 1) engineLine += ` ${t.engineSolves(formatCount(solves, lang))}`;
  }

  let factsLine: string | null = null;
  if (engine) {
    const steps = formatCount(engine.stepLimit / solves, lang);
    factsLine =
      solves > 1
        ? t.engineFactsSolves(engine.version, formatCount(solves - 1, lang), steps)
        : t.engineFacts(engine.version, steps);
    if (props.found) {
      const step = formatCount(props.found.step, lang);
      const time = formatEngineTime(props.found.elapsedMs, lang);
      factsLine += ` \u00b7 ${solves > 1 ? t.engineFoundSolves(formatCount(engine.seed ?? 0, lang), step, time) : t.engineFound(step, time)}`;
    }
  }

  // ---- the rematch ----
  let rematchLine: string | null = null;
  if (rematch.status === 'running') {
    rematchLine = t.rematchRunning(formatCount(rematch.stepLimit, lang));
    if (rematch.best && rematch.best.value !== null) {
      const best = format(rematch.best.value);
      // A step says something in a single solve only: of several, each counts its own.
      rematchLine += ` ${solves > 1 ? t.rematchBestSolves(best) : t.rematchBest(best, formatCount(rematch.best.step, lang))}`;
    }
  } else if (rematch.status === 'ready' && result.value !== null) {
    const steps = formatCount(rematch.par.engine.steps, lang);
    const theirs = format(rematch.par.value);
    // Seen from the engine's side: how its new answer stands against the player's.
    const against = gapTo(rematch.par.value, result.value, better);
    const by = formatPercent(against.behind, lang);
    rematchLine =
      against.outcome === 'beat'
        ? t.rematchAhead(steps, theirs, by)
        : against.outcome === 'tie'
          ? t.rematchTie(steps, theirs)
          : t.rematchBehind(steps, theirs, by);
  } else if (rematch.status === 'failed') {
    rematchLine = t.rematchFailed;
  }

  // ---- the friend whose link this was ----
  let friendLine: string | null = null;
  if (props.vs !== null) {
    friendLine = t.friendValue(format(props.vs));
    if (result.value !== null && !joint) {
      const { outcome } = gapTo(result.value, props.vs, better);
      friendLine += ` \u00b7 ${outcome === 'beat' ? t.friendWon : outcome === 'tie' ? t.friendDrew : t.friendLost}`;
    }
  }

  return (
    <section className="rcard" aria-label={t.result} data-outcome={result.outcome} data-testid="result">
      <div className="rcard-top">
        {result.rank > 0 && (
          <p className="rcard-rank">
            <Ranks rank={result.rank} large />
            {result.outcome === 'behind' && (
              <span>{rankName({ rank: result.rank as Rank, outcome: 'behind' }, lang)}</span>
            )}
          </p>
        )}
        <h2 className="rcard-head" ref={title} tabIndex={-1} data-testid="result-head">
          {headline(lang, result)}
        </h2>
        {result.outcome === 'solo' && result.value !== null && (
          <p className="rcard-solo num">
            <strong data-testid="result-mine">{format(result.value)}</strong> {formatClock(result.timeMs)}
          </p>
        )}
        {result.outcome === 'beat' && engine && (
          <p className="rcard-line">{t.beatNote(formatCount(engine.steps, lang))}</p>
        )}
        {joint && <p className="rcard-line">{t.jointNote}</p>}
        {result.outcome === 'unfinished' && <p className="rcard-line">{t.unfinishedNote}</p>}
        {result.outcome === 'solo' && <p className="rcard-line">{t.soloNote}</p>}
        {result.asked !== undefined && result.asked > 0 && (
          <p className="rcard-line" data-testid="asked">
            {t.asked(result.asked)}
          </p>
        )}
      </div>

      {result.outcome === 'beat' && (
        <div className="rcard-rematch" role="status">
          {rematch.status === 'idle' && (
            <button type="button" className="btn" onClick={props.onRematch} data-testid="rematch">
              {t.rematch(formatCount(props.rematchSteps, lang))}
            </button>
          )}
          {rematchLine && (
            <p className="rcard-line" data-testid="rematch-line">
              {rematch.status === 'running' && <span className="lamp lamp--wait" aria-hidden="true" />}
              <span>{rematchLine}</span>
            </p>
          )}
        </div>
      )}

      {scores.length > 0 && (
        <table className="rcard-bars">
          <Bars title={props.measure} bars={scores} />
          {times.length > 0 && <Bars title={t.time} bars={times} />}
        </table>
      )}
      {props.onWhere && (
        <button
          type="button"
          className="btn btn--ghost"
          onClick={props.onWhere}
          aria-expanded={props.whereOpen}
          data-ask
          data-testid="where"
        >
          {t.fillWhere}
        </button>
      )}
      {engineLine && <p className="rcard-line">{engineLine}</p>}

      {(friendLine || props.practice || props.note || props.streak > 0) && (
        <ul className="rcard-notes">
          {friendLine && <li>{friendLine}</li>}
          {props.streak > 0 && !props.practice && (
            <li className="rcard-streak">
              <span className="lamp" aria-hidden="true" /> {t.streak(props.streak)}
            </li>
          )}
          {props.practice && <li>{t.practiceNote}</li>}
          {props.note && <li>{props.note}</li>}
        </ul>
      )}

      <div className="rcard-actions">
        {sharing.canShare && (
          <button type="button" className="btn btn--go" onClick={sharing.share}>
            {t.share}
          </button>
        )}
        <button
          type="button"
          className={sharing.canShare ? 'btn btn--ghost' : 'btn btn--go'}
          onClick={sharing.copy}
          data-testid="copy"
        >
          {t.copy}
        </button>
        <button type="button" className="btn btn--ghost" onClick={() => sharing.picture(props.makePicture)}>
          {t.image}
        </button>
        <button type="button" className="btn btn--ghost" onClick={props.onAgain} data-testid="again">
          {t.again}
        </button>
        {props.children}
      </div>
      <p className="rcard-sent" role="status">
        {sentText(lang, sharing.sent)}
      </p>

      <details className="rcard-what">
        <summary>{t.shareWhat}</summary>
        <pre data-testid="share-text" tabIndex={0}>
          {props.shareText}
        </pre>
      </details>

      {factsLine && <p className="fineprint">{factsLine}</p>}
    </section>
  );
}
