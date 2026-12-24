// The moment between the end of an attempt and its result card. The card does not pop up over what happened:
// first the board shows it. Behind optimaru, the engine's real new-best answers run over the player's, slowed
// down to a pace a person can follow; after a tie or a win the answer is drawn once in optimaru's green. Then
// the card. With reduced motion, or for a result of an earlier visit, the card is there at once.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { planReplay } from '@/lib/replay';
import type { PlayResult } from '@/lib/result';
import type { Better } from '@/lib/scoring';
import { atLeastAsGood } from '@/lib/scoring';
import type { ParFrame } from '@/lib/session';
import { prefersCalm } from './hooks';

/** How long the first picture stays: the route map traces a route in a second, and then a breath. */
const FIRST_MS = 1500;

export interface Reveal {
  /** 'play' until the attempt is over, 'opening' while the board shows what happened, then 'settled'. */
  stage: 'play' | 'opening' | 'settled';
  /** The engine's answer on the board during a replay; null when the board shows its final one. */
  frame: ParFrame<unknown> | null;
  /** Whether there is more than one answer to step through. */
  canReplay: boolean;
  /** Runs the replay again. */
  replay(): void;
  /** Ends the replay, or the opening, now. */
  skip(): void;
}

export function useReveal(
  result: PlayResult | null,
  frames: readonly ParFrame<unknown>[] | null,
  better: Better
): Reveal {
  const plan = useMemo(() => planReplay(frames ? frames.length : 0), [frames]);
  const canReplay = plan.frames.length > 1;
  // The result whose opening is over. One that is there from the start was opened in an earlier visit.
  const [opened, setOpened] = useState(result);
  const [at, setAt] = useState<number | null>(null);

  const opening = result !== null && result !== opened && result.outcome !== 'solo' && !prefersCalm();
  // Worked out while rendering, so the first picture after the last move is already the first frame.
  const equal =
    result !== null && result.value !== null && result.par !== null && atLeastAsGood(result.value, result.par, better);
  const replays = opening && canReplay && !equal;
  const position = replays ? (at ?? 0) : at;

  const skip = useCallback(() => {
    setAt(null);
    setOpened(result);
  }, [result]);

  useEffect(() => {
    if (position === null && !opening) return;
    const last = position === null || position + 1 >= plan.frames.length;
    const hold = position === null || position === 0 ? FIRST_MS : plan.holdMs;
    const timer = setTimeout(() => (last ? skip() : setAt(position + 1)), hold);
    return () => clearTimeout(timer);
  }, [position, opening, plan, skip]);

  const index = position === null ? undefined : plan.frames[position];
  return {
    stage: result === null ? 'play' : opening ? 'opening' : 'settled',
    frame: (index === undefined ? null : frames?.[index]) ?? null,
    canReplay,
    replay: useCallback(() => setAt(0), []),
    skip,
  };
}
