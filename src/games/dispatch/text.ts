// Dispatch's texts for the shell and for the "about this problem" section of its page. The title, the pitch and the
// textbook name are in the catalog; the words on the board are in words.ts. English and Korean are changed together.
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Tap the orders courier A should deliver, one after another. Then tap B and go on. Nobody may be late.',
    ko: '기사 A가 배달할 주문을 차례로 누르세요. 그다음 B를 누르고 이어 가세요. 한 건도 늦으면 안 됩니다.',
  },
  polish: {
    en: 'Tap an order to pick it up, then tap where it should go: beside another order, or to a courier.',
    ko: '주문을 눌러 집어 든 다음 옮길 곳을 누르세요. 다른 주문 옆에 놓거나 다른 기사에게 줄 수 있습니다.',
  },
  measure: { en: 'Driving time', ko: '운전 시간' },
  about: {
    en: [
      'Each customer expects a delivery within a specific time slot. Choosing a courier and a visiting order for every delivery is a vehicle routing problem with time windows.',
      'An extra stop at 9:30 can delay every delivery that follows. Try assigning the orders with the tightest deadlines first, then fit the flexible ones in between.',
      'optimaru starts with the orders that have the fewest options. It tries moving orders between couriers and swapping parts of their routes. An on-time plan always beats a shorter one with a late delivery.',
      'All couriers travel at the same speed. The game calculates driving time from straight-line distance, rounds up to whole minutes and adds five minutes per delivery.',
    ],
    ko: [
      '고객마다 배송을 받을 수 있는 시간이 다릅니다. 그 시간에 맞춰 주문별로 담당 기사와 방문 순서를 정하는 일을 시간 제약이 있는 차량 경로 문제라고 합니다.',
      '9시 반에 한 곳만 더 들러도 이후 배송이 줄줄이 늦어질 수 있습니다. 시간이 빠듯한 주문부터 배정하고 여유 있는 주문은 그 사이에 넣어 보세요.',
      'optimaru는 배정할 수 있는 자리가 가장 적은 주문부터 처리합니다. 그다음 담당 기사를 바꾸거나 두 기사의 경로를 일부 맞바꿉니다. 한 건이라도 늦으면 운전 시간이 더 짧아도 모든 주문을 제때 배달한 쪽이 이깁니다.',
      '모든 기사의 이동 속도는 같습니다. 구간별 직선거리로 운전 시간을 계산해 분 단위로 올립니다. 짐을 전달하는 데는 한 곳당 5분이 걸립니다.',
    ],
  },
  next: {
    text: {
      en: 'Test the optimaru AI or your own code on larger public routing problems in the Lab.',
      ko: '실험실에서 더 큰 규모의 공개 배차 문제를 optimaru AI나 직접 작성한 코드로 풀어 보세요.',
    },
    label: { en: 'Open the Lab', ko: '실험실 열기' },
    path: 'lab/',
    // The Lab opens the board that was just played: src/lab/ui/address.ts reads this, readBoardData (model.ts) makes it.
    query: ({ level, seed }) => `?${new URLSearchParams({ board: `${level}:${seed}` })}`,
  },
};
