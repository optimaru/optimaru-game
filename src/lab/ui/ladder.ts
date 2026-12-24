// The scoreboard's order: every answer of the visit and the best known value, best first by the set's own rules.
import { compareOutcomes } from '@/lab';
import type { BestKnown, Comparison, Outcome, Rules } from '@/lab';
import type { Answer } from './session';

export type Rung =
  | { kind: 'best'; place: number; best: BestKnown }
  /** `place` is null for an answer that breaks a rule: it has no rank. `against`: compared with the best known. */
  | { kind: 'answer'; place: number | null; answer: Answer; against: Comparison | null };

/**
 * Equal results share their place, the way a race ranks them. Among equals the best known value comes first, then
 * the older answer. Answers that break a rule follow at the end, the newest first; runs without an answer are left out.
 */
export function ladder(rules: Rules, answers: readonly Answer[], best: BestKnown | null): Rung[] {
  const valid = answers.filter((answer) => answer.valid && answer.outcome !== null);
  const broken = answers.filter((answer) => !answer.valid && answer.outcome !== null);
  const ranked: { outcome: Outcome; order: number; rung: Rung }[] = valid.map((answer) => ({
    outcome: answer.outcome as Outcome,
    order: answer.number,
    rung: { kind: 'answer', place: 0, answer, against: best && againstBest(rules, answer, best) },
  }));
  if (best !== null) ranked.push({ outcome: best, order: -1, rung: { kind: 'best', place: 0, best } });
  ranked.sort((a, b) => rules.compare(a.outcome, b.outcome) || a.order - b.order);
  ranked.forEach((entry, index) => {
    const before = ranked[index - 1];
    const tied = before !== undefined && rules.compare(before.outcome, entry.outcome) === 0;
    entry.rung.place = tied ? before.rung.place : index + 1;
  });
  return [
    ...ranked.map((entry) => entry.rung),
    ...broken
      .sort((a, b) => b.number - a.number)
      .map((answer): Rung => ({ kind: 'answer', place: null, answer, against: null })),
  ];
}

export function againstBest(rules: Rules, answer: Answer, best: BestKnown): Comparison | null {
  return answer.outcome === null ? null : compareOutcomes(rules, { ...answer.outcome, feasible: answer.valid }, best);
}

/** What the simple baseline is worth, for comparing with. Null when it breaks a rule: then it is no measure. */
export function baselineOf(answers: readonly Answer[]): Outcome | null {
  const baseline = answers.find((answer) => answer.source.kind === 'baseline');
  return baseline?.valid ? baseline.outcome : null;
}

/** The best valid answer of a visit (the older one of two equals), or null. */
export function bestAnswer(rules: Rules, answers: readonly Answer[]): Answer | null {
  let best: Answer | null = null;
  for (const answer of answers) {
    if (!answer.valid || answer.outcome === null) continue;
    if (best === null || rules.compare(answer.outcome, best.outcome as Outcome) < 0) best = answer;
  }
  return best;
}

/** What is on the map: the answer the visitor chose, or else what happened last (two answers during a race). */
export function onStage(
  answers: readonly Answer[],
  state: { shown: string | null; recent: readonly string[] }
): Answer[] {
  const find = (id: string): Answer | undefined => answers.find((answer) => answer.id === id);
  const chosen = state.shown === null ? undefined : find(state.shown);
  if (chosen) return [chosen];
  return state.recent.map(find).filter((answer) => answer !== undefined);
}
