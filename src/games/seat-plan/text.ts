// Seat Plan's texts: for the shell, for the "about this problem" section of its page, and what the board itself says.
// The title, the pitch and the textbook name are in the catalog. English and Korean are changed together.
import type { Lang } from '@/i18n';
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Tap a room for each team. A thick line means they walk to each other a lot: keep it short.',
    ko: '팀이 들어갈 방을 누르세요. 선이 굵을수록 자주 오가는 사이이니 가까이 앉히세요.',
  },
  polish: {
    en: 'Tap two teams to swap their rooms. Start with the thick lines that are long.',
    ko: '두 팀을 차례로 누르면 방이 바뀝니다. 굵고 긴 선부터 줄여 보세요.',
  },
  measure: { en: 'Walking per day', ko: '하루 이동 거리' },
  about: {
    en: [
      'Machines in a factory, wards in a hospital, keys on a keyboard: something goes back and forth between them all day, and where they stand decides how far. There are as many places as things to put there. For every pair it is known how often somebody goes from one to the other, and for any two places how far they are apart. Who gets which place? This is the quadratic assignment problem. It was first written down in 1957, for factories and the sites to build them on.',
      'What makes it hard is that no room is good or bad by itself. It depends on who sits in the others, so every move changes what all the rest are worth. Nine teams can be seated in 362,880 ways, twelve in 479,001,600. Giving everyone the nearest room to their busiest partner sounds sensible, but the boards here are chosen so that it seldom finds the best plan. Typically it ends with about 15 percent more walking. Swapping two teams helps for a while and then stops helping, usually before the best plan is reached. From there the way on leads through a swap that costs a little first.',
      'optimaru has one move for this problem, and it is yours: two teams swap their rooms. It solves a daily board three times over, trying 20,000 swaps each time, and the best plan it has seen counts. On the way it also takes swaps that make the plan worse for a while, which is how it gets past the point where no single one helps. The engine gives no proof that nothing better exists. On a floor this small the page can go through all the plans that could be better, so when yours is one of the best it says so.',
      'Every room is 10 m from the next one in its row or column, nobody walks across a corner, and each pair is counted once. The engine gets the same numbers. Real floors come with more rules: somebody who has to stay where they are, a room that is not allowed or too small for a team. The engine takes those too.',
    ],
    ko: [
      '공장의 기계, 병원의 병동, 키보드의 자판 사이에는 하루 종일 무언가가 오갑니다. 얼마나 멀리 오가는지는 어디에 두느냐에 달려 있습니다. 놓을 것과 자리의 수는 같습니다. 어떤 쌍이 얼마나 자주 오가는지, 두 자리가 얼마나 떨어져 있는지도 압니다. 무엇을 어디에 두어야 할까요? 이것이 2차 할당 문제입니다. 1957년에 공장과 공장을 지을 부지의 문제로 처음 정리되었습니다.',
      '어려운 이유는 그 자체로 좋은 방이나 나쁜 방이 없기 때문입니다. 다른 방에 누가 있느냐에 따라 달라지므로, 한 팀을 옮기면 나머지 모두의 자리값이 바뀝니다. 9팀을 앉히는 방법은 362,880가지, 12팀이면 479,001,600가지입니다. 가장 자주 오가는 팀 옆에 차례로 앉히는 방법은 그럴듯하지만, 이 사이트의 문제는 그렇게 해서는 가장 좋은 배치가 잘 나오지 않도록 골랐습니다. 보통 15%쯤 더 걷게 됩니다. 두 팀을 맞바꾸면 한동안은 줄어들지만, 대개 가장 좋은 배치에 이르기 전에 멈춥니다. 거기서 더 나아가려면 조금 늘어나는 교환을 먼저 해야 합니다.',
      'optimaru가 이 문제에서 쓰는 동작은 하나뿐이고, 여러분의 동작과 같습니다. 두 팀의 방을 맞바꾸는 것입니다. 오늘의 문제는 세 번 풀고, 풀 때마다 교환을 20,000번 시도해 그중 가장 좋은 배치를 답으로 냅니다. 한동안 거리가 늘어나는 교환도 받아들이는데, 한 번 바꿔서는 더 줄지 않는 지점을 이렇게 지나갑니다. 엔진은 더 좋은 배치가 없다고 증명해 주지 않습니다. 이 정도로 작은 층에서는 더 나을 수 있는 배치를 페이지가 모두 따져 볼 수 있습니다. 그래서 내 배치가 가장 좋은 배치 가운데 하나이면 그렇다고 알려 줍니다.',
      '가로나 세로로 붙어 있는 방까지는 10 m이고, 대각선으로는 갈 수 없으며, 한 쌍은 한 번만 셉니다. 엔진에도 똑같은 숫자를 줍니다. 실제 사무실에는 규칙이 더 있습니다. 자리를 옮길 수 없는 팀도 있고, 들어갈 수 없거나 너무 작은 방도 있습니다. 엔진은 그런 규칙도 다룹니다.',
    ],
  },
  next: {
    text: {
      en: 'Here only the distance counts. Next it is the clock: every job goes from machine to machine, and the last one should finish early.',
      ko: '여기서는 거리만 중요했습니다. 다음에는 시간입니다. 작업이 기계를 차례로 거치고, 마지막 작업이 일찍 끝나야 합니다.',
    },
    label: { en: 'Play Shop Floor', ko: '공장 일정 플레이하기' },
    path: 'shop-floor/',
  },
};

