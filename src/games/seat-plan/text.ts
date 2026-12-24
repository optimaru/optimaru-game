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
      'Teams that meet often should have a short walk between rooms. Assigning rooms to minimize total walking distance is a quadratic assignment problem.',
      'Moving a team closer to one partner can put it farther from three others. Check how a swap affects all the trips each team makes.',
      'For the daily puzzle, optimaru runs three searches of 20,000 swaps each. It keeps the best layout across all three. A separate check tells you if your layout achieves the shortest possible distance.',
      'Adjacent rooms are 10 m apart. Count horizontal and vertical steps only. Each pair of teams counts once.',
    ],
    ko: [
      '자주 만나는 팀끼리 가까이 앉으면 오가는 거리가 줄어듭니다. 전체 이동 거리가 가장 짧도록 팀마다 방을 배정하는 문제를 2차 할당 문제라고 합니다.',
      '한 팀과 가까워지면 다른 세 팀과는 멀어질 수도 있습니다. 방을 바꾸기 전에 두 팀이 하루 동안 오가는 거리가 각각 얼마나 달라지는지 살펴보세요.',
      '오늘의 퍼즐에서 optimaru는 방을 2만 번씩 세 차례 맞바꿔 보고 이동 거리가 가장 짧았던 배치를 고릅니다. 내 배치가 최단 거리인지도 별도로 확인할 수 있습니다.',
      '상하좌우로 이웃한 방 사이는 10m입니다. 대각선으로는 이동할 수 없습니다. 두 팀 사이의 이동량은 한 번만 계산합니다.',
    ],
  },
  next: {
    text: {
      en: 'Schedule the machines to finish all jobs as early as possible.',
      ko: '기계별로 작업 순서를 조정해 전체 작업 시간을 줄여 보세요.',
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
