// The scoreboard: every answer of this visit with the best known value among them, best first by the rules of the set.
// Each one can be looked at, taken as the start of the next run, saved as a solution file and removed.
import type { BestKnown, Comparison, Instance, Outcome, Rules } from '@/lab';
import { BEST_KNOWN_TABLE_URL, bksSnapshot, compareOutcomes, findInstance, formatSolution, instanceLinks } from '@/lab';
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import { saveFile } from './hooks';
import { baselineOf, ladder, onStage } from './ladder';
import OutLink from './Link';
import { amount, dateText, gapText, momentText, sourceText } from './say';
import type { Answer, Session, SessionState } from './session';
import { isRunning } from './session';
import { words } from './words';

export interface ScoreboardProps {
  lang: Lang;
  instance: Instance;
  rules: Rules;
  best: BestKnown | null;
  session: Session;
  state: SessionState;
  /** False for an instance that is too large to run: nothing can start from an answer then. */
  canRun: boolean;
  /** The answer the next run starts from. */
  start: string | null;
  onImprove: (answer: Answer) => void;
  onShow: (answer: Answer) => void;
}

/** Saves an answer in the layout of CVRPLIB's own files, under the name its checker takes the instance from. */
export function saveAnswer(instance: Instance, rules: Rules, answer: Answer): void {
  if (answer.routes === null || answer.outcome === null) return;
  saveFile(`${instance.name}.sol`, formatSolution(answer.routes, rules, answer.outcome.distance));
}

