import { describe as group, expect, it } from 'vitest';
import type { Lang } from '@/i18n';
import { locales } from '@/i18n';
import type { CarryOnAnswer, CarryOnInstance } from './model';
import { isFull, toggle, valueOfBag } from './model';
import { thingKinds, things } from './things';
import { describe, nameOf, tellChange, words } from './words';

/** A bag for 3 kg, and five things. */
const table: CarryOnInstance = {
  limit: 30,
  things: [
    { kind: 'umbrella', weight: 4, value: 10 },
    { kind: 'book', weight: 10, value: 25 },
    { kind: 'camera', weight: 12, value: 34 },
    { kind: 'mug', weight: 5, value: 11 },
    { kind: 'lamp', weight: 20, value: 60 },
  ],
};
const [UMBRELLA, BOOK, CAMERA, MUG, LAMP] = [0, 1, 2, 3, 4] as const;

/** Taps these things one after the other, as the board does, and returns what it says each time. */
function play(lang: Lang, taps: readonly number[], from: CarryOnAnswer = { taken: [], closed: false }) {
  const said: Array<string | null> = [];
  let answer = from;
  let best = isFull(table, from.taken) ? valueOfBag(table, from.taken) : null;
  for (const thing of taps) {
    const next = toggle(table, answer, thing);
    said.push(tellChange(lang, table, answer, next, best));
    if (isFull(table, next.taken)) best = Math.max(best ?? 0, valueOfBag(table, next.taken));
    answer = next;
  }
  return said;
}

