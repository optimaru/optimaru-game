// The two numbers of a board in play: the player's, live, and optimaru's, sealed until the first try. Both
// sides keep their height through every phase, so the board under them never moves.
import type { Lang } from '@/i18n';
import { formatCount, formatEngineTime } from '@/lib/format';
import type { Better } from '@/lib/scoring';
import { formatGap, gapTo, rankName, strictlyBetter } from '@/lib/scoring';
import type { ParFrame, SessionState } from '@/lib/session';
import { isJoint, liveGap } from '@/lib/session';
import { useTween } from './hooks';
import Icon from './Icon';
import Ranks from './Ranks';
import { shellText } from './shellText';
import './status.css';

const DASH = '\u2013';
const FILL_LAMP = { solving: 'lamp--wait', ready: '', none: 'lamp--off', off: 'lamp--off' };

export interface StatusProps {
  lang: Lang;
  state: SessionState<unknown>;
  better: Better;
  /** The game's number as text: model.format bound to the language. */
  format: (value: number) => string;
  /** The engine's answer on the board during a replay. */
  frame: ParFrame<unknown> | null;
  /** While "Optimize from here" is open: its number stands on optimaru's side, and nothing about par. */
  fill?: FillNumber | null;
}

export interface FillNumber {
  /** The number of the answer on the board; null while there is none. */
  value: number | null;
  /** How many of the player's decisions are in it. */
  kept: number;
  /** 'solving' until the engine is done with it. 'none': it found no way on. 'off': it did not answer. */
  state: 'solving' | 'ready' | 'none' | 'off';
}

/**
 * A number that runs to its new value. The run is for the eye: a screen reader is told the new value once,
 * and only this component renders sixty times a second.
 */
function LiveNumber({
  value,
  format,
  testId,
  quiet = false,
}: {
  value: number | null;
  format: (value: number) => string;
  testId: string;
  /** For a number that is read out elsewhere: this one is only there to be found. */
  quiet?: boolean;
}) {
  const shown = useTween(value);
  const Spoken = quiet ? 'span' : 'output';
  return (
    <span className="status-number num">
      <span aria-hidden="true">{shown === null ? DASH : format(shown)}</span>
      <Spoken className="visually-hidden" data-testid={testId}>
        {value === null ? DASH : format(value)}
      </Spoken>
    </span>
  );
}

export default function Status({ lang, state, better, format, frame, fill = null }: StatusProps) {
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
  // Nobody ranks an answer that optimaru filled in.
  const joint = isJoint(state);
  const failed = state.par.status === 'failed';
  const sealed = phase === 'building' && !failed;
  const best = result?.value ?? null;
  const solves = theirs?.engine.solves ?? 1;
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
              {!second && !joint && <Ranks rank={gap.rank} />}
              <strong className="num">{formatGap(gap.ratio, lang)}</strong>
              {joint ? (
                <span>{t.together}</span>
              ) : second ? (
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
        {fill ? (
          <LiveNumber key="fill" value={fill.value} format={format} testId="filled" quiet />
        ) : sealed ? (
          <span className="status-sealed" data-testid="sealed">
            <Icon name="lock" />
            <span>{t.sealed}</span>
          </span>
        ) : (
          <LiveNumber value={frame ? frame.value : (theirs?.value ?? null)} format={format} testId="par" />
        )}
        <span className="status-sub">
          {fill ? (
            <span className="status-lamp">
              <span className={`lamp ${FILL_LAMP[fill.state]}`} aria-hidden="true" />
              <span className="num">
                {fill.state === 'solving'
                  ? t.fillSolving
                  : fill.state === 'off'
                    ? t.off
                    : t.fillKept(formatCount(fill.kept, lang))}
              </span>
            </span>
          ) : frame ? (
            <span className="num">
              {t.replayStep(formatCount(frame.step, lang), formatEngineTime(frame.elapsedMs, lang))}
            </span>
          ) : (
            <span className="status-lamp" data-testid="engine-state">
              <span className={failed ? 'lamp lamp--off' : theirs ? 'lamp' : 'lamp lamp--wait'} aria-hidden="true" />
              <span>
                {failed
                  ? t.off
                  : !theirs
                    ? t.solving
                    : solves > 1
                      ? t.doneInSolves(formatCount(solves, lang), formatEngineTime(theirs.engine.elapsedMs, lang))
                      : t.doneIn(formatEngineTime(theirs.engine.elapsedMs, lang))}
                {theirs?.engine.limitedByTime && ` \u00b7 ${t.limited}`}
              </span>
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
