// Pick Sides' texts for the shell and for the "about this problem" section of its page. The title, the pitch and the
// textbook name are in the catalog; the words on the board are in words.ts. English and Korean are changed together.
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import type { GameText } from '@/lib/game';

/** The number of the game, with its unit. */
export function points(value: number, lang: Lang): string {
  const count = formatNumber(lang, value);
  if (lang === 'ko') return `${count}점`;
  return value === 1 ? `${count} point` : `${count} points`;
}

export const text: GameText = {
  build: {
    en: 'Tap left or right to pick a team for the marked person. Rivals on different teams score.',
    ko: '왼쪽이나 오른쪽을 눌러 표시된 사람의 팀을 정하세요. 라이벌이 서로 다른 팀이면 점수를 얻습니다.',
  },
  polish: {
    en: 'Tap anyone to switch their team. Red arcs are rivals on the same team, and what that costs.',
    ko: '아무나 누르면 팀이 바뀝니다. 빨간 곡선은 같은 팀에 있는 라이벌이고, 숫자는 그 때문에 잃는 점수입니다.',
  },
  measure: { en: 'Rivalries kept apart', ko: '갈라놓은 라이벌' },
  about: {
    en: [
      'Each rivalry earns points when the two players are on opposite teams. In graph theory, the split with the highest total is a maximum cut.',
      'If every single move loses points, try swapping two rivals on opposite teams. They stay apart, and you may separate other pairs too.',
      'optimaru tries both moves and sometimes accepts a temporary loss. It saves the best split it finds. The game checks all possible splits separately to see whether you reached the maximum.',
    ],
    ko: [
      '라이벌 두 명을 서로 다른 팀에 배정하면 점수를 얻습니다. 이렇게 팀을 나눠 총점을 최대화하는 문제를 그래프 이론에서는 최대 컷 문제라고 합니다.',
      '누구를 옮겨도 점수가 떨어진다면 서로 다른 팀에 있는 라이벌 둘을 맞바꿔 보세요. 두 사람은 계속 다른 팀에 남고, 같은 팀에 있던 다른 라이벌까지 갈라놓을 수 있습니다.',
      'optimaru도 한 명을 옮기거나 두 명을 맞바꿉니다. 가끔은 점수가 떨어져도 계속 진행하면서 최고점을 기록합니다. 게임이 끝나면 가능한 모든 조합을 따로 확인해 최고점에 도달했는지 알려 줍니다.',
    ],
  },
  next: {
    text: {
      en: 'Assign rooms so teams that work together have less walking to do.',
      ko: '함께 일하는 팀끼리 가까운 방에 배치해 보세요.',
    },
    label: { en: 'Play Seat Plan', ko: '자리 배치 플레이하기' },
    path: 'seat-plan/',
  },
};
