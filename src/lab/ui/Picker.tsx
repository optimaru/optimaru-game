// The lists behind the sources: the XTW set with what happened to it lately, the two classic sets by class, and the
// visitor's own files. A row whose file is at hand opens it. The files of XTW come from their publisher: there a row
// is a link that downloads the file, and the page waits for it to be dropped.
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  BEST_KNOWN_TABLE_URL,
  bestKnown,
  bksSnapshot,
  catalogSet,
  instanceLinks,
  rulesForSet,
  setActivity,
  setArchiveUrl,
} from '@/lab';
import type { BestKnown, CatalogEntry } from '@/lab';
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import type { Choice } from './address';
import FileButton from './FileButton';
import type { FileInfo } from './files';
import type { ListId } from './InstanceBar';
import type { Lab } from './lab';
import { atHand, choiceOf } from './lab';
import OutLink from './Link';
import { amount, dateText, mirrorHosts, routesText } from './say';
import Segments from './Segments';
import { words } from './words';

interface Shared {
  lang: Lang;
  /** The published instances that open without a download. */
  here: ReadonlySet<string>;
  /** The name of the instance that is open. */
  current: string;
  onChoose: (choice: Choice) => void;
}

export interface PickerProps extends Omit<Shared, 'here'> {
  lab: Lab;
  list: ListId;
  files: readonly FileInfo[];
  onSite: ReadonlySet<string>;
  onFiles: (files: FileList) => void;
  onClose: () => void;
}

export default function Picker({ lang, lab, list, files, onSite, current, onFiles, onChoose, onClose }: PickerProps) {
  const t = words[lang];
  const here = useMemo(() => atHand(files, onSite), [files, onSite]);
  const shared: Shared = { lang, here, current, onChoose };
  return (
    <div
      className="lab-picker"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      {list === 'xtw' && <Xtw {...shared} />}
      {list === 'solomon' && <Solomon {...shared} />}
      {list === 'homberger' && <Homberger {...shared} />}
      {list === 'own' && <Own {...{ lang, lab, files, current, onFiles, onChoose }} />}
      <button type="button" className="lab-quiet lab-close" onClick={onClose}>
        {t.close}
      </button>
    </div>
  );
}

// ---- XTW ----

type Order = 'here' | 'recent' | 'size' | 'open';

interface Row {
  entry: CatalogEntry;
  best: BestKnown;
}

function sorted(rows: readonly Row[], order: Order, here: ReadonlySet<string>): Row[] {
  const bySize = (a: Row, b: Row): number =>
    a.entry.customers - b.entry.customers || a.entry.name.localeCompare(b.entry.name, 'en');
  const byTime = (a: Row, b: Row): number => (b.best.since ?? '').localeCompare(a.best.since ?? '');
  const improved = (row: Row): number => ((row.best.improvements ?? 0) > 0 ? 0 : 1);
  const away = (row: Row): number => (here.has(row.entry.name) ? 0 : 1);
  const orders: Record<Order, (a: Row, b: Row) => number> = {
    here: (a, b) => away(a) - away(b) || bySize(a, b),
    recent: (a, b) => improved(a) - improved(b) || byTime(a, b) || bySize(a, b),
    size: bySize,
    open: (a, b) => Number(a.best.optimal) - Number(b.best.optimal) || bySize(a, b),
  };
  return [...rows].sort(orders[order]);
}

