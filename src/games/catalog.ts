// The catalog: what the site offers, in the order the home page shows it. Plain data, safe to import from an
// Astro page (no React, no browser API). A game's code lives in src/games/<id>/; the catalog only names it.
import type { Text } from '@/i18n';
import type { EngineModuleId } from '@/lib/engine/types';

export type GameId =
  | 'round-trip'
  | 'dispatch'
  | 'pick-sides'
  | 'carry-on'
  | 'load-up'
  | 'shop-floor'
  | 'seat-plan'
  | 'whole-works'
  | 'gangnam-run';

export interface CatalogEntry {
  /** Also the URL segment: /<lang>/<id>/. */
  id: GameId;
  title: Text;
  /** One line: what you do and what wins. */
  pitch: Text;
  /** The problem's textbook name, for the curious. */
  problem: Text;
  /** The engine module that plays the same board. */
  module: EngineModuleId;
  /** 1..9: the series colour (--series-N) that marks this game on the home page and in share cards. */
  series: number;
  /** A game is listed once it is finished: 'soon' keeps its card visible but closed. */
  status: 'live' | 'soon';
  /** The game downloads megabytes before its first board. The home page, which opens a board unasked, leaves it out. */
  download?: true;
}

export const catalog: readonly CatalogEntry[] = [
  {
    id: 'round-trip',
    title: { en: 'Round Trip', ko: '한 바퀴' },
    pitch: {
      en: 'Find the shortest route that visits every stop and returns to the start.',
      ko: '모든 지점을 한 번씩 들러 출발점으로 돌아오는 최단 경로를 찾아보세요.',
    },
    problem: { en: 'Travelling salesman problem', ko: '외판원 문제' },
    module: 'routing',
    series: 1,
    status: 'live',
  },
  {
    id: 'gangnam-run',
    title: { en: 'Gangnam Run', ko: '강남 한 바퀴' },
    pitch: {
      en: 'Find the fastest loop through Gangnam. Watch for one-way streets and restricted turns.',
      ko: '강남의 일방통행과 회전 제한을 고려해 가장 빠른 경로를 찾아보세요.',
    },
    problem: { en: 'Asymmetric travelling salesman problem', ko: '비대칭 외판원 문제' },
    module: 'routing',
    series: 9,
    status: 'live',
    download: true,
  },
  {
    id: 'dispatch',
    title: { en: 'Dispatch', ko: '배차' },
    pitch: {
      en: 'Split the orders among couriers to cut driving time while keeping every delivery on time.',
      ko: '배달 시간을 지키면서 총 운전 시간을 줄이도록 기사별로 주문을 나눠 보세요.',
    },
    problem: { en: 'Vehicle routing with time windows', ko: '시간 제약이 있는 차량 경로 문제' },
    module: 'routing',
    series: 2,
    status: 'live',
  },
  {
    id: 'pick-sides',
    title: { en: 'Pick Sides', ko: '편 가르기' },
    pitch: {
      en: 'Split everyone into two teams and keep the rivals apart.',
      ko: '모두를 두 팀으로 나누고, 라이벌끼리는 떼어 놓으세요.',
    },
    problem: { en: 'Maximum cut', ko: '최대 컷 문제' },
    module: 'maxcut',
    series: 4,
    status: 'live',
  },
  {
    id: 'carry-on',
    title: { en: 'Carry-On', ko: '배낭 싸기' },
    pitch: {
      en: 'Pack as many points as you can without exceeding the weight limit.',
      ko: '무게 제한을 넘지 않도록 물건을 골라 최대한 높은 점수를 얻으세요.',
    },
    problem: { en: 'Knapsack problem', ko: '배낭 문제' },
    module: 'knapsack',
    series: 6,
    status: 'live',
  },
  {
    id: 'load-up',
    title: { en: 'Load Up', ko: '짐 싣기' },
    pitch: {
      en: 'Fit the boxes together to cover the truck floor without gaps.',
      ko: '상자를 돌리고 옮겨 트럭 바닥을 빈틈없이 채워 보세요.',
    },
    problem: { en: 'Container loading (two-dimensional packing)', ko: '컨테이너 적재(2차원 패킹)' },
    module: 'loading',
    series: 3,
    status: 'live',
  },
  {
    id: 'shop-floor',
    title: { en: 'Shop Floor', ko: '공장 일정' },
    pitch: {
      en: 'Schedule jobs on each machine so the last job finishes as early as possible.',
      ko: '모든 작업을 최대한 빨리 마치도록 기계별로 작업 순서를 정하세요.',
    },
    problem: { en: 'Job shop scheduling', ko: '잡숍 스케줄링' },
    module: 'jobshop',
    series: 7,
    status: 'live',
  },
  {
    id: 'seat-plan',
    title: { en: 'Seat Plan', ko: '자리 배치' },
    pitch: {
      en: 'Give teams that meet often nearby rooms to cut down on walking.',
      ko: '자주 만나는 팀끼리 가까운 방에 배치해 이동 거리를 줄이세요.',
    },
    problem: { en: 'Quadratic assignment problem', ko: '2차 할당 문제' },
    module: 'qap',
    series: 5,
    status: 'live',
  },
  {
    id: 'whole-works',
    title: { en: 'Whole Works', ko: '통째로' },
    pitch: {
      en: 'Plan a week of production and deliveries at the lowest total cost.',
      ko: '일주일 동안 비용이 가장 적게 들도록 생산과 배송 일정을 짜 보세요.',
    },
    problem: { en: 'Integrated production and distribution planning', ko: '통합 생산·배송 계획' },
    module: 'works',
    series: 8,
    status: 'live',
  },
];

export function catalogEntry(id: GameId): CatalogEntry {
  const entry = catalog.find((game) => game.id === id);
  if (!entry) throw new Error(`Unknown game: ${id}`);
  return entry;
}

/** The Lab is not a game: it runs solvers on public benchmark instances. It has its own page, /<lang>/lab/. */
export const lab = {
  title: { en: 'Lab', ko: '실험실' } satisfies Text,
  pitch: {
    en: 'Test your code against the optimaru AI on public VRPTW benchmarks.',
    ko: '공개 차량 경로 문제(VRPTW)로 내 코드와 optimaru AI의 성능을 비교해 보세요.',
  } satisfies Text,
};
