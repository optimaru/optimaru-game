// The tests every game must pass, as one call. A game's own test file calls testGameContract with its model
// and a way to make a random answer; what only that game can know (its pinned boards, answers scored by
// hand, its moves) stays in the game's own tests. docs/adding-a-game.md says what is left to them.
//
// The engine here is the real one, under Node (createNodeEngine): the same modules the page runs.
import { describe, expect, it, vi } from 'vitest';
import { catalogEntry } from '@/games/catalog';
import type { Text } from '@/i18n';
import { locales } from '@/i18n';
import { dailyBoard, freeBoard } from '@/lib/board';
import { createNodeEngine } from '@/lib/engine/node';
import type { EngineModuleId } from '@/lib/engine/types';
import type { GameModel, Level } from '@/lib/game';
import { freeLevels, levelOf } from '@/lib/game';
import type { Rng } from '@/lib/rng';
import { createRng } from '@/lib/rng';
import { atLeastAsGood } from '@/lib/scoring';
import { bestSolve, parSolves } from '@/lib/testing/par';

export interface ContractCases<Instance, Answer> {
  /**
   * Some complete and valid answer of an instance, a different one for every state of `rng`. The engine and the
   * game must give each of them the same number.
   */
  randomAnswer(instance: Instance, rng: Rng): Answer;
  /** Values `readAnswer` must refuse for this instance, beside the plain nonsense that is tried anyway. */
  refused?(instance: Instance): unknown[];
  /**
   * For a game with `decisions`: whether an answer contains every decision of another one, looked at in the answers
   * themselves and not through the model's own functions.
   */
  holds?(instance: Instance, answer: Answer, keep: Answer): boolean;
  /** Boards per level. Default 3. */
  boards?: number;
  /** Random answers per board. Default 20. */
  answers?: number;
}

