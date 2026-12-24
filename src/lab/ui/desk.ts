// What the visitor wrote in the editor, kept in this browser's local storage under a key of its own: the text of each
// language and which one is open. Nothing else of the Lab is stored there (instance files are in IndexedDB, files.ts).
// Storage that is missing, full or holds something else is no problem: the text then lives as long as the page.
import type { CodeLanguage } from '../run/types.ts';

export const DESK_KEY = 'optimaru-play:lab';

export interface Desk {
  language: CodeLanguage;
  /** Null: the visitor has not changed the starter program. */
  texts: Record<CodeLanguage, DeskText | null>;
}

export interface DeskText {
  text: string;
  /** What it is called on the scoreboard: a file's name, or empty. */
  name: string;
}

export const emptyDesk: Desk = { language: 'javascript', texts: { javascript: null, python: null } };

type Drawer = Pick<Storage, 'getItem' | 'setItem'>;

function textOf(value: unknown): DeskText | null {
  const { text, name } = (value ?? {}) as Partial<Record<keyof DeskText, unknown>>;
  return typeof text === 'string' ? { text, name: typeof name === 'string' ? name.slice(0, 80) : '' } : null;
}

export function readDesk(storage: Drawer | null): Desk {
  try {
    const raw = storage?.getItem(DESK_KEY);
    if (!raw) return emptyDesk;
    const { v, language, texts } = JSON.parse(raw) as { v?: unknown; language?: unknown; texts?: unknown };
    if (v !== 1) return emptyDesk;
    const both = (texts ?? {}) as Partial<Record<CodeLanguage, unknown>>;
    return {
      language: language === 'python' ? 'python' : 'javascript',
      texts: { javascript: textOf(both.javascript), python: textOf(both.python) },
    };
  } catch {
    return emptyDesk;
  }
}

/** Returns whether it is stored now. */
export function writeDesk(storage: Drawer | null, desk: Desk): boolean {
  try {
    if (storage === null) return false;
    storage.setItem(DESK_KEY, JSON.stringify({ v: 1, ...desk }));
    return true;
  } catch {
    return false;
  }
}
