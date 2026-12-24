// The instance files a visitor gave the page, kept in this browser (IndexedDB) so that a set is dropped once and not on
// every visit. They go nowhere else. Where the browser has no such storage (some private windows), they live as long
// as the page does, and the page says so.
import type { RulesId, SetId } from '@/lab';

export interface KeptFile {
  /** Its key: see fileKey. */
  key: string;
  /** The instance's name: the published one, or the file's own. */
  name: string;
  text: string;
  customers: number;
  /** The set, when its data are a published instance's. */
  set: SetId | null;
  /** The rules the visitor chose for it, or null for the ones it gets by itself. */
  rules: RulesId | null;
  /** When it was added, in milliseconds since 1970. */
  added: number;
}

/** What a list shows; the text stays in the store until it is needed. */
export type FileInfo = Omit<KeptFile, 'text'>;

export interface FileStore {
  list(): Promise<FileInfo[]>;
  get(key: string): Promise<KeptFile | null>;
  /** Adds files, or replaces those with the same key. Resolves to whether they will be there on the next visit. */
  put(files: readonly KeptFile[]): Promise<boolean>;
  remove(key: string): Promise<void>;
}

/**
 * A published instance is kept under its published name, a file of the visitor's own under its own: a file that only
 * calls itself XTW-n101 never takes the place of the real one.
 */
export function fileKey({ set, name }: { set: SetId | null; name: string }): string {
  return set === null ? `own:${name}` : name;
}

function infoOf(file: KeptFile): FileInfo {
  const { key, name, customers, set, rules, added } = file;
  return { key, name, customers, set, rules, added };
}

export function memoryStore(): FileStore {
  const files = new Map<string, KeptFile>();
  return {
    list: async () => [...files.values()].map(infoOf),
    get: async (key) => files.get(key) ?? null,
    async put(added) {
      for (const file of added) files.set(file.key, file);
      return false;
    },
    async remove(key) {
      files.delete(key);
    },
  };
}

const DATABASE = 'optimaru-play-lab';
const TABLE = 'instances';

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    // Some browsers have the name and throw at the first use.
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const { result } = request;
      if (!result.objectStoreNames.contains(TABLE)) result.createObjectStore(TABLE, { keyPath: 'key' });
    };
    request.onsuccess = () => {
      const database = request.result;
      // Another tab with a newer version of the page must not wait for this one.
      database.onversionchange = () => database.close();
      resolve(database);
    };
    request.onerror = () => reject(request.error ?? new Error('IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB is blocked'));
  });
}

function wellFormed(value: unknown): value is KeptFile {
  const file = value as Partial<KeptFile> | null;
  return (
    typeof file === 'object' &&
    file !== null &&
    typeof file.key === 'string' &&
    typeof file.name === 'string' &&
    typeof file.text === 'string' &&
    typeof file.customers === 'number'
  );
}

/** The browser's store. Whatever goes wrong with it, the files of this visit are there: they are also held in memory. */
export function browserStore(open: () => Promise<IDBDatabase> = openDatabase): FileStore {
  const memory = memoryStore();
  let database: Promise<IDBDatabase> | null = null;

  const withTable = async <T>(mode: IDBTransactionMode, work: (table: IDBObjectStore) => Promise<T>): Promise<T> => {
    database ??= open();
    try {
      const transaction = (await database).transaction(TABLE, mode);
      const finished = new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB'));
        transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB'));
      });
      // Whoever awaits `work` hears of the failure; this keeps the other promise quiet.
      finished.catch(() => {});
      const result = await work(transaction.objectStore(TABLE));
      await finished;
      return result;
    } catch (error) {
      // The next use opens it afresh: a database can be closed under the page.
      database = null;
      throw error;
    }
  };

  return {
    async list() {
      const held = await memory.list();
      try {
        const files = (await withTable('readonly', (table) => done(table.getAll()))).filter(wellFormed).map(infoOf);
        const keys = new Set(files.map((file) => file.key));
        return [...files, ...held.filter((file) => !keys.has(file.key))];
      } catch {
        return held;
      }
    },
    async get(key) {
      const held = await memory.get(key);
      if (held !== null) return held;
      try {
        const file: unknown = await withTable('readonly', (table) => done(table.get(key)));
        return wellFormed(file) ? file : null;
      } catch {
        return null;
      }
    },
    async put(files) {
      try {
        await withTable('readwrite', async (table) => {
          await Promise.all(files.map((file) => done(table.put(file))));
        });
        for (const file of files) await memory.remove(file.key);
        return true;
      } catch {
        await memory.put(files);
        return false;
      }
    },
    async remove(key) {
      await memory.remove(key);
      try {
        await withTable('readwrite', (table) => done(table.delete(key)));
      } catch {
        // It was only in memory.
      }
    },
  };
}
