// What a screen reader hears of the runs: that one began, and how it ended. The hundreds of better answers in between
// are on the page to be read, and are not read out.
import { useState } from 'react';
import type { BestKnown, Outcome, Rules } from '@/lab';
import type { Lang } from '@/i18n';
import { baselineOf } from './ladder';
import { outcomeText, progressText, sourceText, standingOf } from './say';
import type { Answer, SessionState } from './session';
import { isRunning } from './session';
import { words } from './words';

export interface AnnouncerProps {
  lang: Lang;
  rules: Rules;
  best: BestKnown | null;
  state: SessionState;
}

function ending(answer: Answer, { lang, rules, best, state }: AnnouncerProps, baseline: Outcome | null): string {
  const t = words[lang];
  const who = sourceText(answer, lang).title;
  const how = t.ended[answer.state];
  if (answer.outcome === null) return `${who}: ${how}. ${t.noAnswer}`;
  const { text } = standingOf(rules, answer, { best, baseline }, lang);
  const made = progressText(rules, answer, state.answers, lang);
  return [`${who}: ${how}`, outcomeText(rules, answer.outcome, lang), text, made].filter(Boolean).join('. ');
}

export default function Announcer(props: AnnouncerProps) {
  const { lang, state } = props;
  /** The runs that were going on when we last looked, and what was said about it. */
  const [heard, setHeard] = useState<{ going: string; text: string }>({ going: '', text: '' });
  const runs = [state.engineRun, state.codeRun]
    .map((id) => state.answers.find((answer) => answer.id === id))
    .filter((answer) => answer !== undefined);
  const going = runs
    .filter(isRunning)
    .map((answer) => answer.id)
    .join(' ');
  if (going !== heard.going) {
    const before = heard.going.split(' ').filter((id) => id !== '');
    const now = going.split(' ').filter((id) => id !== '');
    const baseline = baselineOf(state.answers);
    const news = [
      ...runs
        .filter((answer) => before.includes(answer.id) && !now.includes(answer.id))
        .map((answer) => ending(answer, props, baseline)),
      ...runs
        .filter((answer) => now.includes(answer.id) && !before.includes(answer.id))
        .map((answer) => words[lang].began(sourceText(answer, lang).title)),
    ];
    setHeard({ going, text: news.join(' ') });
  }
  return (
    <p className="visually-hidden" role="status" data-testid="announcer">
      {heard.text}
    </p>
  );
}
