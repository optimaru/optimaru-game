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
      'A supermarket brings groceries to the door, a technician comes between ten and twelve, a lab collects samples before its machines start. Behind each of them somebody has a few vehicles, a list of addresses and promises to keep: who drives where, and in which order? This is vehicle routing with time windows, one of the most studied problems in planning.',
      'Two questions hide in it, and each needs the answer to the other: which orders belong together, and in which order to deliver them. Time ties them up further, because one more stop at half past nine moves every arrival after it. The twelve orders of a daily board can be given to three couriers in about 7,500,000,000 ways, and nearly all of them break a promise. Going to the nearest door that can still be reached in time usually leaves somebody without a delivery.',
      'optimaru starts with the orders that leave it the least choice and puts each where it adds the least driving. Then it changes the plan in small steps: it moves an order to another courier, swaps two, trades the ends of two routes, or takes a few orders out and puts them back where they fit better. You polish with the first of these moves. A plan that keeps every promise always counts for more than a shorter one that breaks one. On boards of this size it nearly always finds the shortest plan there is, but it gives no proof of that, so this page says "optimaru\'s answer".',
      'Here a drive is a straight line, rounded up to whole minutes, every delivery takes five, and all couriers are alike. The engine is given exactly the same numbers. Its vehicle routing use case adds what real days have: road times, breaks, several depots, pickups on the way, and orders that may stay behind when the day is too short.',
    ],
    ko: [
      '마트는 장 본 물건을 집 앞까지 가져다주고, 수리 기사는 10시에서 12시 사이에 방문하고, 검사 기관은 장비를 돌리기 전에 검체를 모아야 합니다. 그 뒤에는 차량 몇 대와 주소 목록, 지켜야 할 약속을 앞에 둔 사람이 있습니다. 누가 어디로, 어떤 순서로 가야 할까요? 이것이 계획 분야에서 가장 많이 연구된 문제 가운데 하나인 시간 제약이 있는 차량 경로 문제입니다.',
      '이 문제에는 서로의 답이 있어야 풀리는 두 질문이 들어 있습니다. 어떤 주문을 한 기사에게 묶을지, 그리고 어떤 순서로 배달할지입니다. 시간은 둘을 더 단단히 묶습니다. 9시 반에 한 곳을 더 들르면 그 뒤의 도착 시각이 모두 밀리기 때문입니다. 오늘의 문제에 나오는 주문 12건을 기사 3명에게 나누어 주는 방법은 약 7,500,000,000가지이고, 거의 모두 어딘가에서 약속을 어깁니다. 제시간에 닿을 수 있는 가장 가까운 곳으로만 가다 보면 대개 배달하지 못하는 주문이 남습니다.',
      'optimaru는 선택의 여지가 가장 적은 주문부터, 운전이 가장 적게 늘어나는 자리에 넣습니다. 그런 다음 계획을 조금씩 바꿉니다. 주문을 다른 기사에게 옮기고, 두 주문을 맞바꾸고, 두 경로의 뒷부분을 서로 바꾸고, 주문 몇 건을 빼냈다가 더 알맞은 자리에 다시 넣습니다. 이 페이지에서 계획을 다듬을 때 쓰는 동작이 그중 첫 번째입니다. 약속을 모두 지키는 계획은 약속을 하나라도 어기는 더 짧은 계획보다 언제나 앞섭니다. 이만한 크기에서는 거의 언제나 가장 짧은 계획을 찾지만, 그 사실을 증명해 주지는 않습니다. 그래서 이 페이지는 "optimaru의 답"이라고 부릅니다.',
      '여기서 이동은 직선이며 분 단위로 올림하고, 배달은 한 곳에 5분씩 걸리고, 기사는 모두 같습니다. 엔진에도 똑같은 숫자를 줍니다. 엔진의 차량 경로 유스케이스는 실제 하루에 있는 조건을 더합니다. 도로 이동 시간, 휴식, 여러 물류센터, 도중에 싣는 짐, 그리고 하루가 모자랄 때 남겨 둘 수 있는 주문까지 다룹니다.',
    ],
  },
  next: {
    text: {
      en: 'The same problem at full size is still open: the best-known answers to the public VRPTW benchmarks are being improved to this day. The Lab runs the same engine on them, or your own code.',
      ko: '같은 문제를 큰 규모로 모은 공개 VRPTW 벤치마크에서는 지금까지 알려진 가장 좋은 답이 요즘도 계속 바뀌고 있습니다. 실험실에서 같은 엔진이나 직접 작성한 코드를 실행해 볼 수 있습니다.',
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
