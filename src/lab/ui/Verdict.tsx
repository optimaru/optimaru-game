// The checker's verdict on an answer: whether it keeps every rule, and every broken one in a sentence, with the way to
// its route on the map.
import type { CheckResult, Instance, Rules, ViolationCode } from '@/lab';
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import { describeViolation, violationTitles } from './problems';
import { words } from './words';

/** A solution made for another instance breaks hundreds of rules: a few of every kind say enough. */
const MOST_OF_A_KIND = 4;

export interface VerdictProps {
  lang: Lang;
  instance: Instance;
  rules: Rules;
  report: CheckResult;
  /** The number each route line of a file carries. */
  labels?: readonly number[] | undefined;
  /** Shows a route on the map; null when this answer is not on it. */
  onRoute: ((route: number) => void) | null;
}

export default function Verdict({ lang, instance, rules, report, labels, onRoute }: VerdictProps) {
  const t = words[lang];
  const { violations } = report;
  const count = (value: number): string => formatNumber(lang, value);
  const kinds = [...new Set(violations.map((violation) => violation.code))];
  return (
    <div className="lab-verdict" data-testid="verdict">
      <p className="lab-verdict-word">
        <span className={report.feasible ? 'lamp' : 'lamp lamp--danger'} />
        <strong>{report.feasible ? t.feasible : t.infeasible}</strong>
      </p>
      <p className="lab-note">{report.feasible ? t.feasibleHow : t.infeasibleHow(count(violations.length))}</p>
      {kinds.length > 0 && (
        <div className="lab-broken-rules" tabIndex={0} role="region" aria-label={t.infeasible}>
          {kinds.map((code: ViolationCode) => {
            const all = violations.filter((violation) => violation.code === code);
            return (
              <section key={code} className="lab-violations" data-code={code}>
                <h3>
                  {violationTitles[code][lang]} <span className="muted">({count(all.length)})</span>
                </h3>
                <ul>
                  {all.slice(0, MOST_OF_A_KIND).map((violation, index) => {
                    const said = describeViolation(violation, {
                      lang,
                      rules,
                      customers: instance.n,
                      ...(labels ? { labels } : {}),
                    });
                    return (
                      <li key={index}>
                        {said.route === null || onRoute === null ? (
                          said.text
                        ) : (
                          <button type="button" className="lab-violation" onClick={() => onRoute(said.route as number)}>
                            {said.text}
                          </button>
                        )}
                      </li>
                    );
                  })}
                  {all.length > MOST_OF_A_KIND && (
                    <li className="muted">{t.moreViolations(count(all.length - MOST_OF_A_KIND))}</li>
                  )}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