group('the line under the board', () => {
  it('says what fits, and beforehand when the first try ends', () => {
    expect(play('en', [LAMP, BOOK])).toEqual([
      '1.0 kg left, enough for Umbrella, Book or Mug. Your first try ends when nothing else fits.',
      'Nothing else fits, so that was your first try. Take something out and try a better mix.',
    ]);
    expect(play('ko', [LAMP, BOOK])).toEqual([
      '1.0 kg 남았습니다. 넣을 수 있는 물건: 우산, 책, 머그잔. 더 들어갈 물건이 없으면 첫 시도가 끝납니다.',
      '더 들어갈 물건이 없어 첫 시도가 끝났습니다. 물건을 꺼내고 더 나은 조합을 찾아보세요.',
    ]);
  });

  it('counts what fits when that is much', () => {
    expect(play('en', [UMBRELLA])).toEqual(['Packed Umbrella. 2.6 kg left, enough for any of 4 things.']);
    expect(play('ko', [UMBRELLA])).toEqual(['우산을 넣었습니다. 2.6 kg 남았고, 넣을 수 있는 물건은 4개입니다.']);
  });

  // Lamp and Book are 85 points; Book, Camera and Mug 70; Lamp and Umbrella 70 with room for the Mug, then 81.
  const exchanges = [LAMP, BOOK, LAMP, CAMERA, MUG, CAMERA, MUG, LAMP, BOOK, UMBRELLA, MUG] as const;

  it('says after the first try what it takes to do better, and how it came out', () => {
    expect(play('en', exchanges).slice(2)).toEqual([
      'Took out Lamp. Put more than 60 points into the 2.0 kg left to do better.',
      'Packed Camera. Put more than 26 points into the 0.8 kg left to do better.',
      'Full again, but 15 points below your best bag.',
      'Took out Camera. Put more than 49 points into the 1.5 kg left to do better.',
      'Took out Mug. Put more than 60 points into the 2.0 kg left to do better.',
      'Full again: as good as your best bag.',
      'Took out Book. Put more than 25 points into the 1.0 kg left to do better.',
      'Packed Umbrella. Put more than 15 points into the 0.6 kg left to do better.',
      'Full again, but 4 points below your best bag.',
    ]);
    expect(play('ko', exchanges).slice(2)).toEqual([
      '램프를 꺼냈습니다. 남은 2.0 kg에 60점보다 많이 담으면 더 좋은 가방이 됩니다.',
      '카메라를 넣었습니다. 남은 0.8 kg에 26점보다 많이 담으면 더 좋은 가방이 됩니다.',
      '다시 다 채웠습니다. 가장 좋았던 가방보다 15점 낮습니다.',
      '카메라를 꺼냈습니다. 남은 1.5 kg에 49점보다 많이 담으면 더 좋은 가방이 됩니다.',
      '머그잔을 꺼냈습니다. 남은 2.0 kg에 60점보다 많이 담으면 더 좋은 가방이 됩니다.',
      '다시 다 채웠습니다. 가장 좋았던 가방과 점수가 같습니다.',
      '책을 꺼냈습니다. 남은 1.0 kg에 25점보다 많이 담으면 더 좋은 가방이 됩니다.',
      '우산을 넣었습니다. 남은 0.6 kg에 15점보다 많이 담으면 더 좋은 가방이 됩니다.',
      '다시 다 채웠습니다. 가장 좋았던 가방보다 4점 낮습니다.',
    ]);
  });

  it('says so when the new bag is better, also before it is full', () => {
    // The first try was Umbrella, Camera and Mug: 55 points.
    const first: CarryOnAnswer = { taken: [UMBRELLA, CAMERA, MUG], closed: true };
    expect(isFull(table, first.taken)).toBe(true);
    expect(play('en', [UMBRELLA, CAMERA, MUG, LAMP, MUG], first).slice(3)).toEqual([
      'Packed Lamp. Already 5 points better than your best bag, with 1.0 kg still free.',
      'Packed Mug. Already 16 points better than your best bag, with 0.5 kg still free.',
    ]);
    expect(play('ko', [UMBRELLA, CAMERA, MUG, LAMP, BOOK], first).slice(3)).toEqual([
      '램프를 넣었습니다. 벌써 가장 좋았던 가방보다 5점 높고, 아직 1.0 kg 남았습니다.',
      '다시 다 채웠습니다. 30점 올라 지금까지 가장 좋은 가방입니다.',
    ]);
    expect(play('en', [UMBRELLA, CAMERA, MUG, LAMP, BOOK], first).at(-1)).toBe(
      'Full again, and 30 points better: your best bag so far.'
    );
    const [lamp, umbrella]: CarryOnAnswer[] = [
      { taken: [LAMP], closed: true },
      { taken: [LAMP, UMBRELLA], closed: true },
    ];
    expect(tellChange('en', table, lamp!, umbrella!, 70)).toBe(
      'Packed Umbrella. As good as your best bag already, with 0.6 kg still free.'
    );
    expect(tellChange('ko', table, lamp!, umbrella!, 70)).toBe(
      '우산을 넣었습니다. 벌써 가장 좋았던 가방과 점수가 같고, 아직 0.6 kg 남았습니다.'
    );
  });

  it('says when nothing else would go in for what came out', () => {
    const full: CarryOnAnswer = { taken: [LAMP, MUG, UMBRELLA], closed: true };
    expect(play('en', [UMBRELLA], full)).toEqual([
      'Took out Umbrella. Nothing else fits into 0.5 kg: take out one more, or put it back.',
    ]);
    expect(play('ko', [UMBRELLA], full)).toEqual([
      '우산을 꺼냈습니다. 0.5 kg 남았지만 다른 물건은 들어가지 않습니다. 하나 더 꺼내거나 다시 넣으세요.',
    ]);
  });

  it('says by how much the bag is too heavy, whatever came before', () => {
    expect(play('en', [LAMP, CAMERA])[1]).toBe('0.2 kg too heavy. Take something out.');
    expect(play('ko', [LAMP, CAMERA])[1]).toBe('무게 제한을 0.2 kg 넘었습니다. 물건을 꺼내세요.');
    // What comes out then is a step back into the first try, and what it frees is said.
    expect(play('en', [LAMP, CAMERA, LAMP])[2]).toBe('Took out Lamp. 1.8 kg left, enough for Umbrella, Book or Mug.');
    expect(play('ko', [LAMP, CAMERA, LAMP])[2]).toBe(
      '램프를 꺼냈습니다. 1.8 kg 남았습니다. 넣을 수 있는 물건: 우산, 책, 머그잔'
    );
  });

  it('leaves the standing hint alone when the bag is empty', () => {
    expect(play('en', [LAMP, LAMP])[1]).toBeNull();
  });

  it('says less when more than one thing moved, as after a reset that is undone', () => {
    const [none, some, full]: CarryOnAnswer[] = [
      { taken: [], closed: false },
      { taken: [UMBRELLA, MUG], closed: false },
      { taken: [LAMP, BOOK], closed: true },
    ];
    expect(tellChange('en', table, none!, some!, null)).toBe(
      '2.1 kg left, enough for Book, Camera or Lamp. Your first try ends when nothing else fits.'
    );
    expect(tellChange('en', table, some!, full!, null)).toMatch(/^Nothing else fits, so that was your first try/);
  });

  it('claims nothing about bags it has not seen: the page was loaded again after the first try', () => {
    const [lamp, full]: CarryOnAnswer[] = [
      { taken: [LAMP], closed: true },
      { taken: [LAMP, BOOK], closed: true },
    ];
    expect(tellChange('en', table, full!, lamp!, undefined)).toBe(
      'Took out Book. 1.0 kg left, enough for Umbrella or Mug.'
    );
    expect(tellChange('en', table, lamp!, full!, undefined)).toBe('Nothing else fits.');
    expect(tellChange('ko', table, lamp!, full!, undefined)).toBe('더 들어갈 물건이 없습니다.');
  });
});

group('the words on the board', () => {
  it('are there in both languages, and call things by name', () => {
    expect(Object.keys(words.ko)).toEqual(Object.keys(words.en));
    expect(nameOf(table, LAMP, 'ko')).toBe('램프');
    expect(describe(table, LAMP, 'en')).toBe('Lamp, 60 points, 2.0 kg');
    expect(describe(table, MUG, 'ko')).toBe('머그잔, 11점, 0.5 kg');
    for (const lang of locales) {
      const names = thingKinds.map((kind) => things[kind].name[lang]);
      expect(new Set(names).size).toBe(names.length);
      expect(words[lang].fits(describe(table, LAMP, lang))).toContain(nameOf(table, LAMP, lang));
    }
  });

  it('join Korean names with the particle they need', () => {
    const packed = (name: string) => words.ko.packed(name);
    expect(['책', '우산', '카메라', '주전자', '곰 인형'].map(packed)).toEqual([
      '책을 넣었습니다.',
      '우산을 넣었습니다.',
      '카메라를 넣었습니다.',
      '주전자를 넣었습니다.',
      '곰 인형을 넣었습니다.',
    ]);
  });
});