export default function Scoreboard(props: ScoreboardProps) {
  const { lang, instance, rules, best, session, state, canRun, start, onImprove, onShow } = props;
  const t = words[lang];
  const rungs = ladder(rules, state.answers, best);
  const shown = new Set(onStage(state.answers, state).map((answer) => answer.id));
  const baseline = baselineOf(state.answers);
  /** What the answers are compared with; without either there is no such column. */
  const colGap = best ? t.colGap : baseline ? t.colGapBaseline : null;
  const entry = findInstance(instance.name);
  if (rungs.length === 0) return null;

  return (
    <section className="lab-scores" aria-labelledby="lab-scores-title">
      <header className="lab-scores-head">
        <h2 className="lab-title" id="lab-scores-title">
          {t.board}
        </h2>
        <p className="fineprint">{t.boardHow}</p>
      </header>
      <table className="lab-table" data-testid="scoreboard">
        <thead>
          <tr>
            <th scope="col">{t.colPlace}</th>
            <th scope="col">{t.colAnswer}</th>
            <th scope="col" className="is-number">
              {t.colRoutes}
            </th>
            <th scope="col" className="is-number">
              {t.colDistance}
            </th>
            {colGap && (
              <th scope="col" className="is-number">
                {colGap}
              </th>
            )}
            <th scope="col" className="is-number">
              {t.colFound}
            </th>
            <th scope="col">
              <span className="visually-hidden">{t.colActions}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rungs.map((rung) => {
            if (rung.kind === 'best') {
              return (
                <tr key="best" className="lab-row lab-row--best">
                  <td className="lab-cell-place num">{formatNumber(lang, rung.place)}</td>
                  <td className="lab-cell-who">
                    <span className="lab-key" data-kind="best" />
                    <span>
                      <strong>{t.bestTitle}</strong>
                      <span className="lab-detail">
                        {t.bestDetail(dateText(bksSnapshot.fetched, lang))}
                        {rung.best.optimal && ` · ${t.proven}`}
                      </span>
                    </span>
                  </td>
                  <td className="is-number lab-cell-routes" data-label={t.colRoutes}>
                    {formatNumber(lang, rung.best.routes)}
                  </td>
                  <td className="is-number lab-cell-distance" data-label={t.colDistance}>
                    {amount(rules, rung.best.distance, lang)}
                  </td>
                  <td className="is-number lab-cell-gap" data-label={t.colGap} />
                  <td className="is-number lab-cell-found" data-label={t.colFound} />
                  <td className="lab-cell-actions">
                    <OutLink lang={lang} href={entry ? instanceLinks(entry).history : BEST_KNOWN_TABLE_URL}>
                      {t.tableLink}
                    </OutLink>
                  </td>
                </tr>
              );
            }
            const { answer } = rung;
            const outcome = answer.outcome as Outcome;
            const { title, detail } = sourceText(answer, lang);
            const name = answer.number === 0 ? title : `#${answer.number} ${title}`;
            const against: Comparison | null =
              rung.against ??
              (answer.valid && baseline !== null && answer.number !== 0
                ? compareOutcomes(rules, outcome, baseline)
                : null);
            const from =
              answer.startedFrom === null
                ? null
                : t.fromAnswer(answer.startedFrom === 0 ? t.fromBaseline : `#${answer.startedFrom}`);
            const onMap = shown.has(answer.id);
            return (
              <tr
                key={answer.id}
                className="lab-row"
                data-shown={onMap || undefined}
                data-kind={answer.source.kind}
                data-testid="answer"
              >
                <td className="lab-cell-place num">
                  {rung.place === null ? (
                    <span className="lab-broken">{t.noPlace}</span>
                  ) : (
                    formatNumber(lang, rung.place)
                  )}
                </td>
                <td className="lab-cell-who">
                  <span className="lab-key" data-kind={answer.source.kind} />
                  <span>
                    <strong>{name}</strong>
                    <span className="lab-detail">
                      {[detail, from, isRunning(answer) || answer.state !== 'done' ? t.ended[answer.state] : null]
                        .filter((part) => part !== null)
                        .join(' · ')}
                    </span>
                  </span>
                </td>
                <td className="is-number lab-cell-routes" data-label={t.colRoutes}>
                  {formatNumber(lang, outcome.routes)}
                </td>
                <td className="is-number lab-cell-distance" data-label={t.colDistance}>
                  {amount(rules, outcome.distance, lang)}
                </td>
                {colGap && (
                  <td className="is-number lab-cell-gap" data-label={colGap}>
                    {against && gapCell(against, lang)}
                  </td>
                )}
                <td className="is-number lab-cell-found" data-label={t.colFound}>
                  {answer.foundMs !== null && momentText(answer.foundMs, lang)}
                </td>
                <td className="lab-cell-actions">
                  <span className="lab-acts">
                    <button
                      type="button"
                      className="lab-act"
                      aria-pressed={onMap}
                      aria-label={t.showLabel(name)}
                      onClick={() => onShow(answer)}
                    >
                      {onMap ? t.shown : t.show}
                    </button>
                    {canRun && (
                      <button
                        type="button"
                        className="lab-act"
                        aria-pressed={start === answer.id}
                        aria-label={t.improveLabel(name)}
                        onClick={() => onImprove(answer)}
                      >
                        {t.improve}
                      </button>
                    )}
                    <button
                      type="button"
                      className="lab-act"
                      aria-label={t.saveLabel(name)}
                      onClick={() => saveAnswer(instance, rules, answer)}
                    >
                      .sol
                    </button>
                    {answer.number !== 0 && (
                      <button
                        type="button"
                        className="lab-act"
                        aria-label={t.removeLabel(name)}
                        title={t.remove}
                        onClick={() => session.remove(answer.id)}
                      >
                        <span aria-hidden="true">×</span>
                      </button>
                    )}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** "+0.52%", or "+2 routes" where a percentage would mislead. */
function gapCell({ verdict, routes, gap }: Comparison, lang: Lang): string {
  const t = words[lang];
  if (verdict === 'equal') return t.equal;
  if (gap !== null) return gapText(gap, lang);
  const count = formatNumber(lang, Math.abs(routes));
  return routes > 0 ? t.moreRoutes(count) : t.fewerRoutes(count);
}
