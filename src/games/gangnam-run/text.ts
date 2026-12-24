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
      'Round Trip measures straight lines. A driver has streets: some run one way only, some turns are not allowed, a river has few bridges, and a wide road has two sides. On this board every leg is a real way through Gangnam in Seoul, and the time is what a car needs for it.',
      'Going there and coming back are different drives here, often by minutes. The car leaves and arrives on the side of the road the place is on, as a delivery van has to when nobody can cross ten lanes with a parcel. A stop across the street can mean going around the block, so the loop that looks shortest on the map is usually not the fastest one, and the same loop driven the other way round has another time. Textbooks call this the asymmetric travelling salesman problem.',
      'The times and the ways come from OSRM, an open-source route planner, which runs here in your browser on the roads of OpenStreetMap: no server is asked and nothing about your game leaves your device. OSRM works with the kind of road, its speed limit and its turns. It knows no traffic jams and waits at few traffic lights, so a real drive through Gangnam takes longer.',
      "OSRM only says how long each drive between two stops takes. Which order is best is the engine's question. It is given that table of whole seconds, the same one your loop is measured with, and changes a first loop in small steps, as in Round Trip. Its answer is usually the fastest loop there is, but it gives no proof of that.",
    ],
    ko: [
      '한 바퀴에서는 거리를 직선으로 쟀습니다. 실제 운전자는 도로로 다닙니다. 한쪽으로만 갈 수 있는 길이 있고, 할 수 없는 회전이 있고, 강에는 다리가 몇 개뿐이고, 넓은 길에는 양쪽이 있습니다. 이 문제의 모든 구간은 서울 강남의 실제 도로를 따라가며, 시간은 차로 그 길을 가는 데 걸리는 시간입니다.',
      '여기서는 가는 길과 오는 길이 다르고, 몇 분씩 차이 나는 일도 많습니다. 차는 그 장소가 있는 쪽 차선에서 출발하고 그쪽 차선에 도착합니다. 짐을 들고 왕복 10차로를 건널 수 없는 배송 차량과 같습니다. 바로 길 건너편이어도 한 블록을 돌아가야 할 수 있습니다. 그래서 지도에서 가장 짧아 보이는 경로가 가장 빠른 경로는 아닐 때가 많고, 같은 경로도 반대로 돌면 시간이 달라집니다. 교과서에서는 이를 비대칭 외판원 문제라고 부릅니다.',
      '시간과 길은 오픈소스 경로 엔진인 OSRM이 계산합니다. OSRM은 OpenStreetMap의 도로 위에서 지금 이 브라우저 안에서 돌아갑니다. 서버에 묻지 않으며, 게임 내용은 기기 밖으로 나가지 않습니다. OSRM은 도로의 종류와 제한 속도, 회전을 따집니다. 교통 정체는 모르고 신호 대기도 조금만 반영하므로, 실제로 강남을 운전하면 더 오래 걸립니다.',
      'OSRM은 두 지점 사이가 얼마나 걸리는지만 알려 줍니다. 어떤 순서가 좋은지 찾는 일은 optimaru 엔진이 합니다. 엔진은 초 단위 정수로 된 이 시간표를 받는데, 여러분의 경로를 잴 때 쓰는 표와 똑같습니다. 그리고 한 바퀴에서처럼 첫 경로를 조금씩 바꿔 갑니다. 엔진의 답은 대개 가장 빠른 경로이지만, 엔진이 그 사실을 증명해 주지는 않습니다.',
    ],
  },
  next: {
    text: {
      en: 'Next step up: several couriers, and every order has its time.',
      ko: '다음 단계에서는 기사가 여러 명이고, 주문마다 정해진 시간이 있습니다.',
    },
    label: { en: 'Play Dispatch', ko: '배차 플레이하기' },
    path: 'dispatch/',
  },
};
