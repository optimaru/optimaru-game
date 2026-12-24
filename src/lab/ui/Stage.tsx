// The stage: one line that says where things stand, the map of the answer in question (or of both runs of a race), and
// one route of it in detail.
import { useMemo } from 'react';
import type { CSSProperties, ReactNode, Ref } from 'react';
import type { BestKnown, CheckResult, Instance, Outcome, Rules } from '@/lab';
import { compareOutcomes } from '@/lab';
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import RouteMap from '@/ui/RouteMap';
import type { MapTarget } from '@/ui/RouteMap';
import type { Focus } from './focus';
import { focusOn, routeInFocus } from './focus';
import { baselineOf, onStage } from './ladder';
import { routeLabel } from './problems';
import {
  limitText,
  momentText,
  outcomeText,
  percentText,
  progressText,
  routesText,
  sourceText,
  standingOf,
} from './say';
import type { Field } from './scene';
import { sceneOf } from './scene';
import type { Answer, Session, SessionState } from './session';
import { isRunning } from './session';
import StopTable from './StopTable';
import { words } from './words';

export interface StageProps {
  lang: Lang;
  instance: Instance;
  field: Field;
  rules: Rules;
  best: BestKnown | null;
  session: Session;
  state: SessionState;
  /** False for an instance that is too large to run. */
  canRun: boolean;
  focus: Focus | null;
  onFocus: (focus: Focus | null) => void;
  /** A button beside the line: Run where the panel is out of sight, Stop while something runs. */
  action: ReactNode;
  ref?: Ref<HTMLElement>;
}

/** What a run is doing, in a few words; null when it is over. */
export function activity(answer: Answer, rules: Rules, lang: Lang): string | null {
  if (!isRunning(answer)) return null;
  const t = words[lang];
  if (answer.engine) {
    const { phase, aim } = answer.engine;
    if (phase === 'loading') return t.loadingEngine;
    if (phase === 'routes' && aim !== null) return t.phaseRoutes(routesText(aim, lang));
    if (phase === 'distance') return t.phaseDistance;
    return t.first;
  }
  if (answer.state === 'loading') {
    const share = answer.code?.loading ?? null;
    if (answer.source.kind === 'code' && answer.source.language === 'python') {
      return t.loadingPython(share === null ? '' : `${formatNumber(lang, Math.floor(share * 100))}%`).trim();
    }
    return t.loadingCode;
  }
  return answer.routes === null ? t.first : t.ended.running;
}

/** Which of two answers is ahead, and by how much. */
function leadText(rules: Rules, pair: readonly [Answer, Answer], lang: Lang): string | null {
  const t = words[lang];
  const [a, b] = pair;
  if (!a.valid || !b.valid || a.outcome === null || b.outcome === null) return null;
  const { verdict } = compareOutcomes(rules, a.outcome, b.outcome);
  if (verdict === 'equal') return t.tied;
  const [ahead, behind] = verdict === 'better' ? [a, b] : [b, a];
  const { routes, gap } = compareOutcomes(rules, behind.outcome as Outcome, ahead.outcome as Outcome);
  const by = gap === null ? routesText(routes, lang) : percentText(gap, lang);
  return t.leads(sourceText(ahead, lang).title, by);
}

export default function Stage(props: StageProps) {
  const { lang, instance, field, rules, best, session, state, canRun, focus, onFocus, action, ref } = props;
  const t = words[lang];
  const shown = onStage(state.answers, state);
  const baseline = baselineOf(state.answers);
  const [first, second] = shown;
  const one = first && !second ? first : null;
  const chosen = shown.find((answer) => routeInFocus(answer, focus) !== null);
  const detailed = chosen ?? one;

  return (
    <section className="lab-stage" aria-label={t.mapWaiting(formatNumber(lang, instance.n))} ref={ref}>
      <div className="lab-status">
        <div data-testid="status">
          {first && second ? (
            <p className="lab-status-line">
              <span className="lamp" />
              <span>{leadText(rules, [first, second], lang) ?? t.first}</span>
            </p>
          ) : one ? (
            <Line {...{ lang, rules, best, baseline }} answer={one} answers={state.answers} />
          ) : (
            <p className="lab-status-line">
              <span className="lamp lamp--off" />
              <span>{canRun ? t.waiting(formatNumber(lang, instance.n)) : t.waitingChecked}</span>
            </p>
          )}
        </div>
        {action}
      </div>

      <div
        className="lab-maps"
        data-maps={shown.length > 1 ? 2 : 1}
        style={{ '--lab-shape': field.width / field.height } as CSSProperties}
      >
        {(shown.length > 0 ? shown : [null]).map((answer) => (
          <AnswerMap
            key={answer?.id ?? 'waiting'}
            {...{ lang, instance, field, rules }}
            answer={answer}
            report={answer && !answer.valid ? session.report(answer) : null}
            caption={shown.length > 1}
            focus={answer && routeInFocus(answer, focus)}
            onFocus={(route) => onFocus(answer === null || route === null ? null : focusOn(answer, route))}
          />
        ))}
      </div>

      {detailed && detailed.routes !== null && (
        <RouteDetail
          {...{ lang, instance, rules, session }}
          answer={detailed}
          route={routeInFocus(detailed, focus)}
          onPick={(route) => onFocus(route === null ? null : focusOn(detailed, route))}
        />
      )}
    </section>
  );
}

