// The site is written in English and Korean. Text lives next to the code that shows it, as
// `const t = { en: {...}, ko: {...} }`, and both languages are changed in the same edit.

export const locales = ['en', 'ko'] as const;
export type Lang = (typeof locales)[number];
export const defaultLocale: Lang = 'en';

/** The BCP 47 tag for <html lang> and hreflang. */
export const htmlLang: Record<Lang, string> = { en: 'en', ko: 'ko' };

/** The name of each language in that language, for the language menu. */
export const languageName: Record<Lang, string> = { en: 'English', ko: '한국어' };

export function isLang(value: unknown): value is Lang {
  return typeof value === 'string' && (locales as readonly string[]).includes(value);
}

/** A piece of text in every language of the site. */
export type Text = Record<Lang, string>;

/** Picks the visitor's language from a list of preferred tags (navigator.languages). */
export function pickLang(preferred: readonly string[]): Lang {
  for (const tag of preferred) {
    const primary = tag.toLowerCase().split('-')[0];
    if (isLang(primary)) return primary;
  }
  return defaultLocale;
}

/** Number formatting follows the page language (1,234.5 in both; the helper keeps one place for it). */
export function formatNumber(lang: Lang, value: number, fractionDigits = 0): string {
  return new Intl.NumberFormat(htmlLang[lang], {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}
