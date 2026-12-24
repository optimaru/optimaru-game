// Gangnam Run's texts for the shell and for the "about this problem" section of its page. The title, the pitch and the
// textbook name are in the catalog. English and Korean are changed together.
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Tap the stops in order, or slide through them. The time under the map is the whole drive, back to the start.',
    ko: '들를 순서대로 지점을 누르거나 선을 그어 이으세요. 표시되는 시간은 출발점으로 돌아오는 길까지 더한 값입니다.',
  },
  polish: {
    en: 'Drag a stop onto another part of the loop, or tap it and then the stop it should go next to.',
    ko: '지점을 끌어 경로의 다른 구간에 놓거나, 지점을 누른 다음 옆에 놓을 지점을 누르세요.',
  },
  measure: { en: 'Driving time', ko: '운전 시간' },
  about: {
    en: [
      'In Gangnam, the next stop might be just across the street. If you can only turn left at the next intersection, getting there could take several minutes.',
      'The car must pull up on the correct side of the road. One-way streets and turn restrictions can make the return trip longer. Try reversing the loop. This is the asymmetric travelling salesman problem.',
      'OSRM runs in your browser and estimates travel times from OpenStreetMap road data. It accounts for speed limits and turns but omits traffic and most waits at lights.',
      'OSRM calculates the time between each pair of stops in seconds. optimaru uses those same times to try different visiting orders. A faster route may still exist.',
    ],
    ko: [
      '길 건너편이 다음 목적지라도 다음 교차로까지 가야 좌회전할 수 있다면 몇 분이 더 걸릴 수 있습니다.',
      '차는 목적지가 있는 쪽에 정차해야 합니다. 일방통행이나 회전 제한 때문에 갈 때와 올 때 걸리는 시간이 다릅니다. 같은 경로를 반대 방향으로도 돌아보세요. 이런 문제를 비대칭 외판원 문제라고 합니다.',
      '브라우저에서 OSRM이 OpenStreetMap 도로 데이터를 바탕으로 예상 시간을 계산합니다. 제한 속도와 회전은 반영하지만 교통 체증과 대부분의 신호 대기 시간은 제외합니다.',
      'OSRM이 지점 사이의 이동 시간을 초 단위로 계산하면 optimaru가 그 값을 바탕으로 방문 순서를 바꿔 봅니다. 엔진이 찾은 경로보다 더 빠른 길이 있을 수도 있습니다.',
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
