// Where the page frame leads: the bar's links, the open games, the links to optimaru's other places. Read by the
// layout, the bar, the footer and the pages that are not games. The words and names of the site are in site.ts,
// passed on from here.
import { catalog, lab } from '@/games/catalog';
import type { Lang } from '@/i18n';
import { page } from '@/lib/paths';

export * from './site';

export const liveGames = catalog.filter((game) => game.status === 'live');

export interface NavLink {
  href: string;
  label: string;
  /** Set when the link is where the visitor is: 'page' for the page itself, 'true' for a page under it. */
  current?: 'page' | 'true';
}

const navText = {
  en: { games: 'Games', about: 'About' },
  ko: { games: '게임', about: '소개' },
} satisfies Record<Lang, Record<string, string>>;

/**
 * The bar's links. `path` is the page's path below the language, as the layout gets it ('' is the home page),
 * or null on a page that is none of the site's places (the 404 page), where no link is marked.
 * "Games" is the home page's list, and it is also where a visitor on a game's page is.
 */
export function navLinks(lang: Lang, path: string | null): NavLink[] {
  const t = navText[lang];
  const isGame = catalog.some((game) => game.id === path);
  return [
    { href: `${page(lang)}#games`, label: t.games, current: path === '' ? 'page' : isGame ? 'true' : undefined },
    { href: page(lang, 'lab'), label: lab.title[lang], current: path === 'lab' ? 'page' : undefined },
    { href: page(lang, 'about'), label: t.about, current: path === 'about' ? 'page' : undefined },
  ];
}

/** optimaru's other places. Each opens in a new tab. */
export function externalLinks(lang: Lang) {
  return {
    home: `https://optimaru.com/${lang}/`,
    github: 'https://github.com/optimaru/optimaru',
    pythonDocs: `https://developers.optimaru.com/docs/python/?lang=${lang}`,
    pypi: 'https://pypi.org/project/optimaru/',
  };
}
