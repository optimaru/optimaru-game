// What a run needs to know, the same for the engine and for a program: how long, which seed, from which answer.
import { useId } from 'react';
import type { Rules } from '@/lab';
import type { Lang } from '@/i18n';
import { answerLine, limitText } from './say';
import Segments from './Segments';
import type { Answer } from './session';
import { words } from './words';

export const TIMES = [1_000, 10_000, 60_000, 300_000] as const;

export interface RunSettings {
  limitMs: number;
  /** As it stands in the field: it can be empty while it is being typed. */
  seed: string;
}

/** The largest seed: the engine counts further up from it, solve by solve. */
const MOST = 999_999;

export function seedOf(settings: RunSettings): number {
  const value = Number.parseInt(settings.seed, 10);
  return Number.isInteger(value) && value >= 0 ? Math.min(value, MOST) : 0;
}

export interface RunFieldsProps {
  lang: Lang;
  rules: Rules | null;
  settings: RunSettings;
  onSettings: (settings: RunSettings) => void;
  answers: readonly Answer[];
  start: string | null;
  onStart: (id: string | null) => void;
  /** What a run starts from when no answer is chosen. */
  nothing: string;
  disabled: boolean;
}

export default function RunFields(props: RunFieldsProps) {
  const { lang, rules, settings, onSettings, answers, start, onStart, nothing, disabled } = props;
  const t = words[lang];
  const id = useId();
  const choices = answers.filter((answer) => answer.routes !== null && answer.outcome !== null);
  return (
    <div className="lab-fields">
      <Segments
        label={t.time}
        caption
        options={TIMES.map((ms) => ({ value: ms, text: limitText(ms, lang) }))}
        value={settings.limitMs}
        onChange={(limitMs) => onSettings({ ...settings, limitMs })}
        disabled={disabled}
      />
      <div className="lab-field">
        <label className="lab-caption" htmlFor={`${id}-seed`}>
          {t.seed}
        </label>
        <input
          id={`${id}-seed`}
          className="lab-input lab-seed"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          title={t.seedHint}
          value={settings.seed}
          disabled={disabled}
          onChange={(event) => onSettings({ ...settings, seed: event.target.value.replace(/\D/g, '') })}
        />
      </div>
      <div className="lab-field lab-field--wide">
        <label className="lab-caption" htmlFor={`${id}-start`}>
          {t.start}
        </label>
        <select
          id={`${id}-start`}
          className="lab-select"
          value={start ?? ''}
          disabled={disabled}
          onChange={(event) => onStart(event.target.value === '' ? null : event.target.value)}
        >
          <option value="">{nothing}</option>
          {rules &&
            choices.map((answer) => (
              <option key={answer.id} value={answer.id}>
                {answerLine(rules, answer, lang)}
              </option>
            ))}
        </select>
      </div>
    </div>
  );
}
