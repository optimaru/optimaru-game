// Round Trip's texts for the shell and for the "about this problem" section of its page. The title, the
// pitch and the textbook name are in the catalog. English and Korean are changed together.
import type { GameText } from '@/lib/game';

export const text: GameText = {
  build: {
    en: 'Tap the stops in the order you would visit them. The loop closes itself at the last one.',
    ko: '들를 순서대로 지점을 누르세요. 마지막 지점을 누르면 경로가 출발점으로 이어집니다.',
  },
  polish: {
    en: 'Tap a marked crossing to uncross it, or drag a stop onto another part of the loop.',
    ko: '표시된 교차점을 누르면 꼬인 경로가 풀립니다. 지점을 끌어 경로의 다른 구간에 놓을 수도 있습니다.',
  },
  measure: { en: 'Loop length', ko: '경로 길이' },
  about: {
    en: [
      'A courier leaves the depot with a van full of parcels. A technician has a day of house calls. A drill has a few thousand holes to bore in a circuit board. Each has to visit every place once and end where it started, and the order alone decides how far it travels. This is the travelling salesman problem, the best-known puzzle in route planning.',
      'It looks easy and is not. The 18 stops of a daily board can be put in about 3,200,000,000,000,000 different loops, so nobody checks them all. Going to the nearest stop every time feels right and usually ends with a long way home: on these boards that habit costs ten percent or more against a tidy loop.',
      'optimaru does not try every order either. It builds a first loop quickly, changes it in small steps and remembers the shortest loop it has seen. It uncrosses two legs, moves a stop to another place in the order, and now and then takes a few stops out and puts them back where they fit better. The two moves you polish with on this page are among its own. Its answer is usually the shortest loop there is, but the engine gives no proof of that, which is why this page says "optimaru\'s answer" and why beating it is possible.',
      "Distances here are straight lines on a map 100 km across, counted in tenths of a kilometre and rounded down, and the engine is given exactly the same numbers. Real routes add what this board leaves out: several vehicles, loads that must fit, opening hours, real roads. That larger problem is what the engine's vehicle routing use case solves; Round Trip is its smallest case, with one vehicle, no capacity and no time windows.",
    ],
    ko: [
      '택배 기사는 짐을 가득 싣고 물류 거점을 떠납니다. 수리 기사에게는 하루치 방문 일정이 있습니다. 드릴은 회로 기판에 구멍 수천 개를 뚫어야 합니다. 모두 정해진 곳을 한 번씩 들르고 출발점으로 돌아와야 하며, 얼마나 이동할지는 순서 하나로 결정됩니다. 이것이 경로 계획에서 가장 널리 알려진 문제인 외판원 문제입니다.',
      '쉬워 보이지만 그렇지 않습니다. 오늘의 문제에 나오는 지점 18개로 만들 수 있는 경로는 약 3,200,000,000,000,000가지여서 전부 확인할 수는 없습니다. 매번 가장 가까운 지점으로 가는 방법은 그럴듯하지만 대개 돌아오는 길이 길어집니다. 이 사이트의 문제에서는 그렇게 만든 경로가 잘 정리한 경로보다 10% 이상 깁니다.',
      'optimaru도 모든 순서를 확인하지 않습니다. 먼저 경로 하나를 빠르게 만든 다음 조금씩 바꿔 가며, 지금까지 찾은 가장 짧은 경로를 기억합니다. 꼬인 두 구간을 풀고, 지점 하나를 순서의 다른 자리로 옮기고, 가끔은 지점 몇 개를 빼냈다가 더 알맞은 자리에 다시 넣습니다. 이 페이지에서 경로를 다듬을 때 쓰는 두 가지 동작은 엔진도 똑같이 씁니다. optimaru의 답은 대개 가장 짧은 경로이지만 엔진이 그 사실을 증명해 주지는 않습니다. 그래서 이 페이지는 "optimaru의 답"이라고 부르며, 그 답을 이기는 일도 가능합니다.',
      '여기서 거리는 가로세로 100 km 지도 위의 직선 거리이며, 0.1 km 단위로 내림해 계산합니다. 엔진에도 똑같은 숫자를 줍니다. 실제 배송에는 이 문제에 없는 조건이 더해집니다. 차량이 여러 대이고, 짐은 차에 실을 수 있어야 하며, 방문 가능한 시간이 정해져 있고, 길은 도로를 따라갑니다. 그 더 큰 문제를 엔진의 차량 경로 유스케이스가 풉니다. 한 바퀴는 차량 한 대에 적재 제한과 시간 제약이 없는, 그중 가장 작은 경우입니다.',
    ],
  },
};
