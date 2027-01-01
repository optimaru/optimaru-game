// The words on Pick Sides' board and in the picture of the result. English and Korean are changed together.
import type { Lang } from '@/i18n';
import { points } from './text';

/** A gain or a loss: "+3", "\u22122", "\u00b10". */
export function change(amount: number): string {
  return amount > 0 ? `+${amount}` : amount < 0 ? `\u2212${-amount}` : '\u00b10';
}

type People = ReadonlyArray<readonly [name: string, team: number]>;

const teamOf = (people: People, team: number, nobody: string): string =>
  people.flatMap(([name, on]) => (on === team ? [name] : [])).join(', ') || nobody;

/** The words on the board. A team is LEFT (0) or RIGHT (1). */
export interface BoardText {
  /** The board as a whole, for a screen reader. */
  board(people: number): string;
  team: readonly [string, string];
  /** The question in the strip, and the answers to it: a half of the board each. */
  ask(name: string): string;
  put(name: string, team: number, rivals: string): string;
  /** Somebody who waits for their turn. */
  take(name: string): string;
  /** A row once everybody has a team. */
  row(name: string, team: number, same: string, other: string): string;
  /** The strip: what the split on the board keeps apart, out of what there is. */
  kept(points: number, all: number): string;
  /** The same for a split that this page has checked against all others. */
  most(points: number, all: number): string;
  /** The strip under both answers: how many people stand elsewhere in optimaru's. */
  moved(people: number, by: string, atOnce: boolean): string;
  same: string;
  sameAndBest: string;
  otherSplit: string;
  /** Said after a person got a team. */
  saidPlaced(name: string, team: number, apart: number, lost: number): string;
  /** Said after a person switched. */
  saidSwitched(name: string, by: string): string;
  saidPeak: string;
  /** Said when the last decision already leaves nothing to a single switch: the gesture is new as well. */
  saidPeakFirst: string;
  /**
   * Who is on which team, for a screen reader, which is not told the names on the board where they are no buttons.
   * `filled`: the player's teams, completed by optimaru. `moved`: whom optimaru has on the other team than the player.
   */
  summary(people: People, whose: 'mine' | 'theirs' | 'filled', moved: readonly string[]): string;
}

/** Whether a Korean name ends in a consonant, which decides the form of the particle after it. */
function endsClosed(name: string): boolean {
  return (name.charCodeAt(name.length - 1) - 0xac00) % 28 !== 0;
}

export const boardText: Record<Lang, BoardText> = {
  en: {
    board: (people) => `Two teams and ${people} people`,
    team: ['Left', 'Right'],
    ask: (name) => `Where does ${name} go?`,
    put: (name, team, rivals) =>
      `Put ${name} on the ${team === 0 ? 'left' : 'right'} team. ${rivals ? `Rivals there: ${rivals}` : 'No rivals there'}`,
    take: (name) => `${name}, no team yet: decide about them next`,
    row: (name, team, same, other) =>
      `${name}, ${team === 0 ? 'left' : 'right'} team: switch teams. ${
        same ? `Rivals on the same team: ${same}` : 'No rivals on the same team'
      }. ${other ? `Rivals on the other team: ${other}` : 'No rivals on the other team'}`,
    kept: (points, all) => `${points} of ${all} kept apart`,
    most: (points, all) => `${points} of ${all}, the most possible`,
    moved: (people, by, atOnce) =>
      `${people} ${people === 1 ? 'switches' : 'switch'} ${atOnce && people > 1 ? 'at once' : 'sides'}: ${by}`,
    same: 'The same two teams',
    sameAndBest: 'No split does better',
    otherSplit: 'Another split, just as good',
    saidPlaced: (name, team, apart, lost) => {
      const where = `${name} on the ${team === 0 ? 'left' : 'right'}`;
      if (apart === 0) return `${where}: ${points(lost, 'en')} lost to rivals on the same team.`;
      return lost === 0
        ? `${where}: ${points(apart, 'en')} kept apart.`
        : `${where}: ${points(apart, 'en')} kept apart, ${lost} lost.`;
    },
    saidSwitched: (name, by) => `${name} switched: ${by}.`,
    saidPeak: 'No single switch helps any more. Two rivals trading places might.',
    saidPeakFirst: 'Tap anyone to switch their team. One alone does not help here, two rivals trading places might.',
    summary: (people, whose, moved) => {
      const teams = {
        mine: 'Your teams',
        theirs: "optimaru's teams",
        filled: 'Your teams, filled in by optimaru',
      }[whose];
      const all = `${teams}. Left: ${teamOf(people, 0, 'nobody')}. Right: ${teamOf(people, 1, 'nobody')}.`;
      return moved.length > 0 ? `${all} Switched: ${moved.join(', ')}.` : all;
    },
  },
  ko: {
    board: (people) => `두 팀과 ${people}명`,
    team: ['왼쪽', '오른쪽'],
    ask: (name) => `${name}${endsClosed(name) ? '은' : '는'} 어느 팀으로?`,
    put: (name, team, rivals) =>
      `${name}${endsClosed(name) ? '을' : '를'} ${team === 0 ? '왼쪽' : '오른쪽'} 팀으로 보내기. ${
        rivals ? `그 팀의 라이벌: ${rivals}` : '그 팀에는 라이벌 없음'
      }`,
    take: (name) => `${name}, 아직 팀 없음: 이 사람부터 정하기`,
    row: (name, team, same, other) =>
      `${name}, ${team === 0 ? '왼쪽' : '오른쪽'} 팀: 팀 바꾸기. ${
        same ? `같은 팀의 라이벌: ${same}` : '같은 팀에는 라이벌 없음'
      }. ${other ? `다른 팀의 라이벌: ${other}` : '다른 팀에는 라이벌 없음'}`,
    kept: (points, all) => `${all}점 중 ${points}점`,
    most: (points, all) => `${all}점 중 ${points}점, 이보다 높은 답은 없음`,
    moved: (people, by, atOnce) => `${people}명${atOnce && people > 1 ? '을 한꺼번에' : '을'} 옮기면 ${by}점`,
    same: '똑같이 나눈 두 팀',
    sameAndBest: '이보다 나은 답은 없습니다',
    otherSplit: '다르게 나눈 같은 점수',
    saidPlaced: (name, team, apart, lost) => {
      const where = `${name}, ${team === 0 ? '왼쪽' : '오른쪽'} 팀`;
      if (apart === 0) return `${where}: 라이벌과 같은 팀이 되어 ${lost}점을 잃었습니다.`;
      return lost === 0 ? `${where}: ${apart}점을 얻었습니다.` : `${where}: ${apart}점을 얻고 ${lost}점을 잃었습니다.`;
    },
    saidSwitched: (name, by) => `${name} 이동: ${by}점.`,
    saidPeak: '이제 한 명씩 옮겨서는 늘지 않습니다. 라이벌 둘을 맞바꾸면 늘 수도 있습니다.',
    saidPeakFirst: '아무나 누르면 팀이 바뀝니다. 한 명만 옮겨서는 늘지 않지만, 라이벌 둘을 맞바꾸면 늘 수도 있습니다.',
    summary: (people, whose, moved) => {
      const teams = {
        mine: '내가 나눈 팀',
        theirs: 'optimaru가 나눈 팀',
        filled: '내가 정한 팀에 optimaru가 나머지를 채운 결과',
      }[whose];
      const all = `${teams}. 왼쪽: ${teamOf(people, 0, '없음')}. 오른쪽: ${teamOf(people, 1, '없음')}.`;
      return moved.length > 0 ? `${all} 팀이 바뀐 사람: ${moved.join(', ')}.` : all;
    },
  },
};