/** Freezes a value all the way down, so a change to it throws instead of passing unseen. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value) && !ArrayBuffer.isView(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) frozen(inner);
  }
  return value;
}

function throughJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value));
}

function expectText(text: Text, what: string): void {
  for (const lang of locales) {
    expect(text[lang].trim(), `${what} (${lang})`).not.toBe('');
    // The name is always lowercase (AGENTS.md).
    expect(text[lang], `${what} (${lang})`).not.toMatch(/Optimaru|OPTIMARU/);
  }
}

const nonsense: readonly unknown[] = [undefined, null, 0, -1, Number.NaN, 'x', '', true, { junk: [null] }, [[[]]]];

export function testGameContract<Instance, Answer, M extends EngineModuleId, L extends Level>(
  model: GameModel<Instance, Answer, M, L>,
  cases: ContractCases<Instance, Answer>
): void {
  const boards = cases.boards ?? 3;
  const answers = cases.answers ?? 20;
  const engine = createNodeEngine();
  const board = (level: L, k: number): Instance => frozen(model.generate(`contract/${level.id}/${k}`, level));

  describe(`${model.id} keeps the game contract`, () => {
    it('belongs to its catalog entry and has the levels it names', () => {
      expect(catalogEntry(model.id).module).toBe(model.module);
      const ids = model.levels.map((level) => level.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(levelOf(model, null).id).toBe(model.dailyLevel);
      expect(freeLevels(model).length).toBeGreaterThan(0);
      for (const level of model.levels) {
        // In addresses and storage keys.
        expect(level.id).toMatch(/^[a-z0-9-]+$/);
        expect(Number.isSafeInteger(level.parSteps) && level.parSteps > 0, `parSteps of ${level.id}`).toBe(true);
        const { parSeeds = 1 } = level;
        expect(Number.isInteger(parSeeds) && parSeeds >= 1 && parSeeds <= 16, `parSeeds of ${level.id}`).toBe(true);
        expectText(level.label, `label of ${level.id}`);
      }
    });

    it('says everything in both languages', () => {
      const { text } = model;
      expectText(text.build, 'build');
      expectText(text.polish, 'polish');
      expectText(text.measure, 'measure');
      expect(text.about.en.length).toBeGreaterThan(0);
      expect(text.about.ko).toHaveLength(text.about.en.length);
      text.about.en.forEach((en, i) => expectText({ en, ko: text.about.ko[i] ?? '' }, `about[${i}]`));
    });

    it('leads on to a page of this site, if anywhere', () => {
      const { next } = model.text;
      if (!next) return;
      expectText(next.text, 'next.text');
      expectText(next.label, 'next.label');
      // Below the language, as page() of src/lib/paths.ts takes it: no address, no language, no query.
      expect(next.path).toMatch(/^[a-z0-9-]+(\/[a-z0-9-]+)*\/?$/);
      expect(locales, 'the path begins below the language').not.toContain(next.path.split('/')[0]);
      expect(next.path.replace(/\/$/, ''), 'a game does not lead to itself').not.toBe(model.id);
      if (next.query) {
        for (const ref of [dailyBoard(model, '2026-12-26'), freeBoard(model, null, 'k3x9qf')]) {
          expect(next.query(ref)).toMatch(/^\?[^\s#]+$/);
        }
      }
    });

    for (const level of model.levels) {
      describe(`level ${level.id}`, () => {
        it('makes one board of one seed', () => {
          // A puzzle is made of its seed alone: neither chance nor the clock has a say.
          const chance = vi.spyOn(Math, 'random').mockImplementation(() => {
            throw new Error('A generator must draw from createRng(seed), never from Math.random.');
          });
          try {
            const seen = new Set<string>();
            for (let k = 0; k < boards; k++) {
              const instance = board(level, k);
              expect(model.generate(`contract/${level.id}/${k}`, level)).toEqual(instance);
              expect(throughJson(instance)).toEqual(instance);
              seen.add(JSON.stringify(instance));
            }
            expect(seen.size).toBe(boards);
          } finally {
            chance.mockRestore();
          }
        });

        it('starts with something to do and nothing wrong', () => {
          const instance = board(level, 0);
          const { complete, valid, broken } = model.evaluate(instance, frozen(model.emptyAnswer(instance)));
          expect({ complete, valid, broken }).toEqual({ complete: false, valid: true, broken: [] });
        });

        it('reads back the answers it stored, and nothing else', () => {
          const rng = createRng(`contract answers ${level.id}`);
          for (let k = 0; k < boards; k++) {
            const instance = board(level, k);
            for (const answer of [model.emptyAnswer(instance), cases.randomAnswer(instance, rng)]) {
              expect(model.readAnswer(instance, throughJson(answer))).toEqual(answer);
            }
            for (const raw of [...nonsense, ...(cases.refused?.(instance) ?? [])]) {
              expect(model.readAnswer(instance, raw), JSON.stringify(raw)).toBeNull();
            }
          }
        });

        it('scores an answer exactly as the engine does', async () => {
          const rng = createRng(`contract parity ${level.id}`);
          for (let k = 0; k < boards; k++) {
            const instance = board(level, k);
            const problem = model.toProblem(instance);
            for (let a = 0; a < answers; a++) {
              const answer = frozen(cases.randomAnswer(instance, rng));
              const evaluation = model.evaluate(instance, answer);
              expect(evaluation).toMatchObject({ complete: true, valid: true, broken: [] });
              const solution = model.toSolution(instance, answer);
              const score = await engine.score(model.module, problem, solution);
              expect(model.valueOf(score, instance), `the engine scores ${JSON.stringify(score)}`).toBe(
                evaluation.value
              );
              // There and back again is the same answer to the game.
              expect(model.evaluate(instance, model.fromSolution(instance, solution))).toEqual(evaluation);
              for (const lang of locales) {
                expect(model.format(evaluation.value as number, lang)).toMatch(/\d/);
                expect(model.format(evaluation.value as number, lang)).not.toMatch(/NaN|undefined|null/);
              }
            }
          }
        });

        it('has a par that is an answer of the game, and the same one every time', async () => {
          const instance = board(level, 0);
          const solves = await parSolves(model, instance, level, engine);
          const par = bestSolve(solves, model.better);
          expect(model.evaluate(instance, par.answer)).toMatchObject({ complete: true, valid: true, value: par.value });
          for (const { answer, value, result } of solves) {
            // What the engine says of an answer is what the game says of it, also when it is not a whole one.
            const evaluation = model.evaluate(instance, answer);
            expect(value).toBe(evaluation.complete && evaluation.valid ? evaluation.value : null);
            // Par and the answers on the way to it are stored and read back like the player's.
            for (const best of result.bests) {
              const onTheWay = model.fromSolution(instance, best.solution);
              expect(model.readAnswer(instance, throughJson(onTheWay))).toEqual(onTheWay);
              expect(() => model.evaluate(instance, onTheWay)).not.toThrow();
            }
          }
          // A par that a random answer beats would mean the game and the engine pull in opposite directions.
          const rng = createRng(`contract par ${level.id}`);
          for (let a = 0; a < answers; a++) {
            const { value } = model.evaluate(instance, cases.randomAnswer(instance, rng));
            expect(atLeastAsGood(par.value, value as number, model.better)).toBe(true);
          }
          // One of them once more, from an engine that has solved nothing before.
          const [again] = await parSolves(model, instance, { ...level, parSeeds: 1 }, createNodeEngine());
          const told = ({ result }: (typeof solves)[number]): unknown => [
            result.solution,
            result.bests.map((best) => best.step),
          ];
          expect(told(again!)).toEqual(told(solves[0]!));
        });

        const { decisions } = model;
        if (!decisions) return;

        it('takes an answer apart, decision by decision', () => {
          const rng = createRng(`contract decisions ${level.id}`);
          for (let k = 0; k < boards; k++) {
            const instance = board(level, k);
            const empty = model.emptyAnswer(instance);
            expect(decisions.count(instance, empty)).toBe(0);
            const answer = frozen(cases.randomAnswer(instance, rng));
            const count = decisions.count(instance, answer);
            expect(Number.isInteger(count) && count > 0, `count is ${count}`).toBe(true);
            expect(decisions.first(instance, answer, count)).toEqual(answer);
            expect(decisions.first(instance, answer, 0)).toEqual(empty);
            for (let j = 0; j <= count; j++) {
              const beginning = frozen(decisions.first(instance, answer, j));
              expect(decisions.count(instance, beginning)).toBe(j);
              expect(model.evaluate(instance, beginning)).toMatchObject({ valid: true, broken: [] });
              expect(model.readAnswer(instance, throughJson(beginning))).toEqual(beginning);
              const i = rng.int(0, j);
              expect(decisions.first(instance, beginning, i)).toEqual(decisions.first(instance, answer, i));
            }
            // Nothing decided is nothing fixed: "from here" is then par.
            expect(model.toProblem(instance, empty)).toEqual(model.toProblem(instance));
          }
        });

        it('fills in the rest around the decisions that stay', async () => {
          const { holds } = cases;
          if (!holds) throw new Error('A game with `decisions` tells the contract test what `holds` means.');
          const rng = createRng(`contract fill ${level.id}`);
          for (let k = 0; k < boards; k++) {
            const instance = board(level, k);
            const answer = frozen(cases.randomAnswer(instance, rng));
            const own = model.evaluate(instance, answer).value as number;
            const count = decisions.count(instance, answer);
            // One of the boards with everything kept, the others with some of it.
            const kept = k === 0 ? count : rng.int(1, count);
            const keep = frozen(decisions.first(instance, answer, kept));
            const solves = await parSolves(model, instance, level, engine, keep);
            for (const solve of solves) {
              const evaluation = model.evaluate(instance, solve.answer);
              expect(solve.value).toBe(evaluation.complete && evaluation.valid ? evaluation.value : null);
              expect(holds(instance, solve.answer, keep), `the answer contains the ${kept} decisions`).toBe(true);
              expect(model.readAnswer(instance, throughJson(solve.answer))).toEqual(solve.answer);
            }
            // The player's own answer is one way to go on from there, so there is one, and the engine's is no worse.
            const { value } = bestSolve(solves, model.better);
            expect(atLeastAsGood(value, own, model.better), `${value} with ${kept} kept, ${own} by hand`).toBe(true);
            // With everything kept there is nothing else to come out, unless something could still be added to it.
            if (kept === count && !decisions.isOpen?.(instance, answer)) expect(value).toBe(own);
          }
        });
      });
    }
  });
}
