// What stands where the map is while there is none: a file to load or to drop, a file this browser does not have, an
// instance on its way, or the reason it could not be opened.
import type { CatalogEntry } from '@/lab';
import { instanceLinks } from '@/lab';
import type { Lang } from '@/i18n';
import FileButton from './FileButton';
import type { Lab, Place } from './lab';
import OutLink from './Link';
import { describeError } from './problems';
import { firstPractice } from './practice';
import { mirrorHosts } from './say';
import { words } from './words';

export interface PlacesProps {
  lang: Lang;
  lab: Lab;
  place: Exclude<Place, { kind: 'open' }>;
  onFiles: (files: FileList) => void;
}

export default function Places({ lang, lab, place, onFiles }: PlacesProps) {
  const t = words[lang];
  return (
    <section className="lab-stage" aria-label={t.open}>
      <div className="lab-status">
        <div data-testid="status">
          <p className="lab-status-line">
            <span className={place.kind === 'failed' ? 'lamp lamp--danger' : 'lamp lamp--off'} />
            <span>{headline(lang, place)}</span>
          </p>
        </div>
      </div>
      <div className="lab-board lab-place" data-kind={place.kind}>
        {place.kind === 'offer' && <Offer {...{ lang, lab, onFiles }} entry={place.entry} failed={place.failed} />}
        {(place.kind === 'missing' || place.kind === 'failed') && (
          <>
            <p>{place.kind === 'missing' ? t.missingHow : describeError(place.error, lang)}</p>
            <div className="actions">
              <FileButton lang={lang} onFiles={onFiles} />
              <Practice {...{ lang, lab }} />
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function headline(lang: Lang, place: PlacesProps['place']): string {
  const t = words[lang];
  switch (place.kind) {
    case 'offer':
      return t.offer(place.entry.name);
    case 'missing':
      return t.missing(place.name);
    case 'loading':
      return t.loading(place.name);
    case 'failed':
      return t.failed(place.name);
  }
}

function Practice({ lang, lab }: { lang: Lang; lab: Lab }) {
  return (
    <button
      type="button"
      className="btn btn--ghost"
      onClick={() => void lab.choose({ kind: 'practice', practice: firstPractice })}
    >
      {words[lang].toPractice}
    </button>
  );
}

/** A published instance whose file is not in this browser. */
function Offer({
  lang,
  lab,
  entry,
  failed,
  onFiles,
}: {
  lang: Lang;
  lab: Lab;
  entry: CatalogEntry;
  failed: unknown;
  onFiles: (files: FileList) => void;
}) {
  const t = words[lang];
  const { mirror, download } = instanceLinks(entry);
  const publisher = (
    <OutLink lang={lang} className={mirror ? 'btn btn--ghost' : 'btn btn--go'} href={download}>
      {t.offerPublisher(entry.name)}
    </OutLink>
  );
  if (mirror) {
    return (
      <>
        {failed !== null && (
          <p className="lab-error" role="alert">
            {describeError(failed, lang)}
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn btn--go" onClick={() => void lab.load()} data-testid="load">
            {failed === null ? t.offerMirror(entry.name) : t.offerAgain}
          </button>
          {failed !== null && publisher}
        </div>
        <p className="fineprint">
          {failed === null ? t.offerMirrorHow(mirrorHosts(entry, lang)) : t.offerByHand(entry.name)}
        </p>
        <Practice {...{ lang, lab }} />
      </>
    );
  }
  return (
    <>
      <ol className="lab-steps">
        <li>{publisher}</li>
        <li>
          <strong>{t.offerDrop(entry.name)}</strong> <span>{t.offerDropHow}</span>
          <FileButton lang={lang} onFiles={onFiles} text={t.offerChoose} />
        </li>
      </ol>
      <p className="fineprint">{t.offerPublisherHow}</p>
    </>
  );
}
