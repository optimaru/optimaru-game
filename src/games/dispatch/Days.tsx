// The couriers' days, one row each: who it is, the parcels on board as squares in a crate, the day from left to right
// from the opening of the depot to its closing (driving, waiting, every door with its promise), and what it comes to. A
// whole row is one button: it makes the courier the one who takes the next order, or gives them the one picked up.
import { memo } from 'react';
import type { CSSProperties } from 'react';
import type { DispatchInstance, Round } from './plan';
import { promiseOf } from './plan';
import { clock, share } from './view';

/** One plan's day for a courier. */
export interface Lane {
  round: Round;
  /** Whose plan it is: the player's is drawn in the courier's colour, optimaru's in green. */
  own: boolean;
  /**
   * "Optimize from here": how many of the player's deliveries stay, from the first on. What comes after them is optimaru's
   * and is green.
   */
  kept?: number;
  /** The order that is marked, the last one that stays: the slider stands at this delivery. */
  mark?: number;
}

export interface DayRow {
  name: string;
  /** The courier's colour, as a CSS value. */
  color: string;
  /** One lane, or two while the plans are compared. */
  lanes: readonly Lane[];
  /** The courier takes the next order. */
  active: boolean;
  /** A dragged order is over this row. */
  target: boolean;
  /** Its name for a screen reader. */
  label: string;
  /** While an order is picked up: what giving it to this courier would change. */
  offer: { text: string; tone: 'good' | 'plain' | 'bad' } | null;
}

export interface DaysProps {
  instance: DispatchInstance;
  rows: readonly DayRow[];
  /** What the rows are, for a screen reader. */
  label: string;
  disabled: boolean;
  /** "64 min" */
  minutes: (minutes: number) => string;
  onPick(courier: number): void;
}

const percent = (part: number): string => `${(100 * part).toFixed(3)}%`;

/** A courier's room: a square per parcel in two layers, filled from the left; what does not fit stands behind it. */
const Crate = memo(function Crate({ capacity, load }: { capacity: number; load: number }) {
  const columns = Math.ceil(Math.max(capacity, load) / 2);
  return (
    <span className="dsp-crate" style={{ gridTemplateColumns: `repeat(${columns}, auto)` }}>
      {Array.from({ length: Math.max(capacity, load) }, (_, i) => (
        <i key={i} data-on={i < load || undefined} data-over={i >= capacity || undefined} />
      ))}
    </span>
  );
});

function Track({ instance, lane, number }: { instance: DispatchInstance; lane: Lane; number: boolean }) {
  const { round, kept = Infinity, mark } = lane;
  const day = instance.close - instance.open;
  const at = (minutes: number): string => percent(Math.min(1.03, share(instance, minutes)));
  const wide = (from: number, to: number): string =>
    percent(Math.max(0, Math.min(1.03 * day, to - instance.open) - Math.min(1.03 * day, from - instance.open)) / day);
  const pieces: React.ReactNode[] = [];
  let from = instance.open;
  round.visits.forEach((visit, i) => {
    const { order, arrive, start, leave, late } = visit;
    const added = i >= kept || undefined;
    pieces.push(
      <i
        key={`d${order}`}
        className="dsp-leg"
        data-added={added}
        style={{ left: at(from), width: wide(from, arrive) }}
      />
    );
    if (start > arrive) {
      pieces.push(
        <i key={`w${order}`} className="dsp-wait" style={{ left: at(arrive), width: wide(arrive, start) }} />
      );
    }
    const promise = promiseOf(instance, order);
    const due = instance.due[order] as number;
    if (number && (late > 0 || promise === 'by' || promise === 'between')) {
      const [left, right] = late > 0 ? [due, start] : [start, due];
      pieces.push(
        <i
          key={`p${order}`}
          className="dsp-due"
          data-lane={i % 3}
          data-late={late > 0 || undefined}
          style={{ left: at(left), width: wide(left, right) }}
        />
      );
    }
    pieces.push(
      <i
        key={`s${order}`}
        className="dsp-stop"
        data-late={late > 0 || undefined}
        data-added={added}
        data-mark={order === mark || undefined}
        style={{ left: at(start), width: wide(start, leave) }}
      >
        {number && <b>{i + 1}</b>}
      </i>
    );
    from = leave;
  });
  if (round.visits.length > 0) {
    pieces.push(
      <i
        key="home"
        className="dsp-leg dsp-home"
        data-added={round.visits.length > kept || undefined}
        style={{ left: at(from), width: wide(from, round.back) }}
      />
    );
  }
  return (
    <span className="dsp-lane" data-own={lane.own || undefined}>
      {pieces}
    </span>
  );
}

export default memo(function Days({ instance, rows, label, disabled, minutes, onPick }: DaysProps) {
  const hours: number[] = [];
  for (let time = Math.ceil(instance.open / 60) * 60; time < instance.close; time += 60) hours.push(time);
  return (
    <div className="dsp-days" role="group" aria-label={label}>
      <div className="dsp-hours" aria-hidden="true">
        {hours.map((time) => (
          <span key={time} style={{ left: percent(share(instance, time)) }}>
            {clock(time)}
          </span>
        ))}
        <span className="dsp-close" style={{ left: '100%' }}>
          {clock(instance.close)}
        </span>
      </div>
      {rows.map((row, courier) => {
        const front = row.lanes[0] as Lane;
        const { round } = front;
        return (
          <button
            key={row.name}
            type="button"
            className="dsp-day"
            aria-pressed={row.active}
            aria-label={row.label}
            disabled={disabled}
            data-courier={courier}
            data-target={row.target || undefined}
            style={{ '--dsp-color': row.color } as CSSProperties}
            onClick={() => onPick(courier)}
          >
            <span className="dsp-who">
              <b>{row.name}</b>
              <Crate capacity={instance.capacity} load={round.load} />
            </span>
            <span className="dsp-track">
              {row.lanes.map((lane, i) => (
                <Track key={i} instance={instance} lane={lane} number={row.lanes.length === 1} />
              ))}
            </span>
            {row.offer ? (
              <span className="dsp-sum dsp-offer" data-tone={row.offer.tone}>
                {row.offer.text}
              </span>
            ) : row.lanes.length > 1 ? (
              <span className="dsp-sum">
                {row.lanes.map((lane, i) => (
                  <b key={i} data-own={lane.own || undefined}>
                    {minutes(lane.round.drive)}
                  </b>
                ))}
              </span>
            ) : (
              <span className="dsp-sum" data-late={round.overtime > 0 || undefined}>
                {round.visits.length > 0 && (
                  <>
                    <b>{minutes(round.drive)}</b>
                    <span className="dsp-back">
                      <svg viewBox="0 0 10 10" aria-hidden="true">
                        <path d="M5 0.5 10 5H8.4V9.5H1.6V5H0Z" />
                      </svg>
                      {clock(round.back)}
                    </span>
                  </>
                )}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
});
