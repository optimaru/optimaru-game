// Which instance is open, and the way to another one: the five sources in a row, the list of the one that was opened,
// and a line about the instance itself.
import { useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { bestKnown, catalogSets, rulesForSet } from '@/lab';
import type { RulesId, SetId } from '@/lab';
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import type { Choice } from './address';
import { rulesOf } from './board';
import { saveFile } from './hooks';
import type { Lab, LabState, Place } from './lab';
import { nameOf } from './lab';
import Picker from './Picker';
import { describeWarning } from './problems';
import type { Practice, PracticeSize } from './practice';
import { firstPractice, nextPractice, PRACTICE_SIZES } from './practice';
import { outcomeText } from './say';
import Segments from './Segments';
import { words } from './words';

/** The lists that can be opened. */
export type ListId = SetId | 'own';

export interface InstanceBarProps {
  lang: Lang;
  lab: Lab;
  state: LabState;
  onSite: ReadonlySet<string>;
  /** The list that is open, or null. */
  list: ListId | null;
  onList: (list: ListId | null) => void;
  onFiles: (files: FileList) => void;
  /** What the page has to say about files: above the list, which may be long. */
  notice: ReactNode;
}

/** Where the open instance comes from. */
function sourceOf(choice: Choice): 'practice' | ListId | null {
  switch (choice.kind) {
    case 'practice':
      return 'practice';
    case 'published':
      return choice.entry.set;
    case 'file':
      return 'own';
    case 'board':
      return null;
  }
}

export default function InstanceBar({ lang, lab, state, onSite, list, onList, onFiles, notice }: InstanceBarProps) {
  const t = words[lang];
  const { choice, place } = state;
  const panel = useId();
  const row = useRef<HTMLDivElement>(null);
  /** "Practice" leads back to the instance the visitor practised on last. */
  const practice = useRef<Practice>(firstPractice);
  if (choice.kind === 'practice') practice.current = choice.practice;
  const source = sourceOf(choice);

  const choose = (next: Choice): void => {
    onList(null);
    void lab.choose(next);
  };
  const close = (): void => {
    const button = row.current?.querySelector<HTMLElement>('[aria-expanded="true"]');
    onList(null);
    button?.focus();
  };

  const lists: { id: ListId; title: ReactNode }[] = [...catalogSets, { id: 'own', title: t.own }];

  return (
    <section className="lab-top" aria-label={t.sources}>
      <div className="lab-sources" role="group" aria-label={t.sources} ref={row}>
        <button
          type="button"
          className="lab-source"
          data-current={source === 'practice' || undefined}
          aria-current={source === 'practice' || undefined}
          onClick={() => choose({ kind: 'practice', practice: practice.current })}
        >
          {t.practice}
        </button>
        {lists.map(({ id, title }) => (
          <button
            key={id}
            type="button"
            className="lab-source"
            data-current={source === id || undefined}
            aria-current={source === id || undefined}
            aria-expanded={list === id}
            aria-controls={panel}
            onClick={() => onList(list === id ? null : id)}
          >
            {title}
            <span className="lab-caret" aria-hidden="true" />
          </button>
        ))}
      </div>

      {notice}

      <div id={panel} hidden={list === null}>
        {list !== null && (
          <Picker
            key={list}
            {...{ lang, lab, list, onSite, onFiles }}
            files={state.files}
            current={nameOf(choice)}
            onChoose={choose}
            onClose={close}
          />
        )}
      </div>

      <Open {...{ lang, lab, choice, place }} />
    </section>
  );
}

/** The open instance: its name, what it asks for, and its file. */
function Open({ lang, lab, choice, place }: { lang: Lang; lab: Lab; choice: Choice; place: Place }) {
  const t = words[lang];
  const open = place.kind === 'open' ? place : null;
  const instance = open?.ready.instance ?? null;
  const count = (value: number): string => formatNumber(lang, value);
  const entry = choice.kind === 'published' ? choice.entry : null;
  const best = entry && bestKnown(entry);
  const facts = instance
    ? [
        t.customers(count(instance.n)),
        t.capacity(count(instance.capacity)),
        instance.vehicles === null ? null : t.fleet(count(instance.vehicles)),
        open && (choice.kind === 'board' ? t.boardObjective : t.objective[rulesOf(open.ready).objective]),
      ]
    : [
        entry && t.customers(count(entry.customers)),
        entry && best && t.bestIs(outcomeText(rulesForSet(entry.set), best, lang)),
      ];
  const warnings = instance?.warnings ?? [];
  return (
    <div className="lab-open">
      <div className="lab-open-what">
        <div className="lab-open-title">
          <h2 className="lab-open-name" data-testid="instance">
            {choice.kind === 'board' ? t.boardName : instance?.name || nameOf(choice)}
          </h2>
          {open && open.text !== '' && (
            <button
              type="button"
              className="lab-quiet"
              onClick={() => saveFile(`${instance?.name || nameOf(choice)}.vrp`, open.text)}
            >
              {t.download}
            </button>
          )}
        </div>
        <p className="lab-open-facts">{facts.filter((fact) => fact).join(' · ')}</p>
        {choice.kind === 'board' && <p className="fineprint">{t.boardStory}</p>}
      </div>
      {choice.kind === 'practice' && (
        <div className="lab-open-tools">
          <Segments<PracticeSize>
            label={t.size}
            options={PRACTICE_SIZES.map((size) => ({ value: size, text: count(size) }))}
            value={choice.practice.size}
            onChange={(size) => void lab.choose({ kind: 'practice', practice: { size, seed: 1 } })}
          />
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => void lab.choose({ kind: 'practice', practice: nextPractice(choice.practice) })}
          >
            {t.another}
          </button>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="lab-warn lab-open-rules">
          {warnings.slice(0, 3).map((warning, index) => (
            <p key={index}>{describeWarning(warning, lang)}</p>
          ))}
        </div>
      )}
      {open && choice.kind === 'file' && (
        <div className="lab-open-rules">
          <Segments<RulesId>
            label={t.rules}
            caption
            options={(['xtw', 'tenths'] as const).map((id) => ({ value: id, text: t.rulesOf[id] }))}
            value={open.ready.rules}
            onChange={(rules) => void lab.setRules(rules)}
          />
          <p className="fineprint">{t.rulesWhy[open.ready.reason]}</p>
        </div>
      )}
    </div>
  );
}
