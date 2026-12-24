// The words on the board of Whole Works, for the eye and for a screen reader. English and Korean are changed together.
import type { WholeWorksInstance } from './week';

const plural = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? '' : one === 'box' ? 'es' : 's'}`;

export const words = {
  en: {
    days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    departments: ['Line', 'Store', 'Trucks', 'Late'],
    line: ({ runCost, runsPerDay }: WholeWorksInstance) => `${runCost} a run, ${runsPerDay} a day at most`,
    store: ({ stockCost, lateCost }: WholeWorksInstance) =>
      `a box costs ${stockCost} a night early, ${lateCost} a day late`,
    road: ({ tripsPerDay }: WholeWorksInstance) => `price of a trip on the left, ${tripsPerDay} a day at most`,
    region: (region: number) => `Region ${region + 1}`,
    lineTable: 'The line: which colour is made on which day',
    roadTable: 'The trucks: which region is visited on which day',
    run: (day: string, colour: string, due: number, on: boolean, boxes: number) =>
      `${day}, colour ${colour}: ${on ? `made, ${plural(boxes, 'box')}` : 'not made'}${due ? `. Due: ${plural(due, 'box')}` : ''}`,
    trip: (day: string, region: number, on: boolean, orders: string) =>
      `${day}, region ${region + 1}: ${on ? 'truck goes' : 'no truck'}${orders && `. ${orders}`}`,
    order: (colour: string, boxes: number, look: 'open' | 'made' | 'sent' | 'due', daysLate: number) =>
      `${plural(boxes, 'box')} of ${colour} ${
        { open: 'due, not made', made: 'due, no truck', sent: 'delivered', due: 'due, delivered on another day' }[look]
      }${daysLate ? `, ${plural(daysLate, 'day')} late` : ''}`,
    night: (day: string, boxes: number) => `Night after ${day}: ${plural(boxes, 'box')}`,
    runsFull: (day: string, limit: number) => `${day}: the line has time for ${limit} runs. Switch one off first.`,
    tripsFull: (day: string, limit: number) => `${day}: there are trucks for ${limit} trips. Switch one off first.`,
    first: ['Line plans first', 'Trucks plan first'],
    same: 'You and optimaru chose the same week.',
    both: 'optimaru\u2019s week. Green: only optimaru. Dashed: only you.',
    mine: 'Your week.',
    theirs: 'optimaru\u2019s week.',
    kept: 'Your switches stay on. The green ones are optimaru\u2019s.',
    lesson: (first: number, total: string, more: string | null) =>
      `${
        first === 0
          ? 'The line made the best plan for itself and the trucks adapted.'
          : 'The trucks made the best plan for themselves and the line adapted.'
      } Total ${total}, ${more === null ? 'no more than optimaru\u2019s' : `${more} more than optimaru\u2019s`}.`,
  },
  ko: {
    days: ['월', '화', '수', '목', '금'],
    departments: ['생산', '재고', '배송', '지연'],
    line: ({ runCost, runsPerDay }: WholeWorksInstance) => `한 번에 ${runCost}, 하루 ${runsPerDay}번까지`,
    store: ({ stockCost, lateCost }: WholeWorksInstance) =>
      `한 상자가 이르면 하룻밤에 ${stockCost}, 늦으면 하루에 ${lateCost}`,
    road: ({ tripsPerDay }: WholeWorksInstance) => `한 번 가는 비용은 왼쪽 숫자, 하루 ${tripsPerDay}번까지`,
    region: (region: number) => `지역 ${region + 1}`,
    lineTable: '생산: 어떤 색을 무슨 요일에 만드는지',
    roadTable: '배송: 어느 지역에 무슨 요일에 가는지',
    run: (day: string, colour: string, due: number, on: boolean, boxes: number) =>
      `${day}요일, ${colour}색: ${on ? `생산함, ${boxes}상자` : '생산 안 함'}${due ? `. 납기 ${due}상자` : ''}`,
    trip: (day: string, region: number, on: boolean, orders: string) =>
      `${day}요일, 지역 ${region + 1}: ${on ? '트럭이 감' : '트럭 없음'}${orders && `. ${orders}`}`,
    order: (colour: string, boxes: number, look: 'open' | 'made' | 'sent' | 'due', daysLate: number) =>
      `${colour}색 ${boxes}상자 ${
        { open: '납기, 생산 없음', made: '납기, 트럭 없음', sent: '배송', due: '납기, 다른 날 배송' }[look]
      }${daysLate ? `, ${daysLate}일 늦음` : ''}`,
    night: (day: string, boxes: number) => `${day}요일 밤: ${boxes}상자`,
    runsFull: (day: string, limit: number) =>
      `${day}요일에는 생산을 ${limit}번까지 할 수 있습니다. 먼저 하나를 끄세요.`,
    tripsFull: (day: string, limit: number) =>
      `${day}요일에는 트럭이 ${limit}번까지 나갈 수 있습니다. 먼저 하나를 끄세요.`,
    first: ['생산 먼저', '배송 먼저'],
    same: '나와 optimaru의 계획이 같습니다.',
    both: 'optimaru의 한 주입니다. 초록은 optimaru만, 점선은 나만 켠 것입니다.',
    mine: '내 한 주입니다.',
    theirs: 'optimaru의 한 주입니다.',
    kept: '내가 켠 것은 그대로 두고, 초록은 optimaru가 켰습니다.',
    lesson: (first: number, total: string, more: string | null) =>
      `${
        first === 0
          ? '생산이 자기에게 가장 좋은 계획을 먼저 세우고 배송이 맞췄습니다.'
          : '배송이 자기에게 가장 좋은 계획을 먼저 세우고 생산이 맞췄습니다.'
      } 비용은 ${total}, ${more === null ? 'optimaru보다 많지 않습니다' : `optimaru보다 ${more} 많습니다`}.`,
  },
};
