// Whole Works' words for the shell and for the "about this problem" section of its page. The board keeps its own.
// English and Korean are changed together.
import type { Text } from '@/i18n';
import type { GameText } from '@/lib/game';

/** The days of the week, Monday first. */
export const dayNames: readonly Text[] = [
  { en: 'Monday', ko: '월요일' },
  { en: 'Tuesday', ko: '화요일' },
  { en: 'Wednesday', ko: '수요일' },
  { en: 'Thursday', ko: '목요일' },
  { en: 'Friday', ko: '금요일' },
  { en: 'Saturday', ko: '토요일' },
  { en: 'Sunday', ko: '일요일' },
];

/** The rule a day breaks with `over` runs, or trips, above its `limit`. */
export function tooManyRuns(day: number, over: number, limit: number): Text {
  const name = dayNames[day] as Text;
  return {
    en: `${name.en}: ${over + limit} runs, and the line has time for ${limit}`,
    ko: `${name.ko}에 생산이 ${over + limit}번입니다. 하루 ${limit}번까지 할 수 있습니다`,
  };
}

export function tooManyTrips(day: number, over: number, limit: number): Text {
  const name = dayNames[day] as Text;
  return {
    en: `${name.en}: ${over + limit} trips, and there are trucks for ${limit}`,
    ko: `${name.ko}에 배송이 ${over + limit}번입니다. 하루 ${limit}번까지 나갈 수 있습니다`,
  };
}

export const text: GameText = {
  build: {
    en: 'Choose the days each colour is made and the days a truck goes to each region.',
    ko: '색마다 만드는 날을, 지역마다 트럭이 가는 날을 정하세요.',
  },
  polish: {
    en: 'An extra run or trip can pay for itself. Watch the cost of the whole week.',
    ko: '한 번 더 만들거나 보내는 편이 쌀 때도 있습니다. 한 주 전체의 비용을 보세요.',
  },
  measure: { en: 'Cost of the week', ko: '한 주 비용' },
  about: {
    en: [
      'A paint works has one line, one store and a few trucks. The line would like to make each colour once and make a lot of it, because every change of colour means a cleaning. The trucks would like to go to each region once and go full. The store would like to be empty, and the customers want their paint on the day they asked for it. Each of these wishes is reasonable, and the orders tie them together. Planning production and delivery in one piece is known as integrated production and distribution planning.',
      'The two other weeks shown at the end are those of departments that plan one after the other. The first one plans as well as anybody can by its own books, late deliveries included, and the second then makes the best of what is left. Each does its own job without a mistake, and the week still costs more than it has to. This company is made up, and its boards are chosen so that the difference is easy to see. In a published comparison of 15 studies, planning the two together saved 11% of the cost on average.',
      'optimaru plans the week as a whole. It switches runs and trips on and off by the thousand, lets the orders find their cheapest way each time, and keeps the best week it has seen. It gives no proof that there is no better one, which is why this page says "optimaru\'s answer".',
    ],
    ko: [
      '페인트 공장에 생산 라인 하나, 창고 하나, 트럭 몇 대가 있습니다. 라인은 한 가지 색을 한 번에 몰아서 만들고 싶어 합니다. 색을 바꿀 때마다 라인을 청소해야 하기 때문입니다. 트럭은 지역마다 한 번만, 가득 싣고 가고 싶어 합니다. 창고는 비어 있을수록 좋고, 고객은 원하는 날에 페인트를 받고 싶어 합니다. 하나하나 당연한 바람이지만 주문이 이 모두를 하나로 묶어 놓습니다. 생산과 배송을 한꺼번에 계획하는 이 문제를 통합 생산·배송 계획이라고 합니다.',
      '마지막에 함께 보여 드리는 다른 두 계획은 부서가 차례로 세운 것입니다. 먼저 계획하는 부서는 납기 지연까지 포함한 자기 비용을 더 줄일 수 없을 만큼 줄이고, 다음 부서는 남은 조건에서 최선을 다합니다. 어느 부서도 실수하지 않았는데 한 주 비용은 필요한 것보다 많이 듭니다. 이 회사는 지어낸 것이며, 차이가 잘 보이는 문제를 골라 냈습니다. 연구 15편을 비교한 논문에서는 두 계획을 함께 세웠을 때 비용이 평균 11% 줄었습니다.',
      'optimaru는 한 주를 통째로 계획합니다. 생산과 배송을 수천 번 켜고 끄면서 그때마다 주문이 가장 싼 길을 찾게 하고, 지금까지 본 가장 좋은 계획을 기억합니다. 더 나은 계획이 없다는 증명은 하지 않습니다. 그래서 이 페이지는 "optimaru의 답"이라고 부릅니다.',
    ],
  },
};
