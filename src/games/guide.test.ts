// docs/adding-a-game.md is the way into this folder, so it has to stay true: the code it shows is code of the
// repository, the files and sections it points to are there, and it names all of the contract.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { model } from './round-trip/model';

const root = new URL('../../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');
const guide = read('docs/adding-a-game.md');

/** The indentation of a line; a blank line has none. */
const indent = (line: string): number => line.length - line.trimStart().length;

/** Where the lines stand in a file one after the other, all of them moved in by the same amount. */
function find(file: readonly string[], lines: readonly string[]): number {
  return file.findIndex((first, at) => {
    const by = ' '.repeat(Math.max(0, indent(first) - indent(lines[0]!)));
    return lines.every((line, i) => file[at + i] === (line === '' ? '' : by + line));
  });
}

describe('docs/adding-a-game.md', () => {
  const blocks = [...guide.matchAll(/^```(\w+)(?: (\S+))?\n(.*?)^```$/gms)].map(([, language, path, code]) => ({
    language: language!,
    path,
    code: code!.trimEnd(),
  }));

  it('says of all its code where it is from', () => {
    expect(blocks.length).toBeGreaterThan(5);
    for (const { language, path, code } of blocks) if (language !== 'sh') expect(path, code).toBeDefined();
  });

  for (const { path, code } of blocks) {
    if (!path) continue;
    it(`shows ${path} as it is: ${code.split('\n')[0]}`, () => {
      const file = read(path).split('\n');
      // A line "// ..." stands for something left out.
      for (const part of code.split(/^ *\/\/ \.\.\.\n/m)) {
        const lines = part.trimEnd().split('\n');
        expect(find(file, lines), `not in ${path}:\n${part}`).toBeGreaterThanOrEqual(0);
      }
    });
  }

  it('points to files and sections that exist', () => {
    const paths = [...guide.matchAll(/`((?:src|docs|tests|engine)\/[\w./[\]-]+)`/g)].map(([, path]) => path!);
    const links = [...guide.matchAll(/\]\(([^)]+)\)/g)].map(([, link]) => link!);
    expect(paths.length).toBeGreaterThan(5);
    expect(links.length).toBeGreaterThan(5);
    const sections = [...guide.matchAll(/^#+ (.+)$/gm)].map(
      ([, title]) =>
        `#${title!
          .toLowerCase()
          .replace(/[^\w -]/g, '')
          .replace(/ /g, '-')}`
    );
    for (const path of paths) expect(existsSync(new URL(path, root)), path).toBe(true);
    for (const link of links) {
      if (link.startsWith('#')) expect(sections).toContain(link);
      else expect(existsSync(new URL(link, new URL('docs/', root))), link).toBe(true);
    }
  });

  it('names every member of the contract', () => {
    for (const member of Object.keys(model)) expect(guide, member).toMatch(new RegExp(`\`${member}[\`(]`));
    for (const name of ['BoardProps', 'Game']) {
      const body = read('src/ui/game.ts').match(new RegExp(`interface ${name}<[^{]*\\{(.*?)^\\}`, 'ms'))?.[1] ?? '';
      const members = [...body.matchAll(/^ {2}(\w+)\??[(:]/gm)].map(([, member]) => member!);
      expect(members.length).toBeGreaterThanOrEqual(5);
      for (const member of members) expect(guide, member).toMatch(new RegExp(`\`${member}[\`(.]`));
    }
  });
});
