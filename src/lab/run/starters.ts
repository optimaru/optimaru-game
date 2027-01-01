// The programs a visitor starts from: two for each language, in the order a page offers them.
//
// They are whole programs of the runner's interface, feasible on every instance of the three benchmark sets, and
// meant to be read and changed. Their texts are the files of starters/, so that they are formatted, checked and tested
// like the rest of the code. nearest.js is the Lab's baseline as well (../baseline.ts).
import type { Text } from '@/i18n';
import type { CodeLanguage } from './types.ts';
import nearestJavaScript from './starters/nearest.js?raw';
import nearestPython from './starters/nearest.py?raw';
import searchJavaScript from './starters/search.js?raw';
import searchPython from './starters/search.py?raw';

export interface Starter {
  /** The same idea in the other language has the same id. */
  id: 'nearest' | 'search';
  language: CodeLanguage;
  title: Text;
  /** One line: what it does. */
  description: Text;
  source: string;
}

const nearest = {
  id: 'nearest',
  title: { en: 'Nearest neighbour', ko: '최근접 이웃' },
  description: {
    en: 'Goes on to the customer that is close and can be served soon. Short, done at once, and far from the best.',
    ko: '가깝고 곧 방문할 수 있는 고객을 차례로 잇습니다. 짧고 바로 끝나지만 좋은 답과는 거리가 멉니다.',
  },
} as const;

const search = {
  id: 'search',
  title: { en: 'Local search', ko: '지역 탐색' },
  description: {
    en: 'Starts from the nearest neighbour’s routes, or from the answer you chose, and improves them until the time is up.',
    ko: '최근접 이웃의 경로나 선택한 답에서 출발해, 시간이 다 될 때까지 조금씩 고쳐 갑니다.',
  },
} as const;

/** A module in the repository, a plain program for the visitor. */
const program = (module: string): string => module.replace(/^export /m, '');

export const starters: readonly Starter[] = [
  { ...nearest, language: 'javascript', source: program(nearestJavaScript) },
  { ...search, language: 'javascript', source: program(searchJavaScript) },
  { ...nearest, language: 'python', source: nearestPython },
  { ...search, language: 'python', source: searchPython },
];
