// A small mark on a game's card on the home page: how today's puzzle of that game went on this device
// (nothing when it has not been played). Mounted with client:idle. The props are a contract with the home page.
import type { GameId } from '@/games/catalog';
import type { Lang } from '@/i18n';
import type { Rank } from '@/lib/scoring';
import { formatGap, rankName } from '@/lib/scoring';
import { finished, dayRecord } from '@/lib/storage';
import { today, useStoreData } from './hooks';
import Ranks from './Ranks';
import './today-badge.css';

export interface TodayBadgeProps {
  lang: Lang;
  game: GameId;
}

const t = {
  en: { today: "Today's puzzle:", done: 'Played', joint: 'Done with optimaru', seen: 'Answer seen' },
  ko: { today: '오늘의 퍼즐:', done: '플레이함', joint: 'optimaru와 함께', seen: '답 확인함' },
};

export default function TodayBadge({ lang, game }: TodayBadgeProps) {
  const words = t[lang];
  // Empty on the server and in the first render, so the page hydrates cleanly; then what this device remembers.
  const data = useStoreData();
  const result = dayRecord(data, game, today())?.result;
  if (!result) return null;
  const { rank, gap, outcome } = result;
  if (rank === 0 || gap === null) {
    const how = outcome === 'joint' ? words.joint : finished(result) ? words.done : words.seen;
    return <span className="tag today-badge">{how}</span>;
  }
  return (
    <span className="tag today-badge">
      <span className="visually-hidden">{words.today}</span>
      <Ranks rank={rank as Rank} />
      <span className="num">{formatGap(gap, lang)}</span>
      <span className="visually-hidden">
        {rankName(
          { rank: rank as Rank, outcome: outcome === 'beat' ? 'beat' : outcome === 'tie' ? 'tie' : 'behind' },
          lang
        )}
      </span>
    </span>
  );
}
