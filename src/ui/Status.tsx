// The two numbers of a board in play: the player's, live, and optimaru's, sealed until the first try. Both
// sides keep their height through every phase, so the board under them never moves.
import type { Lang } from '@/i18n';
import { formatCount, formatEngineTime } from '@/lib/format';
import type { Better } from '@/lib/scoring';
import { formatGap, gapTo, rankName, strictlyBetter } from '@/lib/scoring';
import type { ParFrame, SessionState } from '@/lib/session';
import { liveGap } from '@/lib/session';
import { useTween } from './hooks';
import Icon from './Icon';
import Ranks from './Ranks';
import { shellText } from './shellText';
import './status.css';

const DASH = '\u2013';

export interface StatusProps {
  lang: Lang;
  state: SessionState<unknown>;
  better: Better;
  /** The game's number as text: model.format bound to the language. */
  format: (value: number) => string;
  /** The engine's answer on the board during a replay. */
  frame: ParFrame<unknown> | null;
}

/**
 * A number that runs to its new value. The run is for the eye: a screen reader is told the new value once,
 * and only this component renders sixty times a second.
 */
function LiveNumber({
  value,
  format,
  testId,
}: {
  value: number | null;
  format: (value: number) => string;
  testId: string;
}) {
  const shown = useTween(value);
  return (
    <span className="status-number num">
      <span aria-hidden="true">{shown === null ? DASH : format(shown)}</span>
      <output className="visually-hidden" data-testid={testId}>
        {value === null ? DASH : format(value)}
      </output>
    </span>
  );
}

export default function Status({ lang, state, better, format, frame }: StatusProps) {
  const t = shellText[lang];
  const { evaluation, phase, result } = state;
  const done = phase === 'done';

  // ---- the player's side ----
  const mine = done ? (result?.value ?? null) : evaluation.valid ? evaluation.value : null;
  const [broken, ...moreBroken] = done ? [] : evaluation.broken;

  // ---- optimaru's side ----
  const par = state.par.status === 'ready' ? state.par.par : null;
  // After a rematch both sides are about the engine's second answer. The rank stays the one the result card
  // shows: it was earned against par.
  const second = state.rematch.status === 'ready' ? state.rematch.par : null;
  const theirs = second ?? par;
  const gap = second && mine !== null ? gapTo(mine, second.value, better) : liveGap(state, better);
  const failed = state.par.status === 'failed';
  const sealed = phase === 'building' && !failed;
  const best = result?.value ?? null;
  const ahead = frame !== null && frame.value !== null && best !== null && strictlyBetter(frame.value, best, better);

  return (
    <div className="status" data-testid="status">
      <div className="status-cell status-cell--mine">
        <span className="status-who">{t.you}</span>
        <LiveNumber value={mine} format={format} testId="mine" />
        <span className="status-sub">
          {broken ? (
            <span className="status-broken">
              <span aria-hidden="true">{'\u2715'} </span>
              {broken.text[lang]}
              {moreBroken.length > 0 && ` +${moreBroken.length}`}
            </span>
          ) : gap ? (
            <span className="status-gap" data-testid="gap">
              {!second && <Ranks rank={gap.rank} />}
              <strong className="num">{formatGap(gap.ratio, lang)}</strong>
              {second ? (
                <span className="status-words">{t.rematchGap}</span>
              ) : (
                <span className={gap.rank === 5 ? 'visually-hidden' : 'status-words'}>{rankName(gap, lang)}</span>
              )}
            </span>
          ) : !done && evaluation.progress ? (
            <span className="num">{t.progress(evaluation.progress.done, evaluation.progress.total)}</span>
          ) : null}
        </span>
      </div>

      <div className="status-cell status-cell--engine" data-par={state.par.status} data-ahead={ahead || undefined}>
        <span className="status-who">
          {t.engine}
          {ahead && <span className="status-ahead">{t.replayAhead}</span>}
        </span>
        {sealed ? (
          <span className="status-sealed" data-testid="sealed">
            <Icon name="lock" />
            <span>{t.sealed}</span>
          </span>
        ) : (
          <LiveNumber value={frame ? frame.value : (theirs?.value ?? null)} format={format} testId="par" />
        )}
        <span className="status-sub">
          {frame ? (
            <span className="num">
              {t.replayStep(formatCount(frame.step, lang), formatEngineTime(frame.elapsedMs, lang))}
            </span>
          ) : (
            <span className="status-lamp" data-testid="engine-state">
              <span className={failed ? 'lamp lamp--off' : theirs ? 'lamp' : 'lamp lamp--wait'} aria-hidden="true" />
              <span>
                {failed ? t.off : theirs ? t.doneIn(formatEngineTime(theirs.engine.elapsedMs, lang)) : t.solving}
                {theirs?.engine.limitedByTime && ` \u00b7 ${t.limited}`}
              </span>
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
