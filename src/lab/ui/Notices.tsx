// What the page has to say about files and addresses, in one line above the stage that can be put away.
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import type { Choice } from './address';
import { choiceKey } from './address';
import type { Notice } from './lab';
import { describeError } from './problems';
import { words } from './words';

/** More refusals than this are counted, not listed. */
const MOST = 4;

export interface NoticesProps {
  lang: Lang;
  notice: Notice;
  /** What is open, or being offered. */
  choice: Choice;
  onFollow: () => void;
  onDismiss: () => void;
}

export default function Notices({ lang, notice, choice, onFollow, onDismiss }: NoticesProps) {
  const t = words[lang];
  /** The one solution that waits for its instance; several are only counted. */
  const alone = notice.kind === 'added' && notice.waiting.length === 1 ? notice.waiting[0] : undefined;
  const count = (value: number): string => formatNumber(lang, value);
  return (
    <div className="lab-notice" role="status" data-testid="notice">
      <div>
        {notice.kind === 'unknown' && <p>{t.unknownAddress(notice.name)}</p>}
        {notice.kind === 'reading' && <p>{t.reading(count(notice.done + 1), count(notice.total))}</p>}
        {notice.kind === 'added' && (
          <>
            {notice.names.length > 0 && (
              <p>
                {notice.names.length === 1
                  ? t.addedOne(notice.names[0] as string)
                  : t.addedMany(count(notice.names.length))}
              </p>
            )}
            {notice.refused.length > 0 && (
              <ul>
                {notice.refused.slice(0, MOST).map(({ name, error }, index) => (
                  <li key={index}>
                    <strong>{t.refused(name)}</strong> {describeError(error, lang)}
                  </li>
                ))}
                {notice.refused.length > MOST && <li>{t.more(count(notice.refused.length - MOST))}</li>}
              </ul>
            )}
            {!notice.kept && <p>{t.notKept}</p>}
            {notice.waiting.length > 1 && <p>{t.waitMany(count(notice.waiting.length))}</p>}
            {alone && choiceKey(alone.choice) === choiceKey(choice) && <p>{t.waits(alone.name, alone.instance)}</p>}
            {alone && choiceKey(alone.choice) !== choiceKey(choice) && (
              <>
                <p>{t.elsewhere(alone.name, alone.instance)}</p>
                <button type="button" className="btn btn--ghost" onClick={onFollow}>
                  {t.followSolution(alone.instance)}
                </button>
              </>
            )}
          </>
        )}
      </div>
      {notice.kind !== 'reading' && (
        <button type="button" className="lab-act" aria-label={t.dismiss} title={t.dismiss} onClick={onDismiss}>
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  );
}
