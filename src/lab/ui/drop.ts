// Files from outside: dropped anywhere on the page (folders too), chosen in a dialog, or pasted as text.
import { useEffect, useRef, useState } from 'react';
import type { GivenFile } from './lab';

/** No instance, solution or program comes near this size: what is larger is not read at all. */
export const MOST_BYTES = 8_000_000;
/** A dropped folder may hold anything. The largest published set has 300 files. */
export const MOST_FILES = 1_000;

/** The names worth reading in a folder; files that were dropped by themselves are all read. */
const WORTH = /\.(vrp|vrptw|txt|sol|js|mjs|py)$/i;

interface Loose {
  file: File;
  /** Whether the visitor named this very file, or it lay in a folder. */
  inFolder: boolean;
}

/** All files of a drop. The browser empties the event after the handler returns, so the entries are taken at once. */
async function unpack(transfer: DataTransfer): Promise<Loose[]> {
  const items = [...transfer.items].filter((item) => item.kind === 'file');
  const entries = items.map((item) => item.webkitGetAsEntry?.() ?? null);
  if (entries.length === 0 || entries.every((entry) => entry === null || entry.isFile)) {
    return [...transfer.files].map((file) => ({ file, inFolder: false }));
  }
  const found: Loose[] = [];
  const walk = async (entry: FileSystemEntry, inFolder: boolean): Promise<void> => {
    if (found.length >= MOST_FILES || entry.name.startsWith('.')) return;
    if (entry.isFile) {
      if (inFolder && !WORTH.test(entry.name)) return;
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      found.push({ file, inFolder });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        // It hands over a hundred names at a time, and none when it is through.
        const some = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (some.length === 0) break;
        for (const each of some) await walk(each, true);
      }
    }
  };
  for (const entry of entries) if (entry !== null) await walk(entry, false);
  return found;
}

async function read(files: readonly Loose[]): Promise<GivenFile[]> {
  const given: GivenFile[] = [];
  for (const { file } of files.slice(0, MOST_FILES)) {
    // An empty text is refused by name, with the reason the parser gives.
    given.push({ name: file.name, text: file.size > MOST_BYTES ? '' : await file.text().catch(() => '') });
  }
  return given;
}

export function readFiles(files: FileList): Promise<GivenFile[]> {
  return read([...files].map((file) => ({ file, inFolder: false })));
}

function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') === true;
}

/** Takes files dropped anywhere on the page. True while files hang over it. */
export function useDrop(onFiles: (files: Promise<GivenFile[]>) => void): boolean {
  const [over, setOver] = useState(false);
  const take = useRef(onFiles);
  useEffect(() => {
    take.current = onFiles;
  }, [onFiles]);
  useEffect(() => {
    // Enter and leave come for every element on the way: the page is left when they are even.
    let depth = 0;
    const enter = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setOver(true);
    };
    const leave = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const hover = (event: DragEvent): void => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const drop = (event: DragEvent): void => {
      if (!carriesFiles(event) || !event.dataTransfer) return;
      event.preventDefault();
      depth = 0;
      setOver(false);
      take.current(unpack(event.dataTransfer).then(read));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', hover);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', hover);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return over;
}
