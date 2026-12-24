// The tab that runs the optimaru engine: how long, which seed, from which answer, and what it did.
import type { Rules, SetId } from '@/lab';
import type { Lang } from '@/i18n';
import { formatCount } from '@/lib/format';
import { describeError } from './problems';
import type { RunSettings } from './RunFields';
import RunFields from './RunFields';
import { momentText } from './say';
import type { Answer } from './session';
import { isRunning } from './session';
import { activity } from './Stage';
import { words } from './words';

export interface EngineTabProps {
  lang: Lang;
  rules: Rules | null;
  /** The published set the open instance is one of. */
  set: SetId | null;
  settings: RunSettings;
  onSettings: (settings: RunSettings) => void;
  answers: readonly Answer[];
  /** The last run of the engine on this instance. */
  run: Answer | null;
  start: string | null;
  onStart: (id: string | null) => void;
  /** The starter that is in the editor, or null when the visitor wrote something of their own. */
  program: string | null;
  /** Null while nothing can run. */
  onRun: (() => void) | null;
  onRace: (() => void) | null;
  onStop: () => void;
}

export default function EngineTab(props: EngineTabProps) {
  const { lang, rules, set, settings, onSettings, answers, run, program, start, onStart, onRun, onRace, onStop } =
    props;
  const t = words[lang];
  const running = isRunning(run);
  return (
    <div className="lab-tab">
      <p className="lab-note">{t.engineHow}</p>
      <RunFields
        {...{ lang, rules, settings, onSettings, answers, start, onStart }}
        nothing={t.startNothing}
        disabled={running}
      />
      <div className="lab-go">
        {running ? (
          <button type="button" className="btn lab-main" onClick={onStop} data-testid="engine-stop">
            {t.stop}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn--go lab-main"
            disabled={onRun === null}
            onClick={onRun ?? undefined}
            data-testid="engine-run"
          >
            {t.run}
          </button>
        )}
        <button
          type="button"
          className="btn btn--ghost lab-second"
          disabled={onRace === null || running}
          onClick={onRace ?? undefined}
          data-testid="race-yours"
        >
          {t.raceYours}
        </button>
      </div>
      {run && rules && <Progress {...{ lang, rules }} run={run} />}
      <p className="fineprint">
        {program !== null && t.raceStarter(program)} {t.raceHow}
      </p>
      {set && <p className="fineprint">{t.engineTruth[set]}</p>}
    </div>
  );
}

function Progress({ lang, rules, run }: { lang: Lang; rules: Rules; run: Answer }) {
  const t = words[lang];
  const { engine, elapsedMs, foundMs, source, state } = run;
  if (engine === null || source.kind !== 'engine') return null;
  const { steps, error, startRefused } = engine;
  const pace = elapsedMs >= 100 ? (steps / elapsedMs) * 1000 : null;
  return (
    <div className="lab-progress">
      <Bar elapsedMs={elapsedMs} limitMs={source.limitMs} over={!isRunning(run)} />
      <dl className="lab-facts">
        <div>
          <dt>{t.phase}</dt>
          <dd>{activity(run, rules, lang) ?? t.ended[state]}</dd>
        </div>
        <div>
          <dt>{t.found}</dt>
          <dd>{foundMs === null ? '–' : momentText(foundMs, lang)}</dd>
        </div>
        <div>
          <dt>{t.steps}</dt>
          <dd data-testid="steps">{formatCount(steps, lang)}</dd>
        </div>
        <div>
          <dt>{t.perSecond}</dt>
          <dd>{pace === null ? '–' : formatCount(Math.round(pace), lang)}</dd>
        </div>
      </dl>
      {startRefused && <p className="lab-warn">{t.startRefused}</p>}
      {error && (
        <p className="lab-error" role="alert">
          {describeError(error, lang)}
        </p>
      )}
    </div>
  );
}

/** How much of the time is used up. Decoration: the numbers beside it say the same. */
export function Bar({ elapsedMs, limitMs, over }: { elapsedMs: number; limitMs: number; over: boolean }) {
  return (
    <div className="lab-bar" data-over={over || undefined} aria-hidden="true">
      <span style={{ transform: `scaleX(${Math.min(1, elapsedMs / limitMs)})` }} />
    </div>
  );
}
