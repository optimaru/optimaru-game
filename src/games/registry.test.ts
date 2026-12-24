// The catalog and the registry name the same games. A new game is covered by this file without a line here.
import { describe, expect, it } from 'vitest';
import { locales } from '@/i18n';
import { catalog, catalogEntry } from './catalog';
import type { GameId } from './catalog';
import { games, loadGame } from './registry';

describe('the registry', () => {
  it('has every game that the catalog calls live', () => {
    for (const { id, status } of catalog) if (status === 'live') expect(Object.keys(games)).toContain(id);
  });

  for (const id of Object.keys(games) as GameId[]) {
    it(`loads ${id} as the game of its catalog entry`, async () => {
      const game = await loadGame(id);
      expect(game.model.id).toBe(id);
      expect(game.model.module).toBe(catalogEntry(id).module);
      expect(game.Board).toBeTypeOf('function');
      expect(game.aspect ?? 1).toBeGreaterThan(0);
      expect(game.wideAspect ?? 1).toBeGreaterThan(0);
    });
  }

  it('says which game is missing', async () => {
    const missing = catalog.find((entry) => !(entry.id in games));
    if (missing) await expect(loadGame(missing.id)).rejects.toThrow(missing.id);
  });
});

describe('the catalog', () => {
  it('names every game in both languages, in colours of their own', () => {
    expect(new Set(catalog.map((entry) => entry.id)).size).toBe(catalog.length);
    expect(new Set(catalog.map((entry) => entry.series)).size).toBe(catalog.length);
    for (const entry of catalog) {
      expect(entry.series).toBeGreaterThanOrEqual(1);
      expect(entry.series).toBeLessThanOrEqual(9);
      for (const lang of locales) {
        for (const words of [entry.title, entry.pitch, entry.problem]) expect(words[lang].trim()).not.toBe('');
      }
    }
  });

  it('refuses a game that does not exist', () => {
    expect(() => catalogEntry('solitaire' as GameId)).toThrow('solitaire');
  });
});