/** A partner of a team: its name, how many times a day somebody walks there, and how far it is if that is known. */
export interface Partner {
  name: string;
  walks: number;
  metres: number | null;
}

/** The words on the board. */
export interface BoardText {
  /** The board as a whole, for a screen reader. */
  board(rooms: number): string;
  /** The strip on top while the teams move in: who is next, and whom that team will walk to later. */
  next: string;
  later: string;
  /** The strip once all have a room: what the width of a line says, or that swaps have run out. */
  widths: string;
  stuck: string;
  /** The strip once optimaru's plan is there. */
  moved(teams: number): string;
  dashed: string;
  /** The same in a picture that somebody else gets. */
  dashedMine: string;
  samePlan: string;
  asGood: string;
  /** The page has gone through all plans that could be better. */
  shortest: string;
  /** The strip while optimaru fills in the rest: the last team that stays where the player put it, or none does. */
  upTo(name: string): string;
  allTheirs: string;
  dashedBefore: string;
  /** The rooms, for a screen reader and a keyboard. */
  room(row: number, column: number): string;
  partner(partner: Partner): string;
  empty(room: string, name: string, partners: string): string;
  taken(room: string, name: string): string;
  pick(room: string, name: string, partners: string): string;
  putBack(room: string, name: string): string;
  swap(room: string, name: string, held: string, change: number): string;
  plan(rooms: readonly (string | null)[], theirs: boolean): string;
  /** A plan with the first few teams where the player put them, and the others where optimaru did. */
  planAround(rooms: readonly (string | null)[], kept: number): string;
  /** Said in the line under the board. */
  saidPick(name: string): string;
  saidOver(name: string, change: number): string;
  saidSwap(a: string, b: string, change: number): string;
  /** Said when no swap saves a metre, so that a player who is not there yet knows a way on. */
  saidStuck: string;
}

/** What a swap adds: "+40", "\u221260", "\u00b10". */
export function signed(change: number): string {
  return change > 0 ? `+${change}` : change < 0 ? `\u2212${-change}` : '\u00b10';
}

const lessEn = (change: number): string =>
  change === 0 ? 'the same walking' : `${Math.abs(change)} m ${change < 0 ? 'less' : 'more'}`;
const lessKo = (change: number): string =>
  change === 0 ? '거리 변화 없음' : `${Math.abs(change)} m ${change < 0 ? '줄어듦' : '늘어남'}`;

