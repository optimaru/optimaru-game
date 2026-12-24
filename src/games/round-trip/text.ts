// Round Trip's texts for the shell and for the "about this problem" section of its page. The title, the
// pitch and the textbook name are in the catalog. English and Korean are changed together.
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Tap the stops in order, or slide through them. The loop closes itself at the last one.',
    ko: '들를 순서대로 지점을 누르거나 선을 그어 이으세요. 마지막 지점까지 이으면 경로가 출발점으로 돌아옵니다.',
  },
  polish: {
    en: 'Where legs cross, tap the mark to uncross them. Or drag a stop onto another part of the loop.',
    ko: '경로가 꼬인 곳은 표시를 누르면 풀립니다. 지점을 끌어 경로의 다른 구간에 놓을 수도 있습니다.',
  },
  measure: { en: 'Loop length', ko: '경로 길이' },
  about: {
    en: [
      'A courier has to visit every stop once and return to the depot. Finding the shortest such loop is the travelling salesman problem.',
      'The daily puzzle has 18 stops. If you keep picking the nearest one, you may end up far from home. Look for a way back while you still have a few stops to choose from.',
      'Look for two segments that cross. Reversing the stops between them can shorten both legs together. optimaru tries this too, along with moving individual stops and reinserting groups of stops. It keeps the shortest loop it finds.',
      'The map spans 100 km. Both scores use straight-line distances rounded down to the nearest 0.1 km.',
    ],
    ko: [
      '모든 배송지를 한 번씩 들른 뒤 물류센터로 돌아오려면 어떤 순서로 가야 가장 짧을까요? 이를 외판원 문제라고 합니다.',
      '오늘의 퍼즐에는 방문할 곳이 18곳 있습니다. 가까운 곳부터 들르다 보면 마지막 지점에서 출발점까지 한참을 돌아가야 할 수 있습니다. 몇 곳이 남았을 때 돌아올 길도 함께 살펴보세요.',
      '경로가 교차하는 곳을 찾아보세요. 두 구간 사이의 방문 순서를 뒤집으면 전체 거리가 줄어들 수 있습니다. optimaru도 이 방법을 씁니다. 한 곳만 옮기거나 여러 곳을 뺐다가 다시 넣어 보면서 가장 짧았던 경로를 기록합니다.',
      '지도 너비는 100km입니다. 두 경로 모두 구간별 직선거리에서 0.1km 미만을 버린 뒤 합산합니다.',
    ],
  },
  next: {
    text: {
      en: 'Assign deliveries to several couriers and meet each deadline.',
      ko: '여러 기사에게 주문을 나눠 맡기고 배달 시간을 지켜 보세요.',
    },
    label: { en: 'Play Dispatch', ko: '배차 플레이하기' },
    path: 'dispatch/',
  },
};
