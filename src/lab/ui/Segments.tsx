// A row of choices of which one is on: buttons side by side, as in a game's menu.
import type { ReactNode } from 'react';

export interface SegmentsProps<Value extends string | number> {
  /** What is chosen here, for a screen reader; `caption` shows it as well. */
  label: string;
  caption?: boolean;
  options: readonly { value: Value; text: ReactNode }[];
  value: Value | null;
  onChange(value: Value): void;
  disabled?: boolean;
}

export default function Segments<Value extends string | number>({
  label,
  caption = false,
  options,
  value,
  onChange,
  disabled = false,
}: SegmentsProps<Value>) {
  return (
    <div className="lab-field">
      {caption && (
        <span className="lab-caption" aria-hidden="true">
          {label}
        </span>
      )}
      <div className="lab-segments" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            disabled={disabled}
            onClick={() => onChange(option.value)}
          >
            {option.text}
          </button>
        ))}
      </div>
    </div>
  );
}
