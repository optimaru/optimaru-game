// Round Trip's board: a loop of straight legs (src/ui/loopBoard.tsx), with its words. A crossing is undone with a tap.
import type { LoopView } from '@/ui/loopBoard';
import { loopBoard } from '@/ui/loopBoard';
import type { RoundTripInstance } from './model';
import { FIELD, crossings, model, nearestLeg, sameLoop, uncross } from './model';

const t = {
  en: {
    map: (stops: number): string => `Map with home and ${stops} stops`,
    home: 'Home',
    homeTarget: 'Home: move the picked-up stop next to it',
    open: (stop: number) => `Stop ${stop}, not visited yet: visit it next`,
    last: (stop: number, place: number) => `Stop ${stop}, visit ${place}, the last one so far: step back`,
    placed: (stop: number, place: number, total: number) => `Stop ${stop}, visit ${place} of ${total}: pick it up`,
    lifted: (stop: number) => `Stop ${stop}, picked up: put it back`,
    target: (stop: number, place: number) => `Stop ${stop}, visit ${place}: move the picked-up stop next to it`,
    crossing: (a: number, b: number) => `Crossing of legs ${a} and ${b}: uncross`,
    saidLift: (): string => 'Picked up. Tap the stop it should go next to, or tap it again to put it back.',
    saidDrag: (length: string, change: string) => `Drop here: ${length} (${change})`,
    saidSame: 'Drop here: no change',
    saidUncross: (change: string) => `Uncrossed: ${change}`,
    saidMove: (change: string) => `Moved: ${change}`,
    shorter: (amount: string) => `${amount} shorter`,
    longer: (amount: string) => `${amount} longer`,
    same: 'same length',
  },
  ko: {
    map: (stops: number): string => `출발점과 지점 ${stops}개가 있는 지도`,
    home: '출발점',
    homeTarget: '출발점: 집어 든 지점을 이 옆으로 옮기기',
    open: (stop: number) => `지점 ${stop}, 아직 들르지 않음: 다음에 들르기`,
    last: (stop: number, place: number) => `지점 ${stop}, ${place}번째 방문, 지금까지의 마지막: 한 단계 되돌리기`,
    placed: (stop: number, place: number, total: number) => `지점 ${stop}, ${total}곳 중 ${place}번째 방문: 집어 들기`,
    lifted: (stop: number) => `지점 ${stop}, 집어 든 상태: 제자리에 놓기`,
    target: (stop: number, place: number) => `지점 ${stop}, ${place}번째 방문: 집어 든 지점을 이 옆으로 옮기기`,
    crossing: (a: number, b: number) => `${a}번째 구간과 ${b}번째 구간의 교차점: 풀기`,
    saidLift: (): string => '집어 들었습니다. 옆에 놓을 지점을 누르거나, 다시 눌러 제자리에 놓으세요.',
    saidDrag: (length: string, change: string) => `여기에 놓으면 ${length} (${change})`,
    saidSame: '여기에 놓으면 그대로입니다',
    saidUncross: (change: string) => `교차를 풀었습니다: ${change}`,
    saidMove: (change: string) => `옮겼습니다: ${change}`,
    shorter: (amount: string) => `${amount} 줄어듦`,
    longer: (amount: string) => `${amount} 늘어남`,
    same: '길이 변화 없음',
  },
};

const view: LoopView<RoundTripInstance> = {
  field: FIELD,
  color: 1,
  words: (lang, instance) => ({ ...t[lang], map: t[lang].map(instance.stops) }),
  format: model.format,
  sameLoop,
  nearestLeg,
  crossings: {
    find: crossings,
    uncross,
    name: (lang, a, b) => t[lang].crossing(a, b),
    said: (lang, change) => t[lang].saidUncross(change),
  },
  scene: () => ({ grid: FIELD / 10 }),
};

const { Board, paintBoard } = loopBoard(view);

export default Board;
export { paintBoard };
