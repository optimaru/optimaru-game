// What to do about an error the runner recognizes, in the page's languages. The error's own message stays as the
// programming language states it.
import type { Text } from '@/i18n';

export const HINTS = {
  'no-solve': {
    en: 'A program has to define a function named solve that takes the problem and the lab: solve(problem, lab).',
    ko: '프로그램에는 문제와 lab을 받는 solve라는 이름의 함수, 곧 solve(problem, lab)이 있어야 합니다.',
  },
  'no-routes': {
    en: 'solve has to return the routes: a list of routes, each a list of customer numbers (1 to n) in visit order, without the depot.',
    ko: 'solve는 경로를 돌려줘야 합니다. 경로의 목록이며, 각 경로는 방문 순서대로 적은 고객 번호(1~n)의 목록입니다. 차고지는 넣지 않습니다.',
  },
  'bad-report': {
    en: 'lab.report takes the routes: a list of routes, each a list of customer numbers (1 to n) in visit order, without the depot.',
    ko: 'lab.report에는 경로를 넘겨야 합니다. 경로의 목록이며, 각 경로는 방문 순서대로 적은 고객 번호(1~n)의 목록입니다. 차고지는 넣지 않습니다.',
  },
  'no-package': {
    en: 'Only Python’s standard library is available here. Packages such as numpy cannot be installed.',
    ko: '여기서는 Python 표준 라이브러리만 쓸 수 있습니다. numpy 같은 패키지는 설치할 수 없습니다.',
  },
  alone: {
    en: 'A program runs on its own here: it has no network, no page and no modules. Everything it uses has to be in its text.',
    ko: '여기서 프로그램은 혼자 실행됩니다. 네트워크, 웹 페이지, 모듈을 쓸 수 없으므로 필요한 코드는 모두 프로그램 안에 있어야 합니다.',
  },
  'too-deep': {
    en: 'A function calls itself more often than the browser has room for. Check that the recursion comes to an end, or write it as a loop.',
    ko: '함수가 자기 자신을 너무 여러 번 겹쳐 불러 브라우저의 한도를 넘었습니다. 재귀가 끝나는지 확인하거나 반복문으로 바꿔 보세요.',
  },
  crashed: {
    en: 'The program probably used more memory than the browser gives a page. Keep less in memory and try again.',
    ko: '프로그램이 브라우저가 페이지에 내주는 것보다 많은 메모리를 쓴 것 같습니다. 메모리에 두는 양을 줄여 다시 실행해 보세요.',
  },
  'not-loaded': {
    en: 'Something needed to run the program could not be loaded. Check the connection and press Run again.',
    ko: '프로그램을 실행하는 데 필요한 파일을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 실행해 보세요.',
  },
} as const satisfies Record<string, Text>;

export type HintCode = keyof typeof HINTS;
