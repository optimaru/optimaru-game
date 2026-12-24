// What the site is called and says about itself in one line, and the few names the frame shares with scripts and
// tests. Plain data with no imports that run, so anything can read it: a page, a React component, a Node script
// (scripts/og-image.mjs) and the end-to-end tests. What needs the source tree or the catalog is in shell.ts.
import type { Text } from '@/i18n';

export const SITE_NAME = 'optimaru play';

/** Where the language menu keeps an explicit choice (localStorage). "/" reads it before the browser's languages. */
export const LANG_STORAGE_KEY = 'optimaru-play:lang';

/** The line after the name in the home page's title and on the share images. */
export const tagline: Text = {
  en: 'optimization puzzles against a real solver',
  ko: '실제 솔버와 겨루는 최적화 퍼즐',
};

/** One sentence about the site, for the footer and for search results. */
export const siteLine: Text = {
  en: 'Small optimization puzzles. Solve one by hand, then see what the optimaru engine found on the same board.',
  ko: '작은 최적화 퍼즐을 직접 풀고, 같은 문제에서 optimaru 엔진이 찾은 답과 비교해 보세요.',
};

/** Said after a link that opens in a new tab, for screen readers (the words optimaru.com uses). */
export const newWindow: Text = {
  en: '(opens in a new window)',
  ko: '(새 창에서 열림)',
};

/** The three texts the site redistributes with, served as plain text from the files in the repository root. */
export const LICENSE_FILES = ['LICENSE', 'NOTICE', 'THIRD-PARTY-LICENSES'] as const;
export type LicenseFile = (typeof LICENSE_FILES)[number];
