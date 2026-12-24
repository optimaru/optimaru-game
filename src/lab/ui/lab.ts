// The Lab's state: which instance is open, how it got here, what this browser keeps, and the answers of the visit. No
// React and no browser API in here (browser.ts hands them over), so every way through the page can be tested.
//
// Nothing is downloaded and nothing runs unless the visitor asked for it: an address only chooses. What an instance
// needs before it can be opened is a "place" the page shows: a file to be loaded, or to be dropped.
import { detectFormat, findInstance, parseSolution } from '@/lab';
import type { CatalogEntry, Instance, RulesId, SetId } from '@/lab';
import type { Address, Choice } from './address';
import { addressOf, choiceKey, readAddress, tidyName } from './address';
import { rulesOf } from './board';
import type { FileInfo, FileStore, KeptFile } from './files';
import { fileKey } from './files';
import { practiceFile, practiceName } from './practice';
import type { Ready, Recipe } from './prepare';
import type { Answer, Session, SessionOptions } from './session';
import { openSession } from './session';

/** What stands where the map is. */
export type Place =
  /** A published instance whose file is not in this browser. `failed`: why the last attempt to load it went wrong. */
  | { kind: 'offer'; entry: CatalogEntry; failed: unknown }
  /** A file of the visitor's own that this browser does not have (a link from another one). */
  | { kind: 'missing'; name: string }
  | { kind: 'loading'; name: string }
  | { kind: 'failed'; name: string; error: unknown }
  | { kind: 'open'; ready: Ready; session: Session; text: string };

export type Notice =
  /** The address asked for something the Lab does not know. */
  | { kind: 'unknown'; name: string }
  /** While many files are being read. */
  | { kind: 'reading'; done: number; total: number }
  /** What became of the files that were given. */
  | {
      kind: 'added';
      names: readonly string[];
      refused: readonly { name: string; error: unknown }[];
      /** False: this browser would not store them, so they are gone when the page is closed. */
      kept: boolean;
      /** Solutions of instances that are not open. Each is checked as soon as its instance is. */
      waiting: readonly Waiting[];
    };

/** A solution file that is named after another instance than the open one. */
export interface Waiting {
  /** The name of the file. */
  name: string;
  /** The name of its instance, and what opens it. */
  instance: string;
  choice: Choice;
}

export interface LabState {
  readonly choice: Choice;
  readonly place: Place;
  /** The files this browser keeps. */
  readonly files: readonly FileInfo[];
  readonly notice: Notice | null;
}

/** A file as the page got it: dropped, chosen or pasted. */
export interface GivenFile {
  name: string;
  text: string;
}

export interface Given {
  /** A solution that was checked and is on the board now. */
  solution: Answer | null;
  /** The list most of the added instances are in, when none of them was opened. */
  list: SetId | 'own' | null;
  /** A program for the editor. */
  program: { language: 'javascript' | 'python'; name: string; text: string } | null;
}

/** A board of the Dispatch game as an instance, or null when there is no such board. */
export type ReadBoard = (level: string, seed: string) => Promise<Ready | null>;

export interface LabEnvironment {
  files: FileStore;
  prepare(recipe: Recipe): Promise<Ready>;
  /** Downloads a published instance and hands over the text of its file. */
  download(entry: CatalogEntry, signal: AbortSignal): Promise<string>;
  /** The published instances this very site was built with. */
  onSite: ReadonlySet<string>;
  readBoard: ReadBoard;
  session: Pick<SessionOptions, 'drive' | 'runner' | 'later' | 'ticks'>;
  /** Lets the page draw between two pieces of work. */
  pause(): Promise<void>;
  /** Puts an address into the browser's bar. `replace`: without a step in its history. */
  setAddress(search: string, replace: boolean): void;
  now(): number;
}

export interface Lab {
  getState(): LabState;
  subscribe(listener: () => void): () => void;
  /** Reads the address: at the start, and when the visitor goes back or forward. */
  go(search: string): Promise<void>;
  /** Opens an instance the visitor picked. A published one that is on the public mirror is loaded. */
  choose(choice: Choice): Promise<void>;
  /** Loads the file an offer is about. */
  load(): Promise<void>;
  /** Takes files of any kind: instances, solutions, programs. */
  give(files: readonly GivenFile[]): Promise<Given>;
  /** Scores the open file by other rules. */
  setRules(rules: RulesId): Promise<void>;
  /** Forgets a file this browser keeps. */
  forget(key: string): Promise<void>;
  /** Opens the instance of the solution that waits for it, where it is checked at once if the file is at hand. */
  followSolution(): Promise<Answer | null>;
  dismiss(): void;
  close(): void;
}

