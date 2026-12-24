// Gangnam Run's board: the loop of src/ui/loopBoard.tsx on a map of Gangnam, each leg along the streets OSRM drives.
import type { Lang } from '@/i18n';
import type { LoopView } from '@/ui/loopBoard';
import { loopBoard } from '@/ui/loopBoard';
import { FIELD, city, ground } from './city';
import type { GangnamRunInstance } from './model';
import { driveOf, drivingTime, format, nearestLeg } from './model';

const t = {
  en: {
    map: (home: string, stops: number) => `Map of Gangnam with ${home} as the start and ${stops} stops`,
    home: (home: string) => `${home}, start`,
    homeTarget: (home: string) => `${home}, start: move the picked-up stop next to it`,
    open: (name: string) => `${name}, not visited yet: visit it next`,
    last: (name: string, place: number) => `${name}, visit ${place}, the last one so far: step back`,
    placed: (name: string, place: number, total: number) => `${name}, visit ${place} of ${total}: pick it up`,
    lifted: (name: string) => `${name}, picked up: put it back`,
    target: (name: string, place: number) => `${name}, visit ${place}: move the picked-up stop next to it`,
    saidLift: (name: string) => `${name} is picked up. Tap the stop it should go next to, or tap it again.`,
    saidDrag: (length: string, change: string) => `Drop here: ${length} (${change})`,
    saidSame: 'Drop here: no change',
    saidMove: (change: string) => `Moved: ${change}`,
    saidTake: (from: string, to: string, time: string) => `${from} to ${to}: ${time}`,
    shorter: (amount: string) => `${amount} faster`,
    longer: (amount: string) => `${amount} slower`,
    same: 'same time',
  },
  ko: {
    map: (home: string, stops: number) => `${home}에서 출발해 ${stops}곳을 들르는 강남 지도`,
    home: (home: string) => `${home}, 출발점`,
    homeTarget: (home: string) => `${home}, 출발점: 집어 든 지점을 이 옆으로 옮기기`,
    open: (name: string) => `${name}, 아직 들르지 않음: 다음에 들르기`,
    last: (name: string, place: number) => `${name}, ${place}번째 방문, 지금까지의 마지막: 한 단계 되돌리기`,
    placed: (name: string, place: number, total: number) => `${name}, ${total}곳 중 ${place}번째 방문: 집어 들기`,
    lifted: (name: string) => `${name}, 집어 든 상태: 제자리에 놓기`,
    target: (name: string, place: number) => `${name}, ${place}번째 방문: 집어 든 지점을 이 옆으로 옮기기`,
    saidLift: (name: string) => `${name}: 집어 들었습니다. 옆에 놓을 지점을 누르거나, 다시 눌러 제자리에 놓으세요.`,
    saidDrag: (length: string, change: string) => `여기에 놓으면 ${length} (${change})`,
    saidSame: '여기에 놓으면 그대로입니다',
    saidMove: (change: string) => `옮겼습니다: ${change}`,
    saidTake: (from: string, to: string, time: string) => `${from} → ${to}: ${time}`,
    shorter: (amount: string) => `${amount} 빨라짐`,
    longer: (amount: string) => `${amount} 느려짐`,
    same: '시간 변화 없음',
  },
};

const view: LoopView<GangnamRunInstance> = {
  field: FIELD,
  color: 9,
  words(lang: Lang, instance) {
    const words = t[lang];
    const name = (stop: number): string => city().places[instance.places[stop]!]!.name[lang];
    return {
      map: words.map(name(0), instance.stops),
      home: words.home(name(0)),
      homeTarget: words.homeTarget(name(0)),
      open: (stop) => words.open(name(stop)),
      last: (stop, place) => words.last(name(stop), place),
      placed: (stop, place, total) => words.placed(name(stop), place, total),
      lifted: (stop) => words.lifted(name(stop)),
      target: (stop, place) => words.target(name(stop), place),
      saidLift: (stop) => words.saidLift(name(stop)),
      saidDrag: words.saidDrag,
      saidSame: words.saidSame,
      saidMove: words.saidMove,
      saidTake: (from, to) => words.saidTake(name(from), name(to), format(drivingTime(instance, from, to), lang)),
      shorter: words.shorter,
      longer: words.longer,
      same: words.same,
    };
  },
  format,
  // The same loop the other way round is another drive.
  sameLoop: (a, b) => a.length === b.length && a.every((stop, i) => stop === b[i]),
  nearestLeg,
  scene: (instance) => ({ ground, leg: (from, to) => driveOf(instance, from, to) }),
  credit: { text: '© OpenStreetMap contributors', href: 'https://www.openstreetmap.org/copyright' },
};

const { Board, paintBoard } = loopBoard(view);

export default Board;
export { paintBoard };