function Xtw({ lang, here, current, onChoose }: Shared) {
  const t = words[lang];
  const set = catalogSet('xtw');
  /** Some files are here and others are not: then the ones that open at once are worth an order of their own. */
  const have = set.instances.filter((entry) => here.has(entry.name)).length;
  const partly = have > 0 && have < set.instances.length;
  const [picked, setOrder] = useState<Order>(partly ? 'here' : 'recent');
  const order = picked === 'here' && !partly ? 'recent' : picked;
  const rows = useMemo(
    () =>
      sorted(
        set.instances.flatMap((entry): Row[] => {
          const best = bestKnown(entry);
          return best === null ? [] : [{ entry, best }];
        }),
        order,
        here
      ),
    [set, order, here]
  );
  const activity = setActivity('xtw');
  const count = (value: number): string => formatNumber(lang, value);
  const day = 86_400_000;
  const days = Math.floor((Date.parse(bksSnapshot.fetched) - Date.parse(bksSnapshot.xtwReleased)) / day);
  const rules = rulesForSet('xtw');
  return (
    <>
      <p className="lab-story">
        {t.xtwStory({
          since: dateText(bksSnapshot.xtwReleased, lang),
          days: count(days),
          times: count(activity.improvements),
          improved: count(activity.improved),
          all: count(activity.instances),
          latest: dateText(activity.latest ?? bksSnapshot.fetched, lang),
          proven: count(activity.provenOptimal),
        })}{' '}
        <OutLink lang={lang} href={BEST_KNOWN_TABLE_URL}>
          {t.tableLink}
        </OutLink>
      </p>
      {set.instances.some((entry) => !here.has(entry.name)) && <p className="lab-note">{t.xtwHow}</p>}
      <Segments<Order>
        label={t.sort}
        caption
        options={[
          ...(partly ? [{ value: 'here' as const, text: t.sortHere }] : []),
          { value: 'recent', text: t.sortRecent },
          { value: 'size', text: t.sortSize },
          { value: 'open', text: t.sortOpen },
        ]}
        value={order}
        onChange={setOrder}
      />
      <div className="lab-scroll lab-list" tabIndex={0} role="region" aria-label="XTW">
        <table>
          <thead>
            <tr>
              <th scope="col">{t.colInstance}</th>
              <th scope="col" className="is-number">
                {t.colCustomers}
              </th>
              <th scope="col" className="is-number">
                {t.colBest}
              </th>
              <th scope="col" className="is-number">
                {t.colImproved}
              </th>
              <th scope="col">{t.colLatest}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ entry, best }) => (
              <tr key={entry.name} data-current={entry.name === current || undefined}>
                <th scope="row">
                  <Name {...{ lang, entry, here, onChoose }} />
                </th>
                <td className="is-number">{count(entry.customers)}</td>
                <td className="is-number nowrap">
                  {routesText(best.routes, lang)}, {amount(rules, best.distance, lang)}
                </td>
                <td className="is-number nowrap">{best.improvements ? t.times(count(best.improvements)) : t.never}</td>
                <td className="nowrap">
                  {best.improvements && best.since ? dateText(best.since, lang, 'medium') : '–'}
                  {best.optimal && <span className="lab-proven">{t.proven}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fineprint">
        {t.snapshotOf(dateText(bksSnapshot.fetched, lang))}{' '}
        <OutLink lang={lang} href={setArchiveUrl('xtw')}>
          {t.xtwAll}
        </OutLink>{' '}
        {t.xtwAllHow}
      </p>
    </>
  );
}

/** The name of an instance as the way to open it. */
function Name({ lang, entry, here, onChoose }: Omit<Shared, 'current'> & { entry: CatalogEntry }) {
  const t = words[lang];
  const choice: Choice = { kind: 'published', entry };
  if (entry.set !== 'xtw' || here.has(entry.name)) {
    return (
      <button type="button" className="lab-name" onClick={() => onChoose(choice)}>
        {entry.name}
        {here.has(entry.name) && <Here label={t.here} />}
      </button>
    );
  }
  return (
    <OutLink
      lang={lang}
      className="lab-name"
      href={instanceLinks(entry).download}
      onClick={() => onChoose(choice)}
      title={t.getsFile}
    >
      {entry.name}
    </OutLink>
  );
}

function Here({ label }: { label: string }) {
  return (
    <>
      <span className="lab-here" aria-hidden="true" title={label} />
      <span className="visually-hidden"> ({label})</span>
    </>
  );
}

// ---- the classic sets ----

