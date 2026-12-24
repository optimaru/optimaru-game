// The words on Carry-On's board, in the picture of the result, and in the line under the board after a move.
// English and Korean are changed together. The texts of the shell are in text.ts.
import type { Lang } from '@/i18n';
import type { CarryOnAnswer, CarryOnInstance, TableThing } from './model';
import { isFull, kilos, model, roomLeft, stillFitting, valueOfBag } from './model';
import { things } from './things';

/** A Korean particle after a name: one form after a final consonant, the other after a vowel. */
function withParticle(name: string, afterConsonant: string, afterVowel: string): string {
  const last = name.charCodeAt(name.length - 1) - 0xac00;
  return `${name}${last >= 0 && last % 28 > 0 ? afterConsonant : afterVowel}`;
}

/** "Camera, Jam or Book". */
function anyOf(names: readonly string[]): string {
  const last = names[names.length - 1] as string;
  return names.length === 1 ? last : `${names.slice(0, -1).join(', ')} or ${last}`;
}

export const words = {
  en: {
    table: (count: number) => `${count} things on the table`,
    unit: 'pts',
    points: (value: number) => `${value} pts`,
    left: (weight: string) => `${weight} left`,
    nothingFits: 'Nothing else fits',
    full: 'Exactly full',
    over: (weight: string) => `${weight} over`,
    bag: (load: string, limit: string) => `In the bag: ${load}. The limit is ${limit}.`,

    // A card's name, for a screen reader: what it is, and what pressing it does.
    fits: (thing: string) => `${thing}: put it in the bag`,
    heavy: (thing: string) => `${thing}, too heavy for the room left: put it in anyway`,
    inside: (thing: string) => `${thing}, in the bag: take it out`,

    // After a move.
    packed: (name: string) => `Packed ${name}.`,
    tookOut: (name: string) => `Took out ${name}.`,
    roomFor: (left: string, names: readonly string[]) => `${left} left, enough for ${anyOf(names)}.`,
    roomForMany: (left: string, count: number) => `${left} left, enough for any of ${count} things.`,
    roomForNone: (left: string) => `Nothing else fits into ${left}: take out one more, or put it back.`,
    lastRoom: (left: string, names: readonly string[]) =>
      `${left} left, enough for ${anyOf(names)}. Your first try ends when nothing else fits.`,
    tooHeavy: (over: string) => `${over} too heavy. Take something out.`,
    firstTry: 'Nothing else fits, so that was your first try. Take something out and try a better mix.',
    again: 'Nothing else fits.',
    better: (points: string) => `Full again, and ${points} better: your best bag so far.`,
    worse: (points: string) => `Full again, but ${points} below your best bag.`,
    same: 'Full again: as good as your best bag.',
    toBeat: (points: string, left: string) => `Put more than ${points} into the ${left} left to do better.`,
    level: (left: string) => `As good as your best bag already, with ${left} still free.`,
    ahead: (points: string, left: string) => `Already ${points} better than your best bag, with ${left} still free.`,

    // Two bags side by side; in the picture that is sent to a friend, "you" is "me".
    you: 'You',
    me: 'Me',
    engine: 'optimaru',
    onlyYou: 'Only you',
    onlyMe: 'Only me',
    onlyEngine: 'Only optimaru',
    best: 'Checked: no better bag',
    tookYou: (thing: string) => `${thing}: only you took it`,
    tookEngine: (thing: string) => `${thing}: only optimaru took it`,
    tookBoth: (thing: string) => `${thing}: you both took it`,
    taken: (thing: string) => `${thing}: taken`,
    kept: (thing: string) => `${thing}: kept`,
    added: (thing: string) => `${thing}: added by optimaru`,
    stayed: (thing: string) => `${thing}: left on the table`,
  },
  ko: {
    table: (count: number) => `탁자 위의 물건 ${count}개`,
    unit: '점',
    points: (value: number) => `${value}점`,
    left: (weight: string) => `${weight} 남음`,
    nothingFits: '더 들어갈 물건 없음',
    full: '빈틈없이 꽉 참',
    over: (weight: string) => `${weight} 초과`,
    bag: (load: string, limit: string) => `가방 무게 ${load}, 무게 제한 ${limit}.`,

    fits: (thing: string) => `${thing}: 가방에 넣기`,
    heavy: (thing: string) => `${thing}, 남은 무게보다 무거움: 그래도 넣기`,
    inside: (thing: string) => `${thing}, 가방에 들어 있음: 꺼내기`,

    packed: (name: string) => `${withParticle(name, '을', '를')} 넣었습니다.`,
    tookOut: (name: string) => `${withParticle(name, '을', '를')} 꺼냈습니다.`,
    roomFor: (left: string, names: readonly string[]) => `${left} 남았습니다. 넣을 수 있는 물건: ${names.join(', ')}`,
    roomForMany: (left: string, count: number) => `${left} 남았고, 넣을 수 있는 물건은 ${count}개입니다.`,
    roomForNone: (left: string) => `${left} 남았지만 다른 물건은 들어가지 않습니다. 하나 더 꺼내거나 다시 넣으세요.`,
    lastRoom: (left: string, names: readonly string[]) =>
      `${left} 남았습니다. 넣을 수 있는 물건: ${names.join(', ')}. 더 들어갈 물건이 없으면 첫 시도가 끝납니다.`,
    tooHeavy: (over: string) => `무게 제한을 ${over} 넘었습니다. 물건을 꺼내세요.`,
    firstTry: '더 들어갈 물건이 없어 첫 시도가 끝났습니다. 물건을 꺼내고 더 나은 조합을 찾아보세요.',
    again: '더 들어갈 물건이 없습니다.',
    better: (points: string) => `다시 다 채웠습니다. ${points} 올라 지금까지 가장 좋은 가방입니다.`,
    worse: (points: string) => `다시 다 채웠습니다. 가장 좋았던 가방보다 ${points} 낮습니다.`,
    same: '다시 다 채웠습니다. 가장 좋았던 가방과 점수가 같습니다.',
    toBeat: (points: string, left: string) => `남은 ${left}에 ${points}보다 많이 담으면 더 좋은 가방이 됩니다.`,
    level: (left: string) => `벌써 가장 좋았던 가방과 점수가 같고, 아직 ${left} 남았습니다.`,
    ahead: (points: string, left: string) => `벌써 가장 좋았던 가방보다 ${points} 높고, 아직 ${left} 남았습니다.`,

    you: '나',
    me: '나',
    engine: 'optimaru',
    onlyYou: '나만',
    onlyMe: '나만',
    onlyEngine: 'optimaru만',
    best: '확인함: 더 나은 가방 없음',
    tookYou: (thing: string) => `${thing}: 나만 넣음`,
    tookEngine: (thing: string) => `${thing}: optimaru만 넣음`,
    tookBoth: (thing: string) => `${thing}: 둘 다 넣음`,
    taken: (thing: string) => `${thing}: 넣음`,
    kept: (thing: string) => `${thing}: 그대로 둠`,
    added: (thing: string) => `${thing}: optimaru가 넣음`,
    stayed: (thing: string) => `${thing}: 탁자에 남음`,
  },
} satisfies Record<Lang, unknown>;

