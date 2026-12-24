// Pick Sides' texts: for the shell, for the "about this problem" section of its page, and what the board itself says.
// The title, the pitch and the textbook name are in the catalog. English and Korean are changed together.
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import type { GameText } from '@/lib/game';

/** The number of the game, with its unit. */
export function points(value: number, lang: Lang): string {
  const count = formatNumber(lang, value);
  if (lang === 'ko') return `${count}점`;
  return value === 1 ? `${count} point` : `${count} points`;
}

export const text: GameText = {
  build: {
    en: 'Tap left or right to pick a team for the marked person. Rivals on different teams score.',
    ko: '왼쪽이나 오른쪽을 눌러 표시된 사람의 팀을 정하세요. 라이벌이 서로 다른 팀이면 점수를 얻습니다.',
  },
  polish: {
    en: 'Tap anyone to switch their team. Red arcs are rivals on the same team, and what that costs.',
    ko: '아무나 누르면 팀이 바뀝니다. 빨간 곡선은 같은 팀에 있는 라이벌이고, 숫자는 그 때문에 잃는 점수입니다.',
  },
  measure: { en: 'Rivalries kept apart', ko: '갈라놓은 라이벌' },
  about: {
    en: [
      'Some things should not share a group: wires that would cross on the same layer of a circuit board, transmitters that disturb each other on the same channel, machines that stand in for each other and must not be serviced on the same night. With two groups to choose from and a list of pairs, some of them more important than others, the task is to separate as much as possible. This is the maximum cut problem: draw one line through a network so that the connections it cuts weigh as much as possible.',
      'Any split is allowed, and a decent one is easy to get. The best one is not. Twelve people can be split in 2,048 ways, and every further person doubles that: with 40 it is more than 500 billion. Moving one person at a time, always where it helps, soon ends at a split that no single switch improves and that is still not the best. The boards here are chosen so that this happens to whoever decides in order. The way out is a pair: two rivals on different teams hold each other in place, because either of them alone would land next to the other. Only when both change sides do they stay apart.',
      'optimaru starts from an arbitrary split and makes thousands of small changes: it switches one person, or lets two people from different teams trade places. It also accepts a change that makes things a little worse for a while, which is how it gets out of the splits where a person is stuck, and it keeps the best one it has seen. The engine gives no proof that its answer is the best. On boards this small the page can go through the splits by itself, so once the answer is shown it also tells you when there is no better one.',
    ],
    ko: [
      '같은 묶음에 두면 안 되는 것들이 있습니다. 회로 기판의 같은 층에서 엇갈리는 배선, 같은 채널에서 서로 방해하는 송신기, 서로 대신해야 해서 같은 날 밤에 정비하면 안 되는 기계가 그렇습니다. 묶음은 둘이고, 떼어 놓을 쌍의 목록이 있으며, 어떤 쌍은 다른 쌍보다 더 중요합니다. 이때 최대한 많이 떼어 놓는 것이 과제입니다. 이것이 최대 컷 문제입니다. 연결망에 선을 하나 그어, 잘리는 연결의 무게가 되도록 크게 만드는 문제입니다.',
      '어떻게 나누어도 규칙에 어긋나지 않고, 괜찮은 답은 쉽게 나옵니다. 가장 좋은 답은 그렇지 않습니다. 12명을 둘로 나누는 방법은 2,048가지이고, 한 명이 늘 때마다 두 배가 됩니다. 40명이면 5천억 가지가 넘습니다. 나아지는 쪽으로 한 명씩 옮기다 보면 곧 누구를 옮겨도 나아지지 않는 답에 이르는데, 그 답이 가장 좋은 답은 아닙니다. 이 사이트의 문제는 차례대로 정하면 바로 그런 답에 이르도록 골랐습니다. 빠져나가는 길은 두 명을 함께 옮기는 것입니다. 서로 다른 팀에 있는 두 라이벌은 서로를 붙잡고 있습니다. 한 명만 옮기면 상대와 같은 팀이 되기 때문입니다. 둘이 함께 자리를 바꿔야 떨어진 채로 남습니다.',
      'optimaru는 아무렇게나 나눈 상태에서 시작해 작은 변화를 수천 번 만듭니다. 한 명의 팀을 바꾸거나, 서로 다른 팀의 두 명을 맞바꿉니다. 잠시 조금 나빠지는 변화도 받아들이는데, 사람이 막히는 답에서 이렇게 빠져나옵니다. 그러면서 지금까지 본 가장 좋은 답을 기억합니다. 엔진은 그 답이 가장 좋은 답이라고 증명해 주지 않습니다. 이 정도로 작은 문제에서는 페이지가 모든 방법을 직접 따져 볼 수 있습니다. 그래서 답을 공개한 뒤 더 좋은 답이 없으면 그렇다고 알려 줍니다.',
    ],
  },
  next: {
    text: {
      en: 'Next: nobody changes teams, but everyone needs a room, close to the people they work with.',
      ko: '다음에는 팀을 바꾸는 대신, 함께 일하는 사람들이 가까이 앉도록 방을 정합니다.',
    },
    label: { en: 'Play Seat Plan', ko: '자리 배치 플레이하기' },
    path: 'seat-plan/',
  },
};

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