const CLASSES = ['C1', 'C2', 'R1', 'R2', 'RC1', 'RC2'] as const;

function classOf(name: string): string {
  return (/^(RC|R|C)[12]/.exec(name) ?? [''])[0];
}

/** The instances of a set, a row per class. */
function Classes({
  entries,
  children,
  ...shared
}: Omit<Shared, 'current'> & { current: string; entries: readonly CatalogEntry[]; children?: ReactNode }) {
  const { lang, current } = shared;
  return (
    <div className="lab-classes">
      {children}
      {CLASSES.map((name) => {
        const members = entries.filter((entry) => classOf(entry.name) === name);
        if (members.length === 0) return null;
        return (
          <div key={name} className="lab-class" role="group" aria-label={name}>
            <span className="lab-class-name" aria-hidden="true">
              {name}
            </span>
            <ul>
              {members.map((entry) => (
                <li key={entry.name} data-current={entry.name === current || undefined}>
                  <Name {...{ lang, entry }} here={shared.here} onChoose={shared.onChoose} />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function Solomon(shared: Shared) {
  const t = words[shared.lang];
  const { instances } = catalogSet('solomon');
  return (
    <>
      <p className="lab-story">{t.solomonStory}</p>
      <p className="lab-note">{t.mirrorHow(mirrorHosts(instances[0], shared.lang))}</p>
      <Classes {...shared} entries={instances} />
      <p className="fineprint">{t.snapshotOf(dateText(bksSnapshot.fetched, shared.lang))}</p>
    </>
  );
}

function Homberger(shared: Shared) {
  const { lang, current } = shared;
  const t = words[lang];
  const { instances } = catalogSet('homberger');
  const sizes = useMemo(
    () => [...new Set(instances.map((entry) => entry.customers))].sort((a, b) => a - b),
    [instances]
  );
  const open = instances.find((entry) => entry.name === current);
  const [size, setSize] = useState(open?.customers ?? sizes[0] ?? 200);
  return (
    <>
      <p className="lab-story">{t.hombergerStory}</p>
      <p className="lab-note">{t.mirrorHow(mirrorHosts(instances[0], lang))}</p>
      <Segments<number>
        label={t.size}
        caption
        options={sizes.map((value) => ({ value, text: formatNumber(lang, value) }))}
        value={size}
        onChange={setSize}
      />
      <Classes {...shared} entries={instances.filter((entry) => entry.customers === size)} />
      <p className="fineprint">{t.snapshotOf(dateText(bksSnapshot.fetched, lang))}</p>
    </>
  );
}

// ---- the visitor's own files ----

function Own({
  lang,
  lab,
  files,
  current,
  onFiles,
  onChoose,
}: Pick<PickerProps, 'lang' | 'lab' | 'files' | 'current' | 'onFiles' | 'onChoose'>) {
  const t = words[lang];
  const title = useId();
  const own = files.filter((file) => file.set === null);
  return (
    <>
      <p className="lab-story">{t.ownStory}</p>
      <div className="lab-drop">
        <p>{t.dropAnywhere}</p>
        <FileButton lang={lang} onFiles={onFiles} />
      </div>
      {own.length > 0 && (
        <>
          <h3 className="lab-caption" id={title}>
            {t.own}
          </h3>
          <ul className="lab-own" aria-labelledby={title}>
            {own.map((file) => (
              <li key={file.key} data-current={file.name === current || undefined}>
                <button type="button" className="lab-name" onClick={() => onChoose(choiceOf(file))}>
                  {file.name}
                </button>
                <span className="muted">
                  {t.customers(formatNumber(lang, file.customers))} · {t.added}{' '}
                  {dateText(new Date(file.added).toISOString(), lang, 'medium')}
                </span>
                <button
                  type="button"
                  className="lab-act"
                  aria-label={t.forget(file.name)}
                  title={t.forget(file.name)}
                  onClick={() => void lab.forget(file.key)}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
