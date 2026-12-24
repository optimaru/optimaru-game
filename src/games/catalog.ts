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
      en: 'Visit every stop and come home. The shortest loop wins.',
      ko: '모든 지점을 들르고 출발점으로 돌아옵니다. 가장 짧은 경로가 이깁니다.',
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
      en: 'The same loop on the real streets of Gangnam: one-way roads, turns and the right side of the road.',
      ko: '이번에는 실제 강남 도로입니다. 일방통행과 회전, 도착하는 차선까지 따져 가장 빨리 돌아오세요.',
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
      en: 'A few couriers, a day of orders, every one on time. Drive the least.',
      ko: '기사 몇 명이 하루치 주문을 모두 제시간에 배달합니다. 운전 시간이 가장 짧은 계획이 이깁니다.',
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
      en: 'One bag, one weight limit. Take the most value.',
      ko: '가방은 하나, 무게 제한도 하나. 가장 값진 짐을 챙기세요.',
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
      en: 'More boxes than floor. The fullest truck wins.',
      ko: '바닥보다 상자가 더 많습니다. 가장 꽉 채운 트럭이 이깁니다.',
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
      en: 'Every job takes the machines in its own order. Finish the last one as early as you can.',
      ko: '작업마다 기계를 거치는 순서가 다릅니다. 마지막 작업을 되도록 일찍 끝내세요.',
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
      en: 'Some teams walk to each other all day. Seat them close.',
      ko: '하루 종일 서로 오가는 팀이 있습니다. 가까이 앉히세요.',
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
      en: 'One line, one store, a few trucks and a week of orders. The cheapest week wins.',
      ko: '공장 하나의 생산과 배송을 일주일 치 함께 계획합니다. 비용이 가장 적은 쪽이 이깁니다.',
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
    en: 'The same routing problem at full size: public VRPTW benchmarks, the engine, and your own solver code.',
    ko: '같은 경로 문제를 실제 크기로. 공개 VRPTW 벤치마크에서 엔진과 직접 작성한 솔버 코드를 실행해 보세요.',
  } satisfies Text,
};
