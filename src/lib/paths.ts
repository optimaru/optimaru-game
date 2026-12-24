// Every internal link and asset URL goes through here, so the site also works under a sub-path
// (SITE_BASE in astro.config.mjs).
import type { Lang } from '@/i18n';

/** The base path with a trailing slash: "/" or "/sub/path/". */
export const BASE: string = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

/** A page in a language: page('ko', 'route') is "/ko/route/"; page('en') is the home page. */
export function page(lang: Lang, path = ''): string {
  const clean = path.replace(/^\/+|\/+$/g, '');
  return clean === '' ? `${BASE}${lang}/` : `${BASE}${lang}/${clean}/`;
}

/** A file under public/: asset('engine/routing.mjs'). */
export function asset(path: string): string {
  return `${BASE}${path.replace(/^\/+/, '')}`;
}
