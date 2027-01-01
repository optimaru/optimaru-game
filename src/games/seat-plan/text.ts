// Seat Plan's texts for the shell and for the "about this problem" section of its page. The title, the pitch and the
// textbook name are in the catalog; the words on the board are in words.ts. English and Korean are changed together.
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Tap a room for each team. A thick line means they walk to each other a lot: keep it short.',
    ko: '팀이 들어갈 방을 누르세요. 선이 굵을수록 자주 오가는 사이이니 가까이 앉히세요.',
  },
  polish: {
    en: 'Tap two teams to swap their rooms. Start with the thick lines that are long.',
    ko: '두 팀을 차례로 누르면 방이 바뀝니다. 굵고 긴 선부터 줄여 보세요.',
  },
  measure: { en: 'Walking per day', ko: '하루 이동 거리' },
  about: {
    en: [
      'Teams that meet often should have a short walk between rooms. Assigning rooms to minimize total walking distance is a quadratic assignment problem.',
      'Moving a team closer to one partner can put it farther from three others. Check how a swap affects all the trips each team makes.',
      'For the daily puzzle, optimaru runs three searches of 20,000 swaps each. It keeps the best layout across all three. A separate check tells you if your layout achieves the shortest possible distance.',
      'Adjacent rooms are 10 m apart. Count horizontal and vertical steps only. Each pair of teams counts once.',
    ],
    ko: [
      '자주 만나는 팀끼리 가까이 앉으면 오가는 거리가 줄어듭니다. 전체 이동 거리가 가장 짧도록 팀마다 방을 배정하는 문제를 2차 할당 문제라고 합니다.',
      '한 팀과 가까워지면 다른 세 팀과는 멀어질 수도 있습니다. 방을 바꾸기 전에 두 팀이 하루 동안 오가는 거리가 각각 얼마나 달라지는지 살펴보세요.',
      '오늘의 퍼즐에서 optimaru는 방을 2만 번씩 세 차례 맞바꿔 보고 이동 거리가 가장 짧았던 배치를 고릅니다. 내 배치가 최단 거리인지도 별도로 확인할 수 있습니다.',
      '상하좌우로 이웃한 방 사이는 10m입니다. 대각선으로는 이동할 수 없습니다. 두 팀 사이의 이동량은 한 번만 계산합니다.',
    ],
  },
  next: {
    text: {
      en: 'Schedule the machines to finish all jobs as early as possible.',
      ko: '기계별로 작업 순서를 조정해 전체 작업 시간을 줄여 보세요.',
    },
    label: { en: 'Play Shop Floor', ko: '공장 일정 플레이하기' },
    path: 'shop-floor/',
  },
};
