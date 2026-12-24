// The people of the boards: short given names, made up for the site, one list per language. A board holds places in this
// list and not names, so the same person is Mina on the English page and 미나 on the Korean one. A name may be replaced
// by another at any time. The number of names may not change: the generator draws from it, and every board would.
import type { Lang } from '@/i18n';

const people = [
  ['Mina', '미나'],
  ['Leo', '레오'],
  ['Dana', '다나'],
  ['Theo', '테오'],
  ['Juno', '주노'],
  ['Sena', '세나'],
  ['Noa', '노아'],
  ['Ian', '이안'],
  ['Kai', '카이'],
  ['Pia', '피아'],
  ['Sora', '소라'],
  ['Vera', '베라'],
  ['Zoe', '조이'],
  ['Luca', '루카'],
  ['Nico', '니코'],
  ['Hugo', '휴고'],
  ['Elin', '엘린'],
  ['Jiho', '지호'],
  ['Ben', '벤'],
  ['Tara', '타라'],
  ['Ruby', '루비'],
  ['Max', '맥스'],
  ['Yuna', '유나'],
  ['Omar', '오마르'],
] as const;

export const names: Record<Lang, readonly string[]> = {
  en: people.map(([en]) => en),
  ko: people.map(([, ko]) => ko),
};
