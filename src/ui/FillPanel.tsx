// "Optimize from here" while it is open (src/lib/fill.ts). It stands where the hint and the tools are: what came out, in
// a sentence, and the ways on. For a finished answer there is a strip as well, which is two things in one: a slider that
// says how many of the player's decisions stay, and a bar for each of them that says what it cost.
import { useEffect, useRef } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import type { Lang } from '@/i18n';
import type { Fill } from '@/lib/fill';
import { bestKeeping, costliest, costs, isSettled } from '@/lib/fill';
import { formatCount } from '@/lib/format';
import type { Better } from '@/lib/scoring';
import { shellText } from './shellText';
import './fill-panel.css';

export interface FillPanelProps {
  lang: Lang;
  fill: Fill<unknown>;
  better: Better;
  /** The game's number as text: model.format bound to the language. */
  format: (value: number) => string;
  /** The attempt is over: this is only a look back, and there is nothing to take. */
  over: boolean;
  onKeep: (k: number) => void;
  onBack: () => void;
  onTake: () => void;
}

export default function FillPanel({ lang, fill, better, format, over, onKeep, onBack, onTake }: FillPanelProps) {
  const t = shellText[lang];
  const { count, keep, finished, failed } = fill;
  const settled = isSettled(fill, keep, better);
  const found = settled ? bestKeeping(fill, keep, better) : null;

  // The focus comes in with it, to the one thing to do here. A pointer notices nothing.
  const first = useRef<HTMLElement | null>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);

  const buttons = (
    <div className="gs-tools fill-ways">
      <button
        type="button"
        className={over ? 'btn btn--ghost gs-main' : 'btn gs-main'}
        onClick={onBack}
        ref={(button) => {
          if (!finished) first.current = button;
        }}
        data-testid="fill-back"
      >
        {over ? t.fillClose : t.fillBack}
      </button>
      {!over && (
        <button
          type="button"
          className="btn btn--ghost gs-main"
          onClick={onTake}
          // With every decision kept, a finished answer is the player's own.
          disabled={found === null || (finished && keep === count)}
          data-testid="fill-take"
        >
          {t.fillTake}
        </button>
      )}
    </div>
  );

  if (!finished) {
    return (
      <>
        <p className="gs-hint" role="status" data-testid="fill-said">
          {failed
            ? t.fillFailed
            : !settled
              ? t.fillSolving
              : found
                ? t.fillRest(formatCount(keep, lang), format(found.value))
                : t.fillNoWay}
        </p>
        {buttons}
      </>
    );
  }

  const cost = (amount: number): string => `${better === 'lower' ? '+' : '\u2212'}${format(amount)}`;
  const list = costs(fill, better);
  const most = costliest(list);
  const top = Math.max(1, ...list.map((one) => one ?? 0));
  const value = found ? format(found.value) : '\u2026';
  const says =
    keep === count
      ? t.fillAll(formatCount(count, lang), value)
      : keep === 0
        ? t.fillNone(value)
        : t.fillFirst(formatCount(keep, lang), formatCount(count, lang), value);
  const here = keep > 0 ? list[keep - 1] : null;

  const pick = (event: PointerEvent<HTMLDivElement>): void => {
    const box = event.currentTarget.querySelector('.fill-bars')?.getBoundingClientRect();
    if (box) onKeep(Math.round(((event.clientX - box.left) / box.width) * count));
  };

  return (
    <div className="fill" role="group" aria-label={t.ask}>
      <p className="fill-says" aria-hidden="true">
        {says}
      </p>
      <div
        className="fill-strip"
        style={{ '--fill-at': keep / count } as CSSProperties}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          pick(event);
          try {
            event.currentTarget.setPointerCapture(event.pointerId);
          } catch {
            // The pointer is already gone: it was a tap, and that has been seen to.
          }
        }}
        // The slider keeps the focus: after a click the arrow keys go on from there.
        onMouseDown={(event) => event.preventDefault()}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event);
        }}
      >
        <input
          type="range"
          className="fill-range"
          min={0}
          max={count}
          step={1}
          value={keep}
          onChange={(event) => onKeep(event.currentTarget.valueAsNumber)}
          aria-label={t.fillSlider}
          aria-valuetext={here ? `${says}. ${t.fillCost(formatCount(keep, lang), cost(here))}` : says}
          ref={(input) => {
            first.current = input;
          }}
          data-testid="fill-range"
        />
        <div className="fill-bars" aria-hidden="true">
          {list.map((one, i) => (
            <span
              key={i}
              className="fill-bar"
              data-state={one === null ? 'open' : one === 0 ? 'none' : 'cost'}
              data-most={(most !== null && most.decision === i + 1) || undefined}
            >
              <i style={{ height: `${(100 * (one ?? 0)) / top}%` }}>
                {most !== null && most.decision === i + 1 && <b className="num">{i + 1}</b>}
              </i>
            </span>
          ))}
          <span className="fill-grip" />
        </div>
      </div>
      <p className="fill-line" role="status" data-testid="fill-line">
        {failed
          ? t.fillFailed
          : most
            ? t.fillCostliest(formatCount(most.decision, lang), cost(most.cost))
            : list.includes(null)
              ? t.fillCosts
              : t.fillNoCost}
      </p>
      {buttons}
    </div>
  );
}