function Line({
  lang,
  rules,
  answer,
  answers,
  best,
  baseline,
}: {
  lang: Lang;
  rules: Rules;
  answer: Answer;
  answers: readonly Answer[];
  best: BestKnown | null;
  baseline: Outcome | null;
}) {
  const t = words[lang];
  const running = isRunning(answer);
  const doing = activity(answer, rules, lang);
  if (answer.outcome === null) {
    return (
      <p className="lab-status-line">
        <span className={running ? 'lamp lamp--wait' : 'lamp lamp--off'} />
        <span>{doing ?? t.noAnswer}</span>
      </p>
    );
  }
  const { tone, text } = standingOf(rules, answer, { best, baseline }, lang);
  // An answer that was found within a time carries it: with more time it might be a better one.
  const { source, elapsedMs, state } = answer;
  const spent = momentText(elapsedMs, lang);
  const time = !('limitMs' in source)
    ? source.kind === 'file' && source.name
    : running
      ? t.of(spent, limitText(source.limitMs, lang))
      : state === 'stopped'
        ? t.stoppedAfter(spent)
        : limitText(source.limitMs, lang);
  const lamp = tone === 'broken' ? 'lamp lamp--danger' : tone === 'behind' ? 'lamp lamp--wait' : 'lamp';
  const made = progressText(rules, answer, answers, lang);
  return (
    <>
      <p className="lab-status-line">
        <span className={lamp} />
        <span>
          <strong data-testid="numbers">{outcomeText(rules, answer.outcome, lang)}</strong>
          {text && (
            <span className="lab-standing">
              <span className="lab-dot"> · </span>
              <span data-testid="standing">{text}</span>
            </span>
          )}
        </span>
      </p>
      <p className="lab-status-more">
        {sourceText(answer, lang).title}
        {time && <> · {time}</>}
        {made && <> · {made}</>}
        {doing && <span className="lab-doing"> · {doing}</span>}
      </p>
    </>
  );
}

function AnswerMap({
  lang,
  instance,
  field,
  rules,
  answer,
  report,
  caption,
  focus,
  onFocus,
}: {
  lang: Lang;
  instance: Instance;
  field: Field;
  rules: Rules;
  answer: Answer | null;
  report: CheckResult | null;
  caption: boolean;
  focus: number | null;
  onFocus: (route: number | null) => void;
}) {
  const t = words[lang];
  const routes = answer?.routes ?? null;
  const slots = answer?.slots ?? null;
  const labels = answer?.file?.labels;
  const running = isRunning(answer);
  const scene = useMemo(
    () =>
      sceneOf({
        field,
        routes,
        slots,
        report,
        focus,
        tappable: routes !== null,
        // A run numbers its routes anew with every answer: the numbers come when it is over.
        labelOf: running ? null : (route) => routeLabel(route, labels),
        nameOf: (customer, route) =>
          words[lang].customerName(customer, route === null ? null : routeLabel(route, labels)),
      }),
    [field, routes, slots, report, focus, labels, lang, running]
  );
  const count = formatNumber(lang, instance.n);
  const label = answer?.outcome ? t.mapRoutes(count, routesText(answer.outcome.routes, lang)) : t.mapWaiting(count);

  const tap = (target: MapTarget): void => {
    if (target.kind !== 'node' || routes === null) return onFocus(null);
    const route = routes.findIndex((each) => each.includes(target.node));
    onFocus(route === -1 || route === focus ? null : route);
  };

  return (
    <figure className="lab-map" data-kind={answer?.source.kind}>
      {caption && answer && (
        <figcaption>
          <span className="lab-key" data-kind={answer.source.kind} />
          <span className="lab-map-who">{sourceText(answer, lang).title}</span>
          <strong className="num">
            {answer.outcome ? outcomeText(rules, answer.outcome, lang) : (activity(answer, rules, lang) ?? t.noAnswer)}
          </strong>
        </figcaption>
      )}
      <div className="lab-board" data-testid="map">
        <RouteMap scene={scene} label={label} onTap={tap} still={running} />
      </div>
    </figure>
  );
}

function RouteDetail({
  lang,
  instance,
  rules,
  session,
  answer,
  route,
  onPick,
}: {
  lang: Lang;
  instance: Instance;
  rules: Rules;
  session: Session;
  answer: Answer;
  route: number | null;
  onPick: (route: number | null) => void;
}) {
  const t = words[lang];
  const routes = answer.routes ?? [];
  const labels = answer.file?.labels;
  const picked = route !== null && routes[route] ? route : null;
  const report = picked === null ? null : session.report(answer);
  const detail = report?.routeReports.find((each) => each.route === picked);
  const count = (value: number): string => formatNumber(lang, value);
  return (
    <div className="lab-route">
      <label className="lab-route-pick">
        <span>{t.route}</span>
        <select
          className="lab-select"
          value={picked ?? ''}
          onChange={(event) => onPick(event.target.value === '' ? null : Number(event.target.value))}
        >
          <option value="">{t.allRoutes}</option>
          {routes.map(
            (stops, index) =>
              stops.length > 0 && (
                <option key={index} value={index}>
                  {t.routeOption(routeLabel(index, labels), t.stops(stops.length, count(stops.length)))}
                </option>
              )
          )}
        </select>
      </label>
      {detail ? <StopTable {...{ lang, instance, rules }} detail={detail} /> : <p className="fineprint">{t.tapHint}</p>}
    </div>
  );
}
