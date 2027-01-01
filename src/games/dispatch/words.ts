// The words on Dispatch's board and in the picture of the result. English and Korean are changed together.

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
