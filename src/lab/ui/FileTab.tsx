// The tab that checks a solution made anywhere else: drop it, choose it or paste it, and it is on the board at once,
// with the checker's verdict. From there it can be improved like any other answer.
import { useId, useState } from 'react';
import type { Instance, Rules } from '@/lab';
import { findInstance, instanceLinks } from '@/lab';
import type { Lang } from '@/i18n';
import FileButton from './FileButton';
import OutLink from './Link';
import { describeError } from './problems';
import { amount, outcomeText, sourceText } from './say';
import type { Answer, Session } from './session';
import Verdict from './Verdict';
import { words } from './words';

export interface FileTabProps {
  lang: Lang;
  instance: Instance | null;
  rules: Rules | null;
  session: Session | null;
  /** The solution whose verdict is shown: the one on the map, or the last one that came. */
  checked: Answer | null;
  /** False for an instance that is too large to run. */
  canRun: boolean;
  onFiles: (files: FileList) => void;
  onRoute: (answer: Answer, route: number) => void;
  onImprove: (answer: Answer) => void;
}

export default function FileTab(props: FileTabProps) {
  const { lang, instance, rules, session, checked, canRun, onFiles, onRoute, onImprove } = props;
  const t = words[lang];
  const field = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<unknown>(null);
  const entry = instance?.set ? findInstance(instance.name) : null;
  const report = checked && session ? session.report(checked) : null;

  const paste = (given: string): void => {
    if (session === null || given.trim() === '') return;
    try {
      session.addSolution(given, '');
      setText('');
      setError(null);
    } catch (problem) {
      setError(problem);
    }
  };

  return (
    <div className="lab-tab">
      <p className="lab-note">{t.fileHow}</p>
      <div className="lab-drop">
        <p>{t.fileDrop}</p>
        <FileButton lang={lang} onFiles={onFiles} text={t.fileChoose} />
      </div>
      <div className="lab-field">
        <label className="lab-caption" htmlFor={field}>
          {t.filePaste}
        </label>
        <textarea
          id={field}
          className="lab-input lab-paste"
          rows={4}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder={t.fileSample}
          value={text}
          disabled={session === null}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
          onPaste={(event) => {
            // A whole solution into the empty field is checked at once; anything else is being put together.
            const given = event.clipboardData.getData('text');
            if (text.trim() !== '' || !/route\s*#?\s*\d+\s*:/i.test(given)) return;
            event.preventDefault();
            setText(given);
            paste(given);
          }}
          data-testid="paste"
        />
        <button
          type="button"
          className="btn"
          disabled={session === null || text.trim() === ''}
          onClick={() => paste(text)}
          data-testid="check"
        >
          {t.fileCheck}
        </button>
      </div>
      {error !== null && (
        <p className="lab-error" role="alert">
          {describeError(error, lang)}
        </p>
      )}
      {checked && report && instance && rules && checked.outcome && (
        <section className="lab-checked" aria-label={sourceText(checked, lang).title}>
          <h3 className="lab-checked-title">
            #{checked.number} {sourceText(checked, lang).detail}
          </h3>
          <p className="num" data-testid="checked-numbers">
            <strong>{outcomeText(rules, checked.outcome, lang)}</strong>
          </p>
          <Verdict
            {...{ lang, instance, rules, report }}
            labels={checked.file?.labels}
            onRoute={(route) => onRoute(checked, route)}
          />
          <Cost {...{ lang, rules }} answer={checked} />
          {canRun && checked.valid && (
            <button type="button" className="btn btn--ghost" onClick={() => onImprove(checked)}>
              {t.fileImprove}
            </button>
          )}
        </section>
      )}
      {entry && (
        <p className="lab-note">
          <OutLink lang={lang} href={instanceLinks(entry).bestKnownFile}>
            {t.fileBest(entry.name)}
          </OutLink>
          <br />
          {t.fileBestHow}
        </p>
      )}
    </div>
  );
}

/** What the file's own Cost line says, when it differs from the sum of its routes. */
function Cost({ lang, rules, answer }: { lang: Lang; rules: Rules; answer: Answer }) {
  const t = words[lang];
  const { file, outcome } = answer;
  if (file === null || outcome === null || file.agreement.status === 'absent') return null;
  if (file.agreement.status === 'agrees') return <p className="lab-note">{t.costAgrees}</p>;
  const { stated } = file.agreement;
  return (
    <p className="lab-warn">
      {stated === null
        ? t.costOdd(file.cost ?? '')
        : t.costDiffers(amount(rules, stated, lang), amount(rules, outcome.distance, lang))}
    </p>
  );
}
