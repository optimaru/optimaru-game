// The race: how good each run's answer was at every moment, one line per run, and the best known value as a level.
// race.ts lays it out (and says why fewer routes have a lane of their own instead of being folded into a percentage);
// this file draws it, reads it out moment by moment, and gives the same numbers as a table.
import { useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { BestKnown, Rules } from '@/lab';
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import { useWidth } from './hooks';
import type { RaceBand, RaceLane, RaceLine } from './race';
import { answerAt, layOutRace, placeNames, tableTimes } from './race';
import { amount, limitText, momentText, outcomeText, routesText, sourceText } from './say';
import type { Answer, SessionState } from './session';
import { isRunning } from './session';
import { words } from './words';

/** More lines than this say nothing: the latest runs are drawn. */
const MOST_LINES = 6;
const HEIGHT = 216;
const TOP = 10;
const BOTTOM = 26;
/** The height of a line's name, which only is there when there is more than one line. */
const NAME = 16;

export interface RaceChartProps {
  lang: Lang;
  rules: Rules;
  best: BestKnown | null;
  state: SessionState;
}

interface Run extends RaceLine {
  answer: Answer;
}

/** The runs worth a line, the oldest first. */
function runsOf(state: SessionState): Run[] {
  return state.answers
    .filter((answer) => answer.points.length > 0)
    .slice(-MOST_LINES)
    .map((answer) => ({ id: answer.id, points: answer.points, endMs: answer.elapsedMs, answer }));
}

/** A run that goes on has its whole time in front of it; one that is over is as long as it was. */
function spanOf(state: SessionState, runs: readonly Run[]): number {
  let span = 0;
  for (const answer of state.answers) {
    if (isRunning(answer) && 'limitMs' in answer.source) span = Math.max(span, answer.source.limitMs);
  }
  for (const { endMs, points } of runs) span = Math.max(span, endMs, points.at(-1)?.ms ?? 0);
  return span === 0 ? 10_000 : Math.max(100, span);
}

export default function RaceChart({ lang, rules, best, state }: RaceChartProps) {
  const t = words[lang];
  const [asTable, setAsTable] = useState(false);
  const runs = runsOf(state);
  const lanes = rules.objective === 'routes-then-distance';
  const kinds = new Set(runs.map((run) => run.answer.source.kind));
  return (
    <section className="lab-race" aria-labelledby="lab-race-title">
      <header className="lab-race-head">
        <h2 className="lab-title" id="lab-race-title">
          {t.race}
        </h2>
        <p className="fineprint">{lanes ? t.raceRoutes : t.raceDistanceOnly}</p>
        {runs.length > 0 && (
          <button type="button" className="lab-quiet" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
            {asTable ? t.raceChart : t.raceTable}
          </button>
        )}
      </header>
      {asTable && runs.length > 0 ? (
        <RaceTable {...{ lang, rules, runs }} span={spanOf(state, runs)} />
      ) : (
        <Plot {...{ lang, rules, best, lanes, runs }} recent={state.recent} span={spanOf(state, runs)} />
      )}
      <ul className="lab-legend">
        {kinds.has('engine') && (
          <li>
            <span className="lab-key" data-kind="engine" /> {t.raceEngine}
          </li>
        )}
        {kinds.has('code') && (
          <li>
            <span className="lab-key" data-kind="code" /> {t.raceCode}
          </li>
        )}
        {best !== null && (
          <li>
            <span className="lab-key" data-kind="best" /> {t.raceBest} {outcomeText(rules, best, lang)}
          </li>
        )}
      </ul>
    </section>
  );
}

function who(answer: Answer, lang: Lang): string {
  return `#${answer.number} ${sourceText(answer, lang).title}`;
}

function Plot({
  lang,
  rules,
  best,
  lanes,
  runs,
  recent,
  span,
}: {
  lang: Lang;
  rules: Rules;
  best: BestKnown | null;
  lanes: boolean;
  runs: readonly Run[];
  /** What ran last, one run or the two of a race: drawn in full, the ones before it paler. */
  recent: readonly string[];
  span: number;
}) {
  const t = words[lang];
  const [box, full] = useWidth<HTMLDivElement>();
  /** The moment that is read out: a share of the time axis, so that it stays put while a run goes on. */
  const [at, setAt] = useState<number | null>(null);

  const left = lanes ? 76 : 60;
  const right = lanes ? 60 : 12;
  const width = Math.max(0, full - left - right);
  const height = HEIGHT - TOP - BOTTOM;
  const named = runs.length > 1;
  const foot = named ? NAME : 0;
  const drawing = layOutRace({ lines: runs, best, lanes, spanMs: span, width, height, foot });
  const latest = new Set(runs.filter((run) => recent.includes(run.id)).map((run) => run.id));
  if (latest.size === 0 && runs.length > 0) latest.add((runs.at(-1) as Run).id);
  const nameOf = (index: number): string => `#${runs[index]?.answer.number}`;
  const names = placeNames(drawing.paths, {
    widthOf: (index) => 7 * nameOf(index).length,
    first: (index) => latest.has(drawing.paths[index]?.id ?? ''),
    height,
  });

  const move = (event: PointerEvent<HTMLDivElement>): void => {
    if (width === 0 || runs.length === 0) return;
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left - left;
    setAt(x < -left / 2 || x > width + right ? null : Math.min(1, Math.max(0, x / width)));
  };
  const press = (event: KeyboardEvent<HTMLDivElement>): void => {
    const now = at ?? 1;
    const to =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? now + 0.02
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? now - 0.02
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? 1
              : event.key === 'Escape'
                ? null
                : undefined;
    if (to === undefined) return;
    event.preventDefault();
    setAt(to === null ? null : Math.min(1, Math.max(0, to)));
  };

  const moment = at === null ? null : at * span;
  const readings =
    moment === null ? [] : runs.map((run) => ({ run, point: answerAt(run, moment), over: moment > run.endMs }));
  const said = readings
    .map(({ run, point }) => `${who(run.answer, lang)}: ${point ? outcomeText(rules, point, lang) : t.raceNothing}`)
    .join('; ');

  return (
    <div className="lab-plot" ref={box} style={{ height: HEIGHT }}>
      {full > 0 && (
        <div
          className="lab-plot-face"
          role="slider"
          tabIndex={runs.length > 0 ? 0 : -1}
          aria-label={t.racePlot}
          aria-valuemin={0}
          aria-valuemax={Math.round(span)}
          aria-valuenow={Math.round(moment ?? span)}
          aria-valuetext={`${momentText(moment ?? span, lang)}. ${said}`}
          onPointerMove={move}
          onPointerDown={move}
          onPointerLeave={() => setAt(null)}
          onKeyDown={press}
          onFocus={(event) => event.currentTarget.matches(':focus-visible') && setAt(1)}
          onBlur={() => setAt(null)}
        >
          <svg width={full} height={HEIGHT} aria-hidden="true">
            <g transform={`translate(${left} ${TOP})`}>
              <Rows {...{ lang, rules, lanes, width }} rows={drawing.rows} />
              {drawing.ticks.map(({ ms, x }) => (
                <g key={ms} transform={`translate(${x} ${height})`}>
                  <line className="lab-axis" y2="4" />
                  <text className="lab-tick" y="18" textAnchor={x > width - 12 ? 'end' : 'middle'}>
                    {limitText(ms, lang)}
                  </text>
                </g>
              ))}
              <line className="lab-axis" x2={width} y1={height} y2={height} />
              {drawing.bestY !== null && <line className="lab-best" x2={width} y1={drawing.bestY} y2={drawing.bestY} />}
              {drawing.paths.map(({ id, d, x, y }, index) => {
                const run = runs[index] as Run;
                if (d === '') return null;
                return (
                  <g
                    key={id}
                    className="lab-line"
                    data-kind={run.answer.source.kind}
                    data-old={!latest.has(id) || undefined}
                  >
                    <path d={d} />
                    <circle cx={x} cy={y} r="4" />
                    {named && names[index] !== null && (
                      <text x={x - 8} y={names[index]} textAnchor="end">
                        {nameOf(index)}
                      </text>
                    )}
                  </g>
                );
              })}
              {at !== null && <line className="lab-cross" x1={at * width} x2={at * width} y2={height} />}
            </g>
          </svg>
          {moment !== null && at !== null && (
            <div
              className="lab-tip"
              style={at < 0.5 ? { left: left + at * width + 12 } : { right: full - left - at * width + 12 }}
            >
              <p className="num">{momentText(moment, lang)}</p>
              {readings.map(({ run, point, over }) => (
                <p key={run.id} data-over={over || undefined}>
                  <span className="lab-key" data-kind={run.answer.source.kind} />
                  <strong className="num">{point ? outcomeText(rules, point, lang) : t.raceNothing}</strong>
                  <span>{who(run.answer, lang)}</span>
                </p>
              ))}
            </div>
          )}
          {runs.length === 0 && <p className="lab-plot-empty">{t.raceEmpty}</p>}
        </div>
      )}
    </div>
  );
}

/** The lanes and bands with their names, and round distances to read a height by. */
function Rows({
  lang,
  rules,
  lanes,
  width,
  rows,
}: {
  lang: Lang;
  rules: Rules;
  lanes: boolean;
  width: number;
  rows: readonly (RaceLane | RaceBand)[];
}) {
  const t = words[lang];
  return rows.map((row, index) => {
    const middle = (row.top + row.bottom) / 2;
    const tall = row.bottom - row.top >= 34;
    return (
      <g key={index}>
        {row.kind === 'lane' && index % 2 === 0 && lanes && (
          <rect className="lab-lane" y={row.top} width={width} height={row.bottom - row.top} />
        )}
        {index > 0 && <line className="lab-grid" x1={-68} x2={width} y1={row.top} y2={row.top} />}
        {row.kind === 'lane' && row.routes !== null && (
          <text className="lab-lane-name" x={-68} y={tall ? row.top + 15 : middle + 4}>
            {routesText(row.routes, lang)}
          </text>
        )}
        {row.kind === 'passed' && (
          <text className="lab-tick" x={-68} y={middle + 4}>
            {row.from === row.to
              ? formatNumber(lang, row.from)
              : t.racePassed(formatNumber(lang, row.from), formatNumber(lang, row.to))}
          </text>
        )}
        {row.kind === 'empty' && <line className="lab-gap" x2={width} y1={middle} y2={middle} />}
        {row.kind === 'lane' &&
          row.ticks.map(({ distance, y }) => (
            <g key={distance}>
              <line className="lab-grid" x2={width} y1={y} y2={y} />
              <text className="lab-tick" x={lanes ? width + 8 : -8} y={y + 4} textAnchor={lanes ? 'start' : 'end'}>
                {amount(rules, distance, lang)}
              </text>
            </g>
          ))}
      </g>
    );
  });
}

function RaceTable({ lang, rules, runs, span }: { lang: Lang; rules: Rules; runs: readonly Run[]; span: number }) {
  const t = words[lang];
  return (
    <div className="lab-scroll" tabIndex={0} role="region" aria-label={t.race}>
      <table>
        <thead>
          <tr>
            <th scope="col">{t.raceTime}</th>
            {runs.map((run) => (
              <th key={run.id} scope="col">
                {who(run.answer, lang)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {tableTimes(span).map((ms) => (
            <tr key={ms}>
              <th scope="row">{momentText(ms, lang)}</th>
              {runs.map((run) => {
                const point = answerAt(run, ms);
                return (
                  <td key={run.id}>{point ? outcomeText(rules, point, lang) : <span className="muted">–</span>}</td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
