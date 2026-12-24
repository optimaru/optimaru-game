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
      'The paint factory cleans its line every time it changes colour. Making a whole week’s supply at once saves cleaning costs, but storing the paint until delivery costs money.',
      'At the end, compare two more plans. One fixes production first, the other fixes deliveries first. Check which costs go up when the second department has to work around the first.',
      'optimaru plans production and delivery together. It adds or removes production runs and trips, recalculates how to fulfil each order and keeps the cheapest week it finds.',
    ],
    ko: [
      '페인트 공장에서는 색을 바꿀 때마다 생산 라인을 청소합니다. 같은 색을 일주일 치 한꺼번에 만들면 청소비는 줄지만 배송일까지 보관료가 듭니다.',
      '게임이 끝나면 생산 일정을 먼저 짠 경우와 배송 일정을 먼저 짠 경우를 비교할 수 있습니다. 한쪽 일정을 미리 정했을 때 다른 쪽에서 어떤 비용이 늘어나는지 살펴보세요.',
      'optimaru는 생산과 배송 일정을 함께 짭니다. 생산 횟수와 운행 횟수를 늘리거나 줄일 때마다 주문별로 비용이 가장 적게 드는 방법을 다시 계산해 한 주 총비용이 가장 낮았던 일정을 기록합니다.',
    ],
  },
};
