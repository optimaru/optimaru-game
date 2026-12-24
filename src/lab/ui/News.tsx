// What to say when an answer is better than the best known value of our snapshot. It is said as exactly that: the live
// table may hold a better one by now, and CVRPLIB decides, not this page. Better than a value marked as proven optimal
// is no news at all: somebody made a mistake, most likely we.
import type { BestKnown, Instance, Rules } from '@/lab';
import { BEST_KNOWN_TABLE_URL, bksSnapshot, CHECKER_URL, findInstance, instanceLinks } from '@/lab';
import type { Lang } from '@/i18n';
import { againstBest, bestAnswer } from './ladder';
import OutLink from './Link';
import { dateText, outcomeText } from './say';
import { saveAnswer } from './Scoreboard';
import type { Answer } from './session';
import { words } from './words';

/** Where a mistake of ours is reported. */
export const REPORT_URL = 'https://github.com/optimaru/optimaru/issues';

export interface NewsProps {
  lang: Lang;
  instance: Instance;
  rules: Rules;
  best: BestKnown | null;
  answers: readonly Answer[];
}

export default function News({ lang, instance, rules, best, answers }: NewsProps) {
  const t = words[lang];
  const answer = bestAnswer(rules, answers);
  if (best === null || answer === null || answer.outcome === null) return null;
  if (againstBest(rules, answer, best)?.verdict !== 'better') return null;
  const entry = findInstance(instance.name);
  const table = entry ? instanceLinks(entry).history : BEST_KNOWN_TABLE_URL;
  const now = outcomeText(rules, answer.outcome, lang);
  const then = outcomeText(rules, best, lang);
  const save = (
    <button type="button" className="btn" onClick={() => saveAnswer(instance, rules, answer)}>
      {t.betterSave}
    </button>
  );
  return (
    <section className="lab-news" data-wrong={best.optimal || undefined} data-testid="news">
      <h2 className="lab-title">{best.optimal ? t.wrongTitle : t.betterTitle(dateText(bksSnapshot.fetched, lang))}</h2>
      <p>
        {t.betterBy(now, then)} {best.optimal ? t.wrongText(then) : t.betterMoved}
      </p>
      <div className="actions">
        {save}
        {best.optimal ? (
          <OutLink lang={lang} className="btn btn--ghost" href={REPORT_URL}>
            {t.wrongReport}
          </OutLink>
        ) : (
          <>
            <OutLink lang={lang} className="btn btn--ghost" href={table}>
              {t.betterTable}
            </OutLink>
            <OutLink lang={lang} className="btn btn--ghost" href={CHECKER_URL}>
              {t.betterCheck}
            </OutLink>
          </>
        )}
      </div>
    </section>
  );
}
