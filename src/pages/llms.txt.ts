// /llms.txt: what the site is and where its pages are, for AI assistants. Written from the catalog.
import type { APIRoute } from 'astro';
import { liveGames } from '@/components/shell';
import { lab } from '@/games/catalog';
import { page } from '@/lib/paths';
import { SITE_NAME } from '@/site';

export const GET: APIRoute = ({ site }) => {
  const url = (path: string) => new URL(page('en', path), site).href;
  const text = `# ${SITE_NAME}

> Free optimization puzzles in the browser, new every day, in English and Korean. The open-source optimaru engine, compiled to WebAssembly, solves the same puzzle so that you can compare scores. No account.

## Games

${liveGames.map((game) => `- [${game.title.en}](${url(game.id)}): ${game.problem.en}. ${game.pitch.en}`).join('\n')}

## More

- [VRPTW ${lab.title.en}](${url('lab')}): ${lab.pitch.en}
- [About](${url('about')}): how scoring works and what is stored
- [optimaru](https://optimaru.com/llms.txt): the company and its products
- [Engine source](https://github.com/optimaru/optimaru)
`;
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
