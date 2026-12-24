// The Lab's app: which instance is open, its map and its race, what runs on it, and the scoreboard. The state is in
// lab.ts (instances) and session.ts (answers and runs); here it is laid out and wired. docs/lab-page.md is the guide.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { bestKnownFor } from '@/lab';
import type { Lang } from '@/i18n';
import Announcer from './Announcer';
import { rulesOf } from './board';
import Boundary from './Boundary';
import { browserEnvironment } from './browser';
import CodeTab from './CodeTab';
import { readFiles, useDrop } from './drop';
import EngineTab from './EngineTab';
import FileTab from './FileTab';
import type { Focus } from './focus';
import { focusOn } from './focus';
import { bringIntoView, useDesk, useSession } from './hooks';
import InstanceBar from './InstanceBar';
import type { ListId } from './InstanceBar';
import type { GivenFile, Lab } from './lab';
import { createLab } from './lab';
import { onStage } from './ladder';
import News from './News';
import Notices from './Notices';
import Places from './Places';
import { programOf } from './programs';
import RaceChart from './RaceChart';
import type { RunSettings } from './RunFields';
import { seedOf } from './RunFields';
import { fieldOf } from './scene';
import Scoreboard from './Scoreboard';
import type { Answer, CodeRun, EngineRun, Session } from './session';
import { isRunning } from './session';
import Stage from './Stage';
import Tabs from './Tabs';
import { words } from './words';
import './lab.css';

type TabId = 'engine' | 'code' | 'file';

export interface LabAppProps {
  lang: Lang;
  /** The published instances this site was built with (local use only; docs/lab-page.md). */
  onSite: readonly string[];
}

/** What the visitor picked on one instance. It is about that session: another one starts without it. */
interface Picked {
  session: Session | null;
  start: string | null;
  focus: Focus | null;
}

export default function LabApp(props: LabAppProps) {
  return (
    <Boundary lang={props.lang}>
      <Desk {...props} />
    </Boundary>
  );
}

