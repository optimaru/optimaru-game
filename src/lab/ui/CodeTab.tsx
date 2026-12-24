// The tab for the visitor's own program: the language, a starter to begin from, the editor, the run and what came of
// it. The program runs in the sandbox of src/lab/run/ and only when somebody presses Run.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Instance, Rules } from '@/lab';
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import type { CodeLanguage } from '../run/types.ts';
import type { DeskText } from './desk';
import type { EditorHandle } from './Editor';
import Editor, { languageNames } from './Editor';
import { Bar } from './EngineTab';
import type { DeskHands } from './hooks';
import { describeError } from './problems';
import { isOwn, programOf, pythonMegabytes, startersOf } from './programs';
import type { RunSettings } from './RunFields';
import RunFields from './RunFields';
import { momentText } from './say';
import Segments from './Segments';
import type { Answer, Session } from './session';
import { isRunning } from './session';
import { activity } from './Stage';
import Verdict from './Verdict';
import { words } from './words';

export interface CodeTabProps {
  lang: Lang;
  instance: Instance | null;
  rules: Rules | null;
  session: Session | null;
  hands: DeskHands;
  settings: RunSettings;
  onSettings: (settings: RunSettings) => void;
  answers: readonly Answer[];
  /** The last run of a program on this instance. */
  run: Answer | null;
  /** The text that run was made of. */
  ran: string | null;
  start: string | null;
  onStart: (id: string | null) => void;
  /** Null while nothing can run. */
  onRun: (() => void) | null;
  onRace: (() => void) | null;
  onStop: () => void;
  onRoute: (answer: Answer, route: number) => void;
}

export default function CodeTab(props: CodeTabProps) {
  const { lang, instance, rules, session, hands, settings, onSettings, answers, run, ran, start } = props;
  const { onStart, onRun, onRace, onStop, onRoute } = props;
  const t = words[lang];
  const { desk, setLanguage, setText } = hands;
  const { language } = desk;
  const program = programOf(desk, language, lang);
  const editor = useRef<EditorHandle>(null);
  const running = isRunning(run);
  /** The text a starter took the place of, to bring it back. */
  const [aside, setAside] = useState<{ language: CodeLanguage; text: DeskText; loaded: string } | null>(null);

  const error = run?.code?.error ?? null;
  const failed = run?.source.kind === 'code' && run.source.language === language && ran === program.text;
  const line = failed ? (error?.line ?? null) : null;
  // A new object for every run that failed, so that the same line is shown once more.
  const mark = useMemo(() => (line === null || error === null ? null : { line }), [line, error]);

  const load = (id: string): void => {
    const starter = startersOf(language).find((each) => each.id === id);
    if (!starter) return;
    const mine = desk.texts[language];
    setAside(mine && isOwn(desk, language) ? { language, text: mine, loaded: starter.title[lang] } : null);
    setText(language, { text: starter.source, name: '' });
  };

  const knowsPython = answers.some(
    ({ source, state }) => source.kind === 'code' && source.language === 'python' && state !== 'loading'
  );

  return (
    <div className="lab-tab">
      <div className="lab-code-head">
        <Segments<CodeLanguage>
          label={t.language}
          options={(['javascript', 'python'] as const).map((id) => ({ value: id, text: languageNames[id] }))}
          value={language}
          onChange={setLanguage}
        />
        <select
          className="lab-select"
          aria-label={t.starter}
          value=""
          onChange={(event) => load(event.target.value)}
          data-testid="starter"
        >
          <option value="" disabled>
            {t.starterPick}
          </option>
          {startersOf(language).map((starter) => (
            <option key={starter.id} value={starter.id}>
              {starter.title[lang]}
            </option>
          ))}
        </select>
      </div>
      {aside && aside.language === language && (
        <p className="lab-note" role="status">
          {t.starterLoaded(aside.loaded)}{' '}
          <button
            type="button"
            className="lab-quiet"
            onClick={() => {
              setText(aside.language, aside.text);
              setAside(null);
            }}
          >
            {t.starterUndo}
          </button>
        </p>
      )}
      {language === 'python' && !knowsPython && (
        <p className="lab-warn">{t.pythonSize(`${formatNumber(lang, pythonMegabytes())} MB`)}</p>
      )}
      <Editor
        ref={editor}
        {...{ lang, language, mark }}
        text={program.text}
        onChange={(of, text) => setText(of, { text, name: desk.texts[of]?.name ?? '' })}
      />
      <RunFields
        {...{ lang, rules, settings, onSettings, answers, start, onStart }}
        nothing={t.startNothingCode}
        disabled={running}
      />
      <div className="lab-go">
        {running ? (
          <button type="button" className="btn lab-main" onClick={onStop} data-testid="code-stop">
            {t.stop}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn--go lab-main"
            disabled={onRun === null}
            onClick={onRun ?? undefined}
            data-testid="code-run"
          >
            {t.run}
          </button>
        )}
        <button
          type="button"
          className="btn btn--ghost lab-second"
          disabled={onRace === null || running}
          onClick={onRace ?? undefined}
          data-testid="race"
        >
          {t.raceButton}
        </button>
      </div>
      {run && rules && (
        <Output {...{ lang, rules, run }} onLine={(at, column) => editor.current?.goTo(at, column)} linked={failed}>
          {instance && session && <Flaws {...{ lang, instance, rules, session, run, onRoute }} />}
        </Output>
      )}
      <p className="fineprint">
        {t.sandbox} {t.raceHow}
      </p>
    </div>
  );
}

