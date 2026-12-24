import { describe, expect, it } from 'vitest';
import { formatNumber, isLang, pickLang } from './i18n';

describe('i18n', () => {
  it('recognizes the site languages', () => {
    expect(isLang('en')).toBe(true);
    expect(isLang('ko')).toBe(true);
    expect(isLang('ja')).toBe(false);
    expect(isLang(undefined)).toBe(false);
  });

  it('picks the first preferred language the site has', () => {
    expect(pickLang(['ko-KR', 'en-US'])).toBe('ko');
    expect(pickLang(['ja-JP', 'ko'])).toBe('ko');
    expect(pickLang(['fr'])).toBe('en');
    expect(pickLang([])).toBe('en');
  });

  it('formats numbers with a fixed number of decimals', () => {
    expect(formatNumber('en', 1234.5, 1)).toBe('1,234.5');
    expect(formatNumber('ko', 1234, 0)).toBe('1,234');
  });
});
