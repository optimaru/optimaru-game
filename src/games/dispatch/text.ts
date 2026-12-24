// Dispatch's texts: what the shell asks for (GameText) and what the board says of its own. The title, the pitch and the
// textbook name are in the catalog. English and Korean are changed together.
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

/** What the board says: names for a screen reader, short signs, and one line about what just happened. */
export const boardText = {
  en: {
    map: (orders: number) => `Map with the depot and ${orders} orders`,
    rows: 'Couriers',
    depot: 'Depot',
    depotNext: 'Depot: go on with the next courier',
    depotOff: 'Depot: take the picked-up order off the plan',
    parcels: (n: number) => (n === 1 ? '1 parcel' : `${n} parcels`),
    waiting: (order: number, what: string, courier: string) => `Order ${order}, ${what}: give it to courier ${courier}`,
    placed: (stop: string, time: string, what: string) => `${stop}, there at ${time}, ${what}: pick it up`,
    lifted: (stop: string) => `${stop}, picked up: put it back`,
    beside: (stop: string) => `${stop}: put the picked-up order beside it`,
    row: (name: string, stops: number, load: number, capacity: number, drive: string, back: string) =>
      stops === 0
        ? `Courier ${name}: no stops yet, room for ${capacity} parcels`
        : `Courier ${name}: ${stops === 1 ? '1 stop' : `${stops} stops`}, ${load} of ${capacity} parcels, ${drive} of driving, back at ${back}`,
    rowOffer: (name: string, change: string | null) =>
      `Courier ${name}: give them the picked-up order, ${change ?? 'which does not fit in'}`,

    arrives: (stop: string, time: string) => `${stop} at ${time}.`,
    inTime: (stop: string, time: string, due: string) => `${stop} at ${time}, promised by ${due}.`,
    waits: (stop: string, time: string, ready: string) => `${stop} at ${time}, waits until ${ready}.`,
    late: (stop: string, time: string, minutes: number) =>
      `${stop} at ${time}, ${minutes} min late. Undo, or move it to another place.`,
    breaks: (stop: string, what: string) => `Now ${stop}, but ${what}.`,
    inside: (what: string) => `${what} As the last stop it would have been too late.`,
    goOn: (name: string, next: string) => `${name} can take none of the orders left. Go on with ${next}.`,
    stuck: (orders: number) =>
      `${orders === 1 ? 'The order left fits' : `The ${orders} orders left fit`} nowhere in time. Move another one to make room.`,
    turn: (name: string) => `Courier ${name}'s turn: tap the orders they should deliver, one after another.`,
    pickedUp: 'Picked up. Tap where it should go: another order, a courier, or the depot to take it off.',
    moved: (stop: string, change: string) => `Now ${stop}: ${change}.`,
    less: (amount: string) => `${amount} less driving`,
    more: (amount: string) => `${amount} more driving`,
    same: 'the same driving time',
    takenOff: 'Off the plan. This order needs a courier again.',

    minutes: (n: number) => `${n} min`,
    off: 'off the plan',
    full: 'full',
    tooLate: 'late',
    unplaced: (orders: number) => (orders === 1 ? '1 order not placed yet' : `${orders} orders not placed yet`),
  },
  ko: {
    map: (orders: number) => `물류센터와 주문 ${orders}건이 있는 지도`,
    rows: '배송 기사',
    depot: '물류센터',
    depotNext: '물류센터: 다음 기사로 넘어가기',
    depotOff: '물류센터: 집어 든 주문을 계획에서 빼기',
    parcels: (n: number) => `짐 ${n}개`,
    waiting: (order: number, what: string, courier: string) => `주문 ${order}, ${what}: 기사 ${courier}에게 주기`,
    placed: (stop: string, time: string, what: string) => `${stop}, ${time} 도착, ${what}: 집어 들기`,
    lifted: (stop: string) => `${stop}, 집어 든 상태: 제자리에 놓기`,
    beside: (stop: string) => `${stop}: 집어 든 주문을 이 옆에 놓기`,
    row: (name: string, stops: number, load: number, capacity: number, drive: string, back: string) =>
      stops === 0
        ? `기사 ${name}: 아직 들를 곳 없음, 짐 ${capacity}개까지`
        : `기사 ${name}: ${stops}곳, 짐 ${capacity}개 중 ${load}개, 운전 ${drive}, ${back} 복귀`,
    rowOffer: (name: string, change: string | null) =>
      `기사 ${name}: 집어 든 주문 주기, ${change ?? '제시간에 넣을 자리 없음'}`,

    arrives: (stop: string, time: string) => `${stop}: ${time} 도착.`,
    inTime: (stop: string, time: string, due: string) => `${stop}: ${time} 도착, 약속은 ${due}까지입니다.`,
    waits: (stop: string, time: string, ready: string) => `${stop}: ${time} 도착, ${ready}까지 기다립니다.`,
    late: (stop: string, time: string, minutes: number) =>
      `${stop}: ${time} 도착, ${minutes}분 늦습니다. 실행 취소하거나 다른 곳으로 옮기세요.`,
    breaks: (stop: string, what: string) => `이제 ${stop}입니다. 그런데 ${what}.`,
    inside: (what: string) => `${what} 마지막에 들르면 늦으므로 중간에 넣었습니다.`,
    goOn: (name: string, next: string) =>
      `남은 주문 가운데 ${name}에게 맡길 수 있는 것이 없습니다. ${next}로 넘어가세요.`,
    stuck: (orders: number) =>
      `남은 주문 ${orders}건은 제시간에 넣을 자리가 없습니다. 다른 주문을 옮겨 자리를 만드세요.`,
    turn: (name: string) => `기사 ${name}의 차례입니다. 배달할 주문을 차례로 누르세요.`,
    pickedUp: '집어 들었습니다. 다른 주문이나 기사를 누르면 그리로 옮기고, 물류센터를 누르면 계획에서 뺍니다.',
    moved: (stop: string, change: string) => `이제 ${stop}: ${change}.`,
    less: (amount: string) => `운전 ${amount} 줄어듦`,
    more: (amount: string) => `운전 ${amount} 늘어남`,
    same: '운전 시간 그대로',
    takenOff: '계획에서 뺐습니다. 다시 기사에게 맡겨야 합니다.',

    minutes: (n: number) => `${n}분`,
    off: '계획에서 빼기',
    full: '만차',
    tooLate: '늦음',
    unplaced: (orders: number) => `아직 배정하지 못한 주문 ${orders}건`,
  },
};
