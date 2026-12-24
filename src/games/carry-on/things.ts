// What can lie on the table: ordinary things, each with its name and with weights it could really have. Their
// drawings are in glyphs.ts.
import type { Text } from '@/i18n';

export interface Thing {
  name: Text;
  /**
   * The lightest and the heaviest one there is, in steps of 100 g. None is heavier than 3.3 kg, so no thing is worth
   * more than 99 points (POINTS_PER_KILO and SPREAD in model.ts) and every number has room on its card.
   */
  weight: readonly [number, number];
}

/** Changing a weight here, or the order of the list, changes every board there ever was. */
export const things = {
  umbrella: { name: { en: 'Umbrella', ko: '우산' }, weight: [4, 8] },
  book: { name: { en: 'Book', ko: '책' }, weight: [4, 13] },
  camera: { name: { en: 'Camera', ko: '카메라' }, weight: [5, 14] },
  headset: { name: { en: 'Headset', ko: '헤드셋' }, weight: [4, 6] },
  mug: { name: { en: 'Mug', ko: '머그잔' }, weight: [4, 6] },
  clock: { name: { en: 'Clock', ko: '시계' }, weight: [5, 12] },
  teapot: { name: { en: 'Teapot', ko: '주전자' }, weight: [8, 17] },
  lamp: { name: { en: 'Lamp', ko: '램프' }, weight: [10, 26] },
  shoes: { name: { en: 'Shoes', ko: '신발' }, weight: [7, 15] },
  radio: { name: { en: 'Radio', ko: '라디오' }, weight: [8, 24] },
  laptop: { name: { en: 'Laptop', ko: '노트북' }, weight: [13, 26] },
  guitar: { name: { en: 'Guitar', ko: '기타' }, weight: [18, 33] },
  tent: { name: { en: 'Tent', ko: '텐트' }, weight: [18, 33] },
  scooter: { name: { en: 'Scooter', ko: '킥보드' }, weight: [26, 33] },
  pan: { name: { en: 'Pan', ko: '프라이팬' }, weight: [9, 22] },
  shirt: { name: { en: 'Shirt', ko: '셔츠' }, weight: [4, 8] },
  flask: { name: { en: 'Flask', ko: '보온병' }, weight: [5, 13] },
  lantern: { name: { en: 'Lantern', ko: '랜턴' }, weight: [8, 19] },
  cactus: { name: { en: 'Cactus', ko: '선인장' }, weight: [9, 28] },
  globe: { name: { en: 'Globe', ko: '지구본' }, weight: [12, 30] },
  drum: { name: { en: 'Drum', ko: '북' }, weight: [18, 33] },
  jam: { name: { en: 'Jam', ko: '잼' }, weight: [5, 11] },
  candle: { name: { en: 'Candle', ko: '양초' }, weight: [4, 8] },
  ball: { name: { en: 'Ball', ko: '공' }, weight: [4, 7] },
  kite: { name: { en: 'Kite', ko: '연' }, weight: [4, 10] },
  telescope: { name: { en: 'Telescope', ko: '망원경' }, weight: [16, 33] },
  teddy: { name: { en: 'Teddy', ko: '곰 인형' }, weight: [5, 13] },
  toaster: { name: { en: 'Toaster', ko: '토스터' }, weight: [12, 24] },
} as const satisfies Record<string, Thing>;

export type ThingKind = keyof typeof things;

export const thingKinds = Object.keys(things) as ThingKind[];
