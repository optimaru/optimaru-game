// The five squares of a rank. They never stand alone: the rank's words (rankName in src/lib/scoring.ts)
// or a gap go beside them, and `label` names the squares for a screen reader where no words follow.
import type { CSSProperties } from 'react';
import type { Rank } from '@/lib/scoring';
import './ranks.css';

export interface RanksProps {
  rank: Rank | 0;
  /** Read out in place of the squares. Leave it out when the words beside them say the same. */
  label?: string;
  /** The result card's: larger, and filled one after another when they appear. */
  large?: boolean;
}

export default function Ranks({ rank, label, large = false }: RanksProps) {
  return (
    <span
      className={large ? 'ranks ranks--large' : 'ranks'}
      data-rank={rank}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {[1, 2, 3, 4, 5].map((place) => (
        <span
          key={place}
          className={place <= rank ? 'ranks-on' : 'ranks-off'}
          style={{ '--ranks-place': place } as CSSProperties}
        />
      ))}
    </span>
  );
}