/** The name in a file name: "XTW-n101" of "C:\\sols\\XTW-n101 (1).sol". */
export function stemOf(fileName: string): string {
  const base = fileName.split(/[\\/]/).at(-1) ?? '';
  return base
    .replace(/\.(vrp|vrptw|txt|sol|js|mjs|py)$/i, '')
    .replace(/\s*\(\d+\)$/, '')
    .trim();
}

/** What a file is, by what it holds; its name only decides about programs. */
export function kindOf({ name, text }: GivenFile): 'instance' | 'solution' | 'javascript' | 'python' {
  if (/\.py$/i.test(name)) return 'python';
  if (/\.m?js$/i.test(name)) return 'javascript';
  if (/^\s*route\s*#?\s*\d+\s*:/im.test(text)) return 'solution';
  if (/\.sol$/i.test(name) && detectFormat(text) === null) return 'solution';
  return 'instance';
}

/** What is kept of an instance while another one is open. */
interface Visit {
  answers: readonly Answer[];
}

export function createLab(environment: LabEnvironment): Lab {
  const { files, prepare } = environment;
  const listeners = new Set<() => void>();
  const visits = new Map<string, Visit>();
  /** The solutions that wait for their instance, by the key of the choice that opens it. */
  const waiting = new Map<string, GivenFile[]>();
  /** Which instance came in a file of which name: "day.sol" goes with "day.vrp", whatever that calls itself. */
  const broughtAs = new Map<string, Choice>();
  const first = readAddress('');
  let state: LabState = {
    choice: first.choice,
    place: { kind: 'loading', name: nameOf(first.choice) },
    files: [],
    notice: null,
  };
  /** Counts the openings: what an earlier one still brings is too late. */
  let turn = 0;
  let download: AbortController | null = null;

  const set = (news: Partial<LabState>): void => {
    state = { ...state, ...news };
    for (const listener of [...listeners]) listener();
  };

  const refresh = async (): Promise<void> => {
    set({ files: await files.list() });
  };

  /** Leaves the open instance: its runs end, its answers are remembered. */
  const leave = (): void => {
    download?.abort();
    download = null;
    const { place } = state;
    if (place.kind !== 'open') return;
    place.session.close();
    visits.set(visitKey(state.choice, place.ready.rules), { answers: place.session.getState().answers });
  };

  const show = (choice: Choice, ready: Ready, text: string): void => {
    const { instance, problem, baseline } = ready;
    const kept = visits.get(visitKey(choice, ready.rules))?.answers;
    const session = openSession({
      instance,
      rules: rulesOf(ready),
      problem,
      baseline,
      ...(kept ? { kept } : {}),
      ...environment.session,
    });
    for (const file of waiting.get(choiceKey(choice)) ?? []) session.addSolution(file.text, file.name);
    waiting.delete(choiceKey(choice));
    set({ choice, place: { kind: 'open', ready, session, text } });
  };

  /** Opens a choice. `asked`: the visitor picked it on the page, so its file may be loaded. */
  const open = async (choice: Choice, asked: boolean): Promise<void> => {
    leave();
    turn += 1;
    const mine = turn;
    const late = (): boolean => mine !== turn;
    const name = nameOf(choice);
    // A practice instance is there before anybody could read a word about it.
    set({ choice, place: { kind: 'loading', name } });
    try {
      switch (choice.kind) {
        case 'practice': {
          const text = practiceFile(choice.practice);
          const ready = await prepare({ text, fileName: `${name}.vrp`, rules: null });
          if (!late()) show(choice, ready, text);
          return;
        }
        case 'board': {
          const ready = await environment.readBoard(choice.level, choice.seed);
          if (late()) return;
          if (ready === null) {
            await open(first.choice, false);
            set({ notice: { kind: 'unknown', name } });
          } else show(choice, ready, '');
          return;
        }
        case 'file': {
          const file = await files.get(fileKey({ set: null, name: choice.name }));
          if (late()) return;
          if (file === null) {
            set({ place: { kind: 'missing', name } });
            return;
          }
          const ready = await prepare({ text: file.text, fileName: file.name, rules: file.rules });
          if (!late()) show(choice, ready, file.text);
          return;
        }
        case 'published': {
          const { entry } = choice;
          const kept = await files.get(entry.name);
          if (late()) return;
          if (kept !== null) {
            const ready = await prepare({ text: kept.text, fileName: `${name}.vrp`, rules: null });
            if (!late()) show(choice, ready, kept.text);
          } else if (environment.onSite.has(entry.name) || (asked && entry.set !== 'xtw')) await fetchFile(entry);
          else set({ place: { kind: 'offer', entry, failed: null } });
        }
      }
    } catch (error) {
      if (!late()) set({ place: { kind: 'failed', name, error } });
    }
  };

  const fetchFile = async (entry: CatalogEntry): Promise<void> => {
    turn += 1;
    const mine = turn;
    const choice: Choice = { kind: 'published', entry };
    const controller = new AbortController();
    download = controller;
    set({ choice, place: { kind: 'loading', name: entry.name } });
    try {
      const text = await environment.download(entry, controller.signal);
      if (mine !== turn) return;
      const ready = await prepare({ text, fileName: `${entry.name}.vrp`, rules: null });
      if (mine !== turn) return;
      show(choice, ready, text);
      // The next visit opens it without a request.
      if (!environment.onSite.has(entry.name)) {
        await files.put([keep(ready.instance, text, environment.now())]);
        await refresh();
      }
    } catch (error) {
      if (mine === turn) set({ place: { kind: 'offer', entry, failed: error } });
    }
  };

  /** The instance a solution is named after, if there is one of that name. */
  const homeOf = (stem: string): Choice | null => {
    if (stem === '') return null;
    const { choice, unknown } = readAddress(`?${new URLSearchParams({ instance: stem })}`);
    if (unknown === null) return choice;
    const own = state.files.find((file) => file.set === null && file.name === stem);
    return own === undefined ? (broughtAs.get(stem) ?? null) : choiceOf(own);
  };

  /**
   * Checks a solution on the open instance, or puts it by for the one it is named after: a file with the name of
   * another instance was hardly made for this one. Throws the parser's LabError.
   */
  const addSolution = (file: GivenFile): Answer | Waiting => {
    const { place, choice: here } = state;
    const stem = stemOf(file.name);
    const home = homeOf(stem) ?? here;
    if (place.kind === 'open' && (place.ready.instance.name === stem || choiceKey(home) === choiceKey(here))) {
      return place.session.addSolution(file.text, file.name);
    }
    parseSolution(file.text);
    const key = choiceKey(home);
    waiting.set(key, [...(waiting.get(key) ?? []).filter((other) => other.name !== file.name), file]);
    return { name: file.name, instance: nameOf(home), choice: home };
  };

  /** The solution a visitor brought last to the open instance. */
  const lastSolution = (): Answer | null => {
    const { place } = state;
    if (place.kind !== 'open') return null;
    return place.session.getState().answers.findLast((answer) => answer.source.kind === 'file') ?? null;
  };

  /** Takes instances. Says which list to look in when none of them was opened. */
  const addInstances = async (given: readonly GivenFile[]): Promise<Given['list']> => {
    const added: KeptFile[] = [];
    const refused: { name: string; error: unknown }[] = [];
    const before = turn;
    for (const [index, file] of given.entries()) {
      if (given.length > 3) set({ notice: { kind: 'reading', done: index, total: given.length } });
      try {
        // Parsed whole, so that only what can be opened is kept.
        const { instance } = await prepare({ text: file.text, fileName: stemOf(file.name), rules: null });
        const kept = keep(instance, file.text, environment.now());
        added.push(kept);
        broughtAs.set(stemOf(file.name), choiceOf(kept));
      } catch (error) {
        refused.push({ name: file.name, error });
      }
      await environment.pause();
    }
    const kept = added.length > 0 ? await files.put(added) : true;
    await refresh();
    const notice: Notice = { kind: 'added', names: added.map((file) => file.name), refused, kept, waiting: [] };

    // The one the page was waiting for, or the only one there is. Not when the visitor went elsewhere meanwhile.
    const { place, choice } = state;
    const awaited =
      place.kind === 'offer'
        ? added.find((file) => file.key === place.entry.name)
        : place.kind === 'missing'
          ? added.find((file) => file.set === null && file.name === place.name)
          : undefined;
    const target = awaited ?? (added.length === 1 ? added[0] : undefined);
    if (target !== undefined && before === turn) {
      const next = choiceOf(target);
      // The same file once more: what is on the board was made for its old text.
      if (choiceKey(next) === choiceKey(choice)) {
        leave();
        for (const rules of ['xtw', 'tenths'] as const) visits.delete(visitKey(next, rules));
        set({ place: { kind: 'loading', name: target.name } });
      }
      await open(next, false);
      environment.setAddress(addressOf(state.choice), choiceKey(next) === choiceKey(choice));
    }
    const quiet = target !== undefined && refused.length === 0 && kept && added.length === 1;
    set({ notice: quiet ? null : notice });
    if (target !== undefined || added.length === 0) return null;
    const lists = added.map((file) => file.set ?? 'own');
    const members = (list: Given['list']): number => lists.filter((each) => each === list).length;
    return lists.reduce((most, list) => (members(list) > members(most) ? list : most));
  };

  const lab: Lab = {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async go(search) {
      const { choice, unknown }: Address = readAddress(search);
      set({ notice: unknown === null ? null : { kind: 'unknown', name: unknown } });
      if (state.files.length === 0) void refresh();
      await open(choice, false);
    },
    async choose(choice) {
      set({ notice: null });
      environment.setAddress(addressOf(choice), choiceKey(choice) === choiceKey(state.choice));
      await open(choice, true);
    },
    async load() {
      const { place } = state;
      if (place.kind === 'offer') await fetchFile(place.entry);
    },
    async give(given) {
      const result: Given = { solution: null, program: null, list: null };
      const instances: GivenFile[] = [];
      const refused: { name: string; error: unknown }[] = [];
      set({ notice: null });
      const solutions: GivenFile[] = [];
      for (const file of given) {
        const kind = kindOf(file);
        if (kind === 'instance') instances.push(file);
        else if (kind === 'solution') solutions.push(file);
        else result.program = { language: kind, name: file.name, text: file.text };
      }
      // Instances first: a solution that came along may belong to one of them, and one that waits for its instance is
      // checked when that is opened.
      if (instances.length > 0) {
        const before = lastSolution()?.id;
        result.list = await addInstances(instances);
        const checked = lastSolution();
        if (checked !== null && checked.id !== before) result.solution = checked;
      }
      const elsewhere: Waiting[] = [];
      for (const file of solutions) {
        try {
          const taken = addSolution(file);
          if ('instance' in taken) elsewhere.push(taken);
          else result.solution = taken;
        } catch (error) {
          refused.push({ name: file.name, error });
        }
      }
      if (refused.length > 0 || elsewhere.length > 0) {
        const { notice } = state;
        const before = notice?.kind === 'added' ? notice : { names: [], refused: [], kept: true };
        const all = [...before.refused, ...refused];
        set({ notice: { kind: 'added', ...before, refused: all, waiting: elsewhere } });
      }
      return result;
    },
    async setRules(rules) {
      const { place, choice } = state;
      if (place.kind !== 'open' || choice.kind !== 'file' || place.ready.rules === rules) return;
      const file = await files.get(fileKey({ set: null, name: choice.name }));
      if (file !== null) await files.put([{ ...file, rules }]);
      else if (place.text === '') return;
      await open(choice, false);
      await refresh();
    },
    async forget(key) {
      await files.remove(key);
      await refresh();
    },
    async followSolution() {
      const { notice } = state;
      const [next] = notice?.kind === 'added' ? notice.waiting : [];
      if (next === undefined) return null;
      await lab.choose(next.choice);
      if (state.place.kind === 'open') return lastSolution();
      // Its file has to come first. The solution goes on waiting, and the page goes on saying so.
      set({ notice: { kind: 'added', names: [], refused: [], kept: true, waiting: [next] } });
      return null;
    },
    dismiss: () => set({ notice: null }),
    close() {
      leave();
      turn += 1;
      listeners.clear();
    },
  };
  return lab;
}

/** The name an instance is called by before its file is read. */
export function nameOf(choice: Choice): string {
  switch (choice.kind) {
    case 'practice':
      return practiceName(choice.practice);
    case 'published':
      return choice.entry.name;
    case 'file':
      return choice.name;
    case 'board':
      return `${choice.level}:${choice.seed}`;
  }
}

function visitKey(choice: Choice, rules: RulesId): string {
  return `${choiceKey(choice)}|${rules}`;
}

function keep(instance: Instance, text: string, added: number): KeptFile {
  const { set, n } = instance;
  const name = set === null ? tidyName(instance.name) || 'instance' : instance.name;
  return { key: fileKey({ set, name }), name, text, customers: n, set, rules: null, added };
}

/** The choice that opens a file of the store. */
export function choiceOf(file: Pick<FileInfo, 'name' | 'set'>): Choice {
  const entry = file.set === null ? null : findInstance(file.name);
  return entry === null ? { kind: 'file', name: file.name } : { kind: 'published', entry };
}

/** The published instances whose files are at hand, by name. */
export function atHand(files: readonly FileInfo[], onSite: ReadonlySet<string>): Set<string> {
  const names = new Set(onSite);
  for (const file of files) if (file.set !== null) names.add(file.name);
  return names;
}