/** What a run says: how it stands, its error, and what the program printed. */
function Output({
  lang,
  rules,
  run,
  linked,
  onLine,
  children,
}: {
  lang: Lang;
  rules: Rules;
  run: Answer;
  children: ReactNode;
  /** Whether the program in the editor is still the one that ran, so that a line number means something. */
  linked: boolean;
  onLine: (line: number, column?: number) => void;
}) {
  const t = words[lang];
  const log = useRef<HTMLDivElement>(null);
  /** Whether the visitor has the end of the output in view: then it stays in view. */
  const atEnd = useRef(true);
  const printed = run.code?.log;
  useLayoutEffect(() => {
    if (log.current && atEnd.current) log.current.scrollTop = log.current.scrollHeight;
  }, [printed]);

  const { code, source } = run;
  if (code === null || source.kind !== 'code') return null;
  const { checked, broken, fellBack, failed, error, loading, log: lines } = code;
  const count = (value: number): string => formatNumber(lang, value);
  const status = [
    activity(run, rules, lang) ?? t.ended[run.state],
    run.elapsedMs > 0 ? momentText(run.elapsedMs, lang) : null,
    checked > 0 ? t.reported(count(checked)) : null,
    broken > 0 ? t.reportedBroken(count(broken)) : null,
  ].filter((part) => part !== null);

  return (
    <section className="lab-output" aria-label={t.output}>
      {run.state === 'loading' && loading !== null ? (
        <Bar elapsedMs={loading} limitMs={1} over={false} />
      ) : (
        <Bar elapsedMs={run.elapsedMs} limitMs={source.limitMs} over={!isRunning(run)} />
      )}
      <p className="lab-output-state" data-testid="code-state">
        {status.join(' · ')}
      </p>
      {error && (
        <div className="lab-error" role="alert" data-testid="code-error">
          <p className="lab-message">{error.message}</p>
          {error.line !== undefined && (
            <p>
              {linked ? (
                <button type="button" className="lab-quiet" onClick={() => onLine(error.line as number, error.column)}>
                  {t.toLine(count(error.line))}
                </button>
              ) : (
                t.atLine(count(error.line))
              )}
            </p>
          )}
          {error.hint && <p>{error.hint[lang]}</p>}
        </div>
      )}
      {failed && (
        <p className="lab-error" role="alert">
          {describeError(failed, lang)}
        </p>
      )}
      {fellBack && <p className="lab-warn">{t.fellBack}</p>}
      {children}
      {lines.length > 0 ? (
        <div
          className="lab-log"
          ref={log}
          tabIndex={0}
          role="log"
          aria-live="off"
          aria-label={t.output}
          onScroll={(event) => {
            const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
            atEnd.current = scrollTop + clientHeight >= scrollHeight - 8;
          }}
        >
          {lines.map((each, index) => (
            <div key={index} data-level={each.level}>
              {each.cut ? t.outputCut : each.text || '\u00a0'}
            </div>
          ))}
        </div>
      ) : (
        <p className="fineprint">{t.outputEmpty}</p>
      )}
    </section>
  );
}

/** Which rules the last bad answer of a run broke, once the run is over. In full view when it has no better one. */
function Flaws({
  lang,
  instance,
  rules,
  session,
  run,
  onRoute,
}: {
  lang: Lang;
  instance: Instance;
  rules: Rules;
  session: Session;
  run: Answer;
  onRoute: (answer: Answer, route: number) => void;
}) {
  const t = words[lang];
  const routes = run.code?.flawed ?? null;
  const report = routes === null || isRunning(run) ? null : session.report({ routes });
  if (report === null) return null;
  return (
    <details className="lab-flaws" open={!run.valid} data-testid="flaws">
      <summary>{run.valid ? t.flawedLast : t.flawed}</summary>
      <Verdict {...{ lang, instance, rules, report }} onRoute={run.valid ? null : (route) => onRoute(run, route)} />
    </details>
  );
}