export const boardText: Record<Lang, BoardText> = {
  en: {
    board: (rooms) => `Floor plan with ${rooms} rooms`,
    next: 'Next',
    later: 'later',
    widths: 'walks a day',
    stuck: 'No single swap helps any more',
    moved: (teams) => (teams === 1 ? '1 team sits elsewhere' : `${teams} teams sit elsewhere`),
    dashed: 'dashed: your plan',
    dashedMine: 'dashed: my plan',
    samePlan: 'The same plan',
    asGood: 'Another plan, just as short',
    shortest: 'No plan is shorter',
    upTo: (name) => `Yours up to ${name}, then optimaru's`,
    allTheirs: "All of it is optimaru's",
    dashedBefore: 'dashed: before',
    room: (row, column) => `Row ${row}, column ${column}`,
    partner: ({ name, walks, metres }) => `${name} ${walks} times${metres === null ? '' : ` over ${metres} m`}`,
    empty: (room, name, partners) =>
      `${room}, empty: put ${name} here. ${partners ? `Walks to ${partners}` : 'None of its partners has a room yet'}`,
    taken: (room, name) => `${room}: ${name}`,
    pick: (room, name, partners) => `${room}: ${name}, pick up. Walks to ${partners}`,
    putBack: (room, name) => `${room}: ${name}, picked up. Put it back`,
    swap: (room, name, held, change) => `${room}: ${name}, swap with ${held}: ${lessEn(change)}`,
    plan: (rooms, theirs) =>
      `${theirs ? "optimaru's plan" : 'Your plan'}, row by row: ${rooms.map((name) => name ?? 'empty').join(', ')}.`,
    planAround: (rooms, kept) =>
      `The plan with your first ${kept === 1 ? 'team' : `${kept} teams`} in place, row by row: ${rooms.join(', ')}.`,
    saidPick: (name) => `${name} is picked up. Tap the team to swap with. The numbers say what a swap changes.`,
    saidOver: (name, change) => `Drop here to swap with ${name}: ${lessEn(change)}`,
    saidSwap: (a, b, change) => `${a} and ${b} swapped rooms: ${lessEn(change)}.`,
    saidStuck: 'No single swap helps any more. Try one that costs a little, and look again from there.',
  },
  ko: {
    board: (rooms) => `방 ${rooms}개가 있는 평면도`,
    next: '다음',
    later: '나중에',
    widths: '하루에 오가는 횟수',
    stuck: '한 번 바꿔서는 더 줄지 않습니다',
    moved: (teams) => `${teams}팀의 자리가 다릅니다`,
    dashed: '점선: 내 배치',
    dashedMine: '점선: 내 배치',
    samePlan: '같은 배치입니다',
    asGood: '배치는 다르고 거리는 같습니다',
    shortest: '이보다 짧은 배치는 없습니다',
    upTo: (name) => `${name}팀까지는 내 배치, 나머지는 optimaru`,
    allTheirs: '모두 optimaru의 배치',
    dashedBefore: '점선: 원래 자리',
    room: (row, column) => `${row}행 ${column}열`,
    partner: ({ name, walks, metres }) => `${name} ${walks}번${metres === null ? '' : ` ${metres} m`}`,
    empty: (room, name, partners) =>
      `${room}, 빈방: ${name}팀 넣기. ${partners ? `오가는 팀: ${partners}` : '오가는 팀이 아직 방에 없음'}`,
    taken: (room, name) => `${room}: ${name}팀`,
    pick: (room, name, partners) => `${room}: ${name}팀 고르기. 오가는 팀: ${partners}`,
    putBack: (room, name) => `${room}: ${name}팀, 고른 상태. 취소하기`,
    swap: (room, name, held, change) => `${room}: ${name}팀, ${held}팀과 바꾸기: ${lessKo(change)}`,
    plan: (rooms, theirs) =>
      `${theirs ? 'optimaru의 배치' : '내 배치'}, 윗줄부터: ${rooms.map((name) => name ?? '비어 있음').join(', ')}.`,
    planAround: (rooms, kept) => `먼저 앉힌 ${kept}팀을 그대로 둔 배치, 윗줄부터: ${rooms.join(', ')}.`,
    saidPick: (name) => `${name}팀을 골랐습니다. 바꿀 팀을 누르세요. 숫자는 바꿀 때 달라지는 거리입니다.`,
    saidOver: (name, change) => `여기에 놓으면 ${name}팀과 바뀝니다: ${lessKo(change)}`,
    saidSwap: (a, b, change) => `${a}팀과 ${b}팀의 방을 바꿨습니다: ${lessKo(change)}.`,
    saidStuck: '한 번 바꿔서는 더 줄지 않습니다. 조금 늘어나더라도 바꾼 뒤 다시 살펴보세요.',
  },
};
