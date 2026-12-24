import { describe, expect, it } from 'vitest';
import type { Desk } from './desk';
import { DESK_KEY, emptyDesk, readDesk, writeDesk } from './desk';
import { firstStarter, isOwn, programOf, startersOf } from './programs';

function drawer(initial: Record<string, string> = {}) {
  const held = new Map(Object.entries(initial));
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => void held.set(key, value),
  };
}
const broken = {
  getItem: () => {
    throw new Error('denied');
  },
  setItem: () => {
    throw new Error('full');
  },
};
const mine: Desk = {
  language: 'python',
  texts: { javascript: null, python: { text: 'def solve(p, lab): ...', name: 'a.py' } },
};

describe('what the visitor wrote', () => {
  it('is there again on the next visit', () => {
    const storage = drawer();
    expect(writeDesk(storage, mine)).toBe(true);
    expect([...storage.held.keys()]).toEqual([DESK_KEY]);
    expect(readDesk(storage)).toEqual(mine);
  });

  it('a storage that is missing, denied, full or holds something else costs nothing', () => {
    for (const storage of [null, drawer(), broken, drawer({ [DESK_KEY]: '{' }), drawer({ [DESK_KEY]: '{"v":9}' })]) {
      expect(readDesk(storage)).toEqual(emptyDesk);
    }
    expect(readDesk(drawer({ [DESK_KEY]: '{"v":1,"language":"cobol","texts":{"python":{"text":5}}}' }))).toEqual(
      emptyDesk
    );
    expect(readDesk(drawer({ [DESK_KEY]: '{"v":1,"texts":null}' }))).toEqual(emptyDesk);
    expect(writeDesk(broken, mine)).toBe(false);
    expect(writeDesk(null, mine)).toBe(false);
  });
});

describe('the program in the editor', () => {
  it('is a starter that searches, until the visitor writes one', () => {
    for (const language of ['javascript', 'python'] as const) {
      const program = programOf(emptyDesk, language, 'en');
      expect(program).toEqual({ text: firstStarter(language).source, name: 'Local search', isStarter: true });
      expect(program.text).toMatch(/solve\(problem, lab\)/);
      expect(startersOf(language).length).toBeGreaterThan(1);
      expect(isOwn(emptyDesk, language)).toBe(false);
    }
  });

  it('knows a starter by its text, and the visitor’s own by the name of its file', () => {
    const [nearest] = startersOf('javascript');
    const loaded: Desk = {
      language: 'javascript',
      texts: { javascript: { text: nearest?.source ?? '', name: '' }, python: mine.texts.python },
    };
    expect(programOf(loaded, 'javascript', 'ko')).toMatchObject({ name: nearest?.title.ko, isStarter: true });
    expect(isOwn(loaded, 'javascript')).toBe(false);
    expect(programOf(loaded, 'python', 'en')).toEqual({ ...mine.texts.python, isStarter: false });
    expect(isOwn(loaded, 'python')).toBe(true);
    // An empty editor is nothing to lose.
    expect(isOwn({ ...loaded, texts: { ...loaded.texts, python: { text: ' \n', name: '' } } }, 'python')).toBe(false);
  });
});
