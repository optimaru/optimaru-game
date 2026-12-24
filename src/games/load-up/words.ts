// What the board of Load Up says: names for the keyboard and a screen reader, and the line under the board after a
// move. English and Korean are changed together.
import type { Lang } from '@/i18n';
import type { Box } from './floor';

/** "4×3": the long side first, also on a box that was turned. */
export function sizeName(box: Box): string {
  return `${box[0]}\u00d7${box[1]}`;
}

const cells = (count: number): string => (count === 1 ? '1 cell' : `${count} cells`);
const boxes = (count: number): string => (count === 1 ? '1 box' : `${count} boxes`);
/** "+3", "\u22123", "\u00b10". */
const signed = (count: number): string => `${count > 0 ? '+' : count < 0 ? '\u2212' : '\u00b1'}${Math.abs(count)}`;

const words = {
  en: {
    you: 'You',
    // On the picture, which goes to somebody else.
    me: 'Me',
    engine: 'optimaru',
    board: (cols: number, rows: number, boxes: number) =>
      `A truck with a floor of ${cols} by ${rows} cells, and ${boxes} boxes`,
    trucks: (mine: number, theirs: number | null, total: number) =>
      theirs === null
        ? `Your truck: ${mine} of ${total} cells loaded.`
        : `Your truck: ${mine} of ${total} cells loaded. optimaru's truck: ${theirs} of ${total}.`,
    filled: (yours: number, others: number, count: number, total: number) =>
      `Your truck with ${boxes(yours)} of yours and ${boxes(others)} added by optimaru: ${count} of ${total} cells loaded.`,
    waiting: (size: string) => `Box ${size}, not loaded: pick it up`,
    useless: (size: string) => `Box ${size}, not loaded, fits nowhere now: pick it up`,
    loaded: (size: string, col: number, row: number) => `Box ${size}, loaded at column ${col}, row ${row}: pick it up`,
    held: (size: string) => `Box ${size}, picked up`,

    first: 'Take a box first: drag it here, or tap it and then a cell.',
    pick: 'Picked up. Tap a cell to put it there, or tap the box again to turn it.',
    // A square looks the same whichever way it is turned.
    pickSquare: 'Picked up. Tap a cell to put it there, or tap the box again to put it back.',
    pickLoaded: 'Picked up. Tap a free cell to move it, the box itself to turn it, or beside the truck to take it off.',
    pickLoadedSquare: 'Picked up. Tap a free cell to move it, or beside the truck to take it off.',
    pickKeys: 'Picked up. Arrows move it, R turns it, Enter puts it down, Escape cancels, Delete takes it off.',
    turned: 'Turned.',
    noTurn: 'There is no room to turn it there.',
    noRoom: 'It does not fit there.',
    nowhere: 'It fits nowhere now. Take a box off first.',
    pickSwap: 'Picked up. Tap a hatched cell to put it there. The boxes in its way come off.',
    at: (col: number, row: number, fits: boolean, off: number) =>
      `Column ${col}, row ${row}: ${!fits ? 'no room' : off === 0 ? 'it fits' : `${boxes(off)} would come off`}.`,
    put: (size: string, count: number) => `${size} loaded: +${cells(count)}.`,
    moved: (size: string) => `${size} moved.`,
    swapped: (size: string, off: number, change: number) =>
      `${size} loaded, ${boxes(off)} taken off: ${signed(change)} ${Math.abs(change) === 1 ? 'cell' : 'cells'}.`,
    off: (size: string, count: number) => `${size} taken off: \u2212${cells(count)}.`,
    holes: (count: number) => `Hatched: no box left fits there (${cells(count)}).`,
    onlyHere: 'only on this truck',
    sameBoxes: 'the same boxes on both trucks',
  },
  ko: {
    you: '나',
    me: '나',
    engine: 'optimaru',
    board: (cols: number, rows: number, boxes: number) =>
      `바닥이 가로 ${cols}칸, 세로 ${rows}칸인 트럭과 상자 ${boxes}개`,
    trucks: (mine: number, theirs: number | null, total: number) =>
      theirs === null
        ? `내 트럭: ${total}칸 중 ${mine}칸을 실었습니다.`
        : `내 트럭: ${total}칸 중 ${mine}칸을 실었습니다. optimaru의 트럭: ${theirs}칸.`,
    filled: (yours: number, others: number, count: number, total: number) =>
      `내가 실은 상자 ${yours}개에 optimaru가 상자 ${others}개를 더한 트럭: ${total}칸 중 ${count}칸.`,
    waiting: (size: string) => `상자 ${size}, 싣지 않음: 집어 들기`,
    useless: (size: string) => `상자 ${size}, 싣지 않음, 지금은 들어갈 자리가 없음: 집어 들기`,
    loaded: (size: string, col: number, row: number) => `상자 ${size}, ${col}열 ${row}행에 실림: 집어 들기`,
    held: (size: string) => `상자 ${size}, 집어 든 상태`,

    first: '상자를 먼저 고르세요. 끌어다 놓거나, 상자를 누른 다음 칸을 누르면 됩니다.',
    pick: '상자를 집었습니다. 놓을 칸을 누르세요. 상자를 다시 누르면 방향이 바뀝니다.',
    pickSquare: '상자를 집었습니다. 놓을 칸을 누르세요. 상자를 다시 누르면 제자리에 둡니다.',
    pickLoaded: '상자를 집었습니다. 옮길 칸을 누르거나, 상자를 다시 눌러 돌리거나, 트럭 밖을 눌러 내리세요.',
    pickLoadedSquare: '상자를 집었습니다. 옮길 칸을 누르거나, 트럭 밖을 눌러 내리세요.',
    pickKeys: '상자를 집었습니다. 화살표로 옮기고, R로 돌리고, Enter로 놓습니다. Esc는 취소, Delete는 내리기입니다.',
    turned: '돌렸습니다.',
    noTurn: '그 자리에서는 돌릴 공간이 없습니다.',
    noRoom: '그 자리에는 들어가지 않습니다.',
    nowhere: '지금은 들어갈 자리가 없습니다. 다른 상자를 먼저 내리세요.',
    pickSwap: '상자를 집었습니다. 빗금 친 칸을 누르면 그 자리에 싣고, 걸리는 상자는 내립니다.',
    at: (col: number, row: number, fits: boolean, off: number) =>
      `${col}열 ${row}행: ${!fits ? '자리가 없습니다' : off === 0 ? '들어갑니다' : `상자 ${off}개를 내리게 됩니다`}.`,
    put: (size: string, count: number) => `${size} 상자를 실었습니다: +${count}칸.`,
    moved: (size: string) => `${size} 상자를 옮겼습니다.`,
    swapped: (size: string, off: number, change: number) =>
      `${size} 상자를 싣고 상자 ${off}개를 내렸습니다: ${signed(change)}칸.`,
    off: (size: string, count: number) => `${size} 상자를 내렸습니다: \u2212${count}칸.`,
    holes: (count: number) => `빗금 친 ${count}칸에는 남은 상자가 들어가지 않습니다.`,
    onlyHere: '이 트럭에만 있는 상자',
    sameBoxes: '두 트럭에 실은 상자가 같습니다',
  },
} as const;

export type BoardWords = (typeof words)[Lang];

export function wordsOf(lang: Lang): BoardWords {
  return words[lang];
}
