// Which pages the site has, for a link that must never be dead. Server only: it reads the source tree, so it is
// imported from Astro frontmatter and never from a React component.
import { existsSync } from 'node:fs';
import { srcDir } from 'astro:config/server';
import { catalog } from '@/games/catalog';

/**
 * Whether there is a page at a path below the language, written as page() of paths.ts takes it ('lab/',
 * 'round-trip'): a page file under src/pages/[lang]/, or a game that is live.
 */
export function hasPage(path: string): boolean {
  const clean = path.replace(/^\/+|\/+$/g, '');
  const game = catalog.find((entry) => entry.id === clean);
  if (game) return game.status === 'live';
  return [`${clean}.astro`, `${clean}/index.astro`].some((file) => existsSync(new URL(`pages/[lang]/${file}`, srcDir)));
}
