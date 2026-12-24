// The jobs under the chart, one button each: its letter and the steps it still has to go through, at the length they
// will have in the chart. A press sends the first of them to its machine.
import type { CSSProperties } from 'react';
import type { Lang } from '@/i18n';
import { colorOf, Sign } from './Chart';
import { format, jobName } from './model';
import type { Plan, ShopFloorInstance } from './plan';
import { firstIds } from './plan';
import type { Words } from './words';
import { machines } from './signs';

export interface JobsProps {
  lang: Lang;
  words: Words;
  instance: ShopFloorInstance;
  plan: Plan;
  /** False once every step has its place, or while the board takes no moves: then the jobs fold away. */
  open: boolean;
  /** The spot that the Tab key leads to, by its data-spot. */
  tabStop: string;
  /** Where the next step of a job would begin. */
  startOf(job: number): number;
  place(job: number): void;
  /** The job a finger, the mouse or the keyboard is on, or null. */
  show(job: number | null): void;
}

export default function Jobs({ lang, words, instance, plan, open, tabStop, startOf, place, show }: JobsProps) {
  const first = firstIds(instance);
  const time = (units: number): string => format(units, lang);
  return (
    <div className="sf-jobs" role="group" aria-label={words.jobs} inert={!open}>
      {instance.jobs.map((steps, job) => {
        const placed = plan.blocks.filter((block) => block.job === job);
        const left = steps.slice(placed.length);
        const done = placed.at(-1)?.end ?? 0;
        const [next, ...then] = left.map(({ machine, length }) =>
          words.step(machines[machine]?.name[lang] ?? '', time(length))
        );
        const name = next
          ? words.job(jobName(job), next, time(startOf(job)), then.length > 0 ? words.then(then.join(', ')) : '')
          : words.finished(jobName(job), time(done));
        let from = 0;
        return (
          <button
            key={first[job]}
            type="button"
            className="sf-job"
            data-job={job}
            data-spot={`job-${job}`}
            tabIndex={tabStop === `job-${job}` ? 0 : -1}
            style={colorOf(job)}
            aria-label={name}
            aria-disabled={left.length === 0}
            onClick={() => place(job)}
            onPointerEnter={() => show(job)}
            onPointerLeave={() => show(null)}
            onPointerCancel={() => show(null)}
            onFocus={(event) => event.currentTarget.matches(':focus-visible') && show(job)}
            onBlur={() => show(null)}
          >
            <span className="sf-badge">{jobName(job)}</span>
            <span className="sf-train">
              {left.map((step, i) => {
                const place = { '--sf-from': from, '--sf-length': step.length, '--sf-nth': i } as CSSProperties;
                const id = (first[job] as number) + placed.length + i;
                from += step.length;
                return (
                  <span key={id} className="sf-chip" data-chip={id} data-next={i === 0 || undefined} style={place}>
                    <Sign machine={step.machine} />
                    <span className="sf-chip-minutes num">{step.length * 10}</span>
                  </span>
                );
              })}
              {left.length === 0 && <span className="sf-done num">{words.done(time(done))}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
