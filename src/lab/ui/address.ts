// The address of the Lab names the open instance, so a link can be sent and "back" works:
//
//   /<lang>/lab/                              the first practice instance
//   /<lang>/lab/?instance=practice-200-7      another one
//   /<lang>/lab/?instance=XTW-n101            a published instance
//   /<lang>/lab/?file=my-instance             a file of the visitor's own, kept in this browser
//   /<lang>/lab/?board=<level>:<seed>         a board of the Dispatch game
//
// An address never starts a download or a run: it only says what the page should offer.
import { findInstance } from '@/lab';
import type { CatalogEntry } from '@/lab';
import type { Practice } from './practice';
import { firstPractice, practiceName, readPracticeName } from './practice';

export type Choice =
  | { kind: 'practice'; practice: Practice }
  | { kind: 'published'; entry: CatalogEntry }
  | { kind: 'file'; name: string }
  | { kind: 'board'; level: string; seed: string };

export interface Address {
  choice: Choice;
  /** What the address asked for when the Lab knows no such instance; the page then opens the first practice instance. */
  unknown: string | null;
}

/** A name out of an address goes back to the page as text: short, and without control characters. */
export function tidyName(value: string): string {
  return value.replace(/\p{C}/gu, '').trim().slice(0, 80);
}

export function readAddress(search: string): Address {
  const params = new URLSearchParams(search);
  const first: Choice = { kind: 'practice', practice: firstPractice };

  const board = tidyName(params.get('board') ?? '');
  const colon = board.indexOf(':');
  if (colon > 0 && colon < board.length - 1) {
    return { choice: { kind: 'board', level: board.slice(0, colon), seed: board.slice(colon + 1) }, unknown: null };
  }
  const file = tidyName(params.get('file') ?? '');
  if (file !== '') return { choice: { kind: 'file', name: file }, unknown: null };

  const name = tidyName(params.get('instance') ?? '');
  const asked = name || board;
  if (asked === '') return { choice: first, unknown: null };
  const practice = readPracticeName(asked);
  if (practice !== null) return { choice: { kind: 'practice', practice }, unknown: null };
  const entry = findInstance(asked);
  if (entry !== null) return { choice: { kind: 'published', entry }, unknown: null };
  return { choice: first, unknown: asked };
}

/** The query of a choice: "" for the instance the page opens with. */
export function addressOf(choice: Choice): string {
  const query = (key: string, value: string): string => `?${new URLSearchParams({ [key]: value })}`;
  switch (choice.kind) {
    case 'practice': {
      const name = practiceName(choice.practice);
      return name === practiceName(firstPractice) ? '' : query('instance', name);
    }
    case 'published':
      return query('instance', choice.entry.name);
    case 'file':
      return query('file', choice.name);
    case 'board':
      return query('board', `${choice.level}:${choice.seed}`);
  }
}

/** One word per choice: answers of a visit are kept under it, and two choices of the same instance are equal. */
export function choiceKey(choice: Choice): string {
  switch (choice.kind) {
    case 'practice':
      return practiceName(choice.practice);
    case 'published':
      return choice.entry.name;
    case 'file':
      return `file:${choice.name}`;
    case 'board':
      return `board:${choice.level}:${choice.seed}`;
  }
}