/** Up to this many things that would fit are named; more are counted. */
const NAMED = 3;

export function nameOf(instance: CarryOnInstance, thing: number, lang: Lang): string {
  return things[(instance.things[thing] as TableThing).kind].name[lang];
}

/** A thing in words: "Teapot, 62 points, 1.7 kg". */
export function describe(instance: CarryOnInstance, thing: number, lang: Lang): string {
  const { value, weight } = instance.things[thing] as TableThing;
  return `${nameOf(instance, thing, lang)}, ${model.format(value, lang)}, ${kilos(weight, lang)}`;
}

/**
 * What the line under the board says after a change. During the first try: what moved, what would go in now and, shortly
 * before the end, what ends it. After it: what it takes to do better. Null leaves the standing hint. `best` is the
 * value of the player's best packed bag of this attempt so far: null when there was none yet, undefined when there is
 * nothing to compare with, because the page was loaded again since or optimaru filled in a part of this bag.
 */
export function tellChange(
  lang: Lang,
  instance: CarryOnInstance,
  before: CarryOnAnswer,
  now: CarryOnAnswer,
  best: number | null | undefined
): string | null {
  const t = words[lang];
  if (now.taken.length === 0) return null;
  const room = roomLeft(instance, now.taken);
  if (room < 0) return t.tooHeavy(kilos(-room, lang));
  const change = valueOfBag(instance, now.taken) - (best ?? 0);
  const points = model.format(Math.abs(change), lang);
  if (isFull(instance, now.taken)) {
    if (best === null) return t.firstTry;
    if (best === undefined) return t.again;
    return change === 0 ? t.same : change > 0 ? t.better(points) : t.worse(points);
  }

  const packed = now.taken.filter((thing) => !before.taken.includes(thing));
  const removed = before.taken.filter((thing) => !now.taken.includes(thing));
  const left = kilos(room, lang);
  // What has just come out would go in again: that is no news.
  const fitting = stillFitting(instance, now.taken).filter((thing) => !removed.includes(thing));
  const names = fitting.slice(0, NAMED).map((thing) => nameOf(instance, thing, lang));
  if (best === null && removed.length === 0 && fitting.length <= NAMED) return t.lastRoom(left, names);

  let what = '';
  if (packed.length + removed.length === 1) {
    const name = nameOf(instance, [...packed, ...removed][0] as number, lang);
    what = `${packed.length === 1 ? t.packed(name) : t.tookOut(name)} `;
  }
  if (fitting.length === 0) return what + t.roomForNone(left);
  if (typeof best === 'number') {
    return what + (change === 0 ? t.level(left) : change > 0 ? t.ahead(points, left) : t.toBeat(points, left));
  }
  return what + (fitting.length <= NAMED ? t.roomFor(left, names) : t.roomForMany(left, fitting.length));
}