function Desk({ lang, onSite }: LabAppProps) {
  const [site] = useState(() => new Set(onSite));
  const [lab] = useState<Lab>(() => createLab(browserEnvironment(site)));
  const page = useSyncExternalStore(lab.subscribe, lab.getState, lab.getState);
  const { place } = page;
  const t = words[lang];

  useEffect(() => {
    const read = (): void => void lab.go(location.search);
    read();
    window.addEventListener('popstate', read);
    return () => {
      window.removeEventListener('popstate', read);
      lab.close();
    };
  }, [lab]);

  const open = place.kind === 'open' ? place : null;
  const session = open?.session ?? null;
  const state = useSession(session);
  const instance = open?.ready.instance ?? null;
  const rules = open ? rulesOf(open.ready) : null;
  const best = useMemo(() => (instance && rules ? bestKnownFor(instance, rules) : null), [instance, rules]);
  const field = useMemo(() => (instance ? fieldOf(instance) : null), [instance]);
  const canRun = open !== null && open.ready.problem !== null;

  const [list, setList] = useState<ListId | null>(null);
  const [tab, setTab] = useState<TabId>('engine');
  /** The editor is loaded when its tab opens for the first time, and stays. */
  const [written, setWritten] = useState(false);
  if (tab === 'code' && !written) setWritten(true);
  // One time and one seed for both: a race is run on equal terms.
  const [settings, setSettings] = useState<RunSettings>({ limitMs: 10_000, seed: '1' });
  const hands = useDesk();
  const { language } = hands.desk;
  const program = programOf(hands.desk, language, lang);
  /** The text of the last program that ran: its error belongs to a line of that text. */
  const [ran, setRan] = useState<string | null>(null);

  const [picked, setPicked] = useState<Picked>({ session: null, start: null, focus: null });
  const mine = useMemo(
    () => (picked.session === session ? picked : { session, start: null, focus: null }),
    [picked, session]
  );
  // An answer that was removed is no start any more.
  const start = state.answers.some((answer) => answer.id === mine.start) ? mine.start : null;
  const setStart = useCallback((id: string | null) => setPicked({ ...mine, start: id }), [mine]);
  const setFocus = useCallback((focus: Focus | null) => setPicked({ ...mine, focus }), [mine]);

  const find = (id: string | null): Answer | null => state.answers.find((answer) => answer.id === id) ?? null;
  const stage = onStage(state.answers, state);
  const solution =
    stage.find((answer) => answer.source.kind === 'file') ??
    state.answers.findLast((answer) => answer.source.kind === 'file') ??
    null;
  const running = state.answers.some(isRunning);

  const take = useCallback(
    async (given: Promise<GivenFile[]>) => {
      const { solution: checked, program: dropped, list: added } = await lab.give(await given);
      if (dropped) {
        const { language: of, name, text } = dropped;
        hands.setLanguage(of);
        hands.setText(of, { text, name });
        setTab('code');
      } else if (checked) setTab('file');
      // Many instances at once: which of them is wanted, the visitor says in the list.
      setList(added);
    },
    [lab, hands]
  );
  const onFiles = useCallback((files: FileList) => void take(readFiles(files)), [take]);
  const over = useDrop(useCallback((files: Promise<GivenFile[]>) => void take(files), [take]));

  // The scoreboard is below the map and the panel, and on a phone the panel is below the map: what a button changes
  // comes into view.
  const stageAt = useRef<HTMLElement>(null);
  const panelAt = useRef<HTMLElement>(null);
  const watch = (): void => bringIntoView(stageAt.current);

  const engineRun: EngineRun = { limitMs: settings.limitMs, seed: seedOf(settings), start };
  const codeRun: CodeRun = { ...engineRun, language, source: program.text, program: program.name || t.ownProgram };
  const go = (what: 'engine' | 'code' | 'race'): (() => void) | null =>
    session === null || !canRun
      ? null
      : () => {
          if (what !== 'engine') setRan(program.text);
          if (what === 'engine') session.runEngine(engineRun);
          else if (what === 'code') session.runCode(codeRun);
          else session.race(engineRun, codeRun);
          // A program says what it did below its editor: its author stays there.
          if (what !== 'code') watch();
        };
  const improve = (answer: Answer): void => {
    setStart(answer.id);
    if (tab === 'file') setTab('engine');
    requestAnimationFrame(() => {
      const run = panelAt.current?.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) .lab-main');
      run?.focus({ preventScroll: true });
      bringIntoView(panelAt.current);
    });
  };
  const showRoute = (answer: Answer, route: number): void => {
    session?.show(answer.id);
    setFocus(focusOn(answer, route));
    watch();
  };

  return (
    <div className="lab">
      <InstanceBar
        {...{ lang, lab, list, onFiles }}
        state={page}
        onSite={site}
        onList={setList}
        notice={
          page.notice && (
            <Notices
              lang={lang}
              notice={page.notice}
              choice={page.choice}
              onDismiss={lab.dismiss}
              onFollow={() => {
                setList(null);
                void lab.followSolution().then((answer) => answer && setTab('file'));
              }}
            />
          )
        }
      />

      {instance && rules && <News {...{ lang, instance, rules, best }} answers={state.answers} />}

      <div className="lab-desk" data-tab={tab}>
        {open && instance && rules && field && session ? (
          <Stage
            {...{ lang, instance, field, rules, best, session, state, canRun }}
            ref={stageAt}
            focus={mine.focus}
            onFocus={setFocus}
            action={
              running ? (
                <button type="button" className="btn btn--ghost" onClick={() => session.stop()} data-testid="stop-all">
                  {t.stop}
                </button>
              ) : (
                canRun && (
                  <button
                    type="button"
                    className="btn btn--go lab-quick"
                    onClick={go(tab === 'code' ? 'code' : 'engine') ?? undefined}
                    data-testid="quick-run"
                  >
                    {t.run}
                  </button>
                )
              )
            }
          />
        ) : (
          place.kind !== 'open' && <Places {...{ lang, lab, place, onFiles }} />
        )}

        <section className="lab-panel" aria-label={t.tabs} ref={panelAt}>
          <Tabs<TabId>
            label={t.tabs}
            active={tab}
            onChange={setTab}
            tabs={[
              {
                id: 'engine',
                title: t.tabEngine,
                content: (
                  <EngineTab
                    {...{ lang, rules, settings, start }}
                    set={instance?.set ?? null}
                    onSettings={setSettings}
                    answers={state.answers}
                    run={find(state.engineRun)}
                    program={program.isStarter ? program.name : null}
                    onStart={setStart}
                    onRun={go('engine')}
                    onRace={go('race')}
                    onStop={() => session?.stop('engine')}
                  />
                ),
              },
              {
                id: 'code',
                title: t.tabCode,
                content: written && (
                  <CodeTab
                    {...{ lang, instance, rules, session, settings, start, hands, ran }}
                    onSettings={setSettings}
                    answers={state.answers}
                    run={find(state.codeRun)}
                    onStart={setStart}
                    onRun={go('code')}
                    onRace={go('race')}
                    onStop={() => session?.stop('code')}
                    onRoute={showRoute}
                  />
                ),
              },
              {
                id: 'file',
                title: t.tabFile,
                content: (
                  <FileTab
                    {...{ lang, instance, rules, session, canRun, onFiles }}
                    checked={solution}
                    onRoute={showRoute}
                    onImprove={improve}
                  />
                ),
              },
            ]}
          />
        </section>

        {rules && <RaceChart {...{ lang, rules, best, state }} />}
      </div>

      {instance && rules && session && (
        <Scoreboard
          {...{ lang, instance, rules, best, session, state, canRun, start }}
          onImprove={improve}
          onShow={(answer) => {
            session.show(answer.id);
            watch();
          }}
        />
      )}

      {rules && <Announcer {...{ lang, rules, best, state }} />}

      {over && (
        <div className="lab-over" aria-hidden="true">
          <p>{t.drop}</p>
        </div>
      )}
    </div>
  );
}
