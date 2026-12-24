// The starter programs of the runner, with the name and the text the page shows.
import type { Lang } from '@/i18n';
// Not from ../run/index.ts: that would bring the whole runner along, which is loaded with the first run.
import { starters } from '../run/starters.ts';
import type { Starter } from '../run/starters.ts';
import type { CodeLanguage } from '../run/types.ts';
import type { Desk } from './desk';

/** Set by integrations/pyodide.mjs for the runner: the sizes of the files that are Python. */
declare const __PYODIDE__: { files: Record<string, number> };

/** The program a language begins with: the one that searches until its time is up, so a run is worth watching. */
export function firstStarter(language: CodeLanguage): Starter {
  const mine = starters.filter((starter) => starter.language === language);
  return (mine.find((starter) => starter.id === 'search') ?? mine[0]) as Starter;
}

export interface Program {
  text: string;
  /** What the scoreboard calls it: the starter's name, a file's name, or nothing for the visitor's own text. */
  name: string;
  /** Whether it is a starter program, untouched. */
  isStarter: boolean;
}

/** The program in the editor: the visitor's text, or the starter while there is none. */
export function programOf(desk: Desk, language: CodeLanguage, lang: Lang): Program {
  const mine = desk.texts[language];
  if (mine === null) {
    const starter = firstStarter(language);
    return { text: starter.source, name: starter.title[lang], isStarter: true };
  }
  const starter = starters.find((each) => each.language === language && each.source === mine.text);
  return { text: mine.text, name: starter?.title[lang] ?? mine.name, isStarter: starter !== undefined };
}

/** The starters of a language, in the order a page offers them. */
export function startersOf(language: CodeLanguage): Starter[] {
  return starters.filter((starter) => starter.language === language);
}

/** Whether a text is the visitor's own work: one that replacing it would lose. */
export function isOwn(desk: Desk, language: CodeLanguage): boolean {
  const mine = desk.texts[language];
  return mine !== null && mine.text.trim() !== '' && !starters.some((starter) => starter.source === mine.text);
}

/** The size of Python's files in megabytes as they are stored: a host that compresses sends less. */
export function pythonMegabytes(): number {
  const bytes = Object.values(__PYODIDE__.files).reduce((sum, size) => sum + size, 0);
  return Math.max(1, Math.round(bytes / 1_000_000));
}
