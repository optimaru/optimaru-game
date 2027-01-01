// What the end-to-end tests of the games share (tests/e2e/<game>.spec.ts, on Playwright): a `test` that fails on
// any console error and knows which day it is, the parts of the shell by name, taps and drags that are touches
// on a phone and a mouse on a desktop, and par as the engine gives it under Node.
//
//   import { expect, openGame, test } from '@/lib/testing/e2e';
//
//   test('a daily board', async ({ page }) => {
//     const shell = await openGame(page, 'en/round-trip/');
//     ...
//     await expect(shell.gap).toContainText('+12.3%');
//   });
import { expect, test as base } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { GameId } from '@/games/catalog';
import { catalog } from '@/games/catalog';
import type { DateKey } from '@/lib/daily';
import { addDays, featuredGame } from '@/lib/daily';
import { parUnderNode } from '@/lib/testing/par';
import { layoutMap } from '@/ui/routeMapPaint';
import type { MapNode } from '@/ui/routeMapPaint';

export { expect, parUnderNode };

export interface GameTestOptions {
  /** The visitor's date: a daily board is the same one whenever the tests run. Default 2026-12-26, board #3. */
  today: string;
  /** Problems a test causes on purpose, by what they say ("engine/routing" when it blocks the module). */
  expected: RegExp | null;
}

export const test = base.extend<GameTestOptions & { quiet: void }>({
  today: ['2026-12-26', { option: true }],
  expected: [null, { option: true }],
  quiet: [
    async ({ page, today, expected }, use) => {
      // The clock runs on from ten in the morning of that day.
      await page.context().clock.setSystemTime(new Date(`${today}T10:00:00Z`));
      const problems: string[] = [];
      const note = (problem: string): void => {
        if (!expected?.test(problem)) problems.push(problem);
      };
      page.on('console', (message) => {
        if (message.type() === 'error') note(`console: ${message.text()} ${message.location().url}`);
      });
      page.on('pageerror', (error) => note(`uncaught: ${error.message}`));
      page.on('requestfailed', (request) => {
        // A request that is cancelled because the visitor leaves the page did not fail (each browser has its word).
        const reason = request.failure()?.errorText ?? '';
        if (!/ERR_ABORTED|BINDING_ABORTED|cancelled/.test(reason)) note(`request: ${request.url()} ${reason}`);
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

/** The parts of a game's page (or of the board on the home page) that every game has. */
export interface ShellParts {
  /** The box the game draws its board in. */
  board: Locator;
  /** "#3 · Dec 26" on a daily board, the level's label in free play. */
  name: Locator;
  /** The player's number and optimaru's. `par` is there only once it may be seen; `sealed` until then. */
  mine: Locator;
  par: Locator;
  sealed: Locator;
  /** The whole status, for its words: progress, the rank, how long the engine took. */
  status: Locator;
  /** The live gap: squares, percentage, rank. */
  gap: Locator;
  hint: Locator;
  undo: Locator;
  redo: Locator;
  reset: Locator;
  /** "Optimize from here". Only a game whose model has `decisions` has it, and only on its own page. */
  ask: Locator;
  /** What is there while that is open. `value` stands on optimaru's side of the status. */
  fill: {
    value: Locator;
    back: Locator;
    take: Locator;
    /** Of an unfinished answer: what came out, in a sentence. */
    said: Locator;
    /** Of a finished one: the slider that says how many decisions stay, and the line about the costliest of them. */
    range: Locator;
    line: Locator;
  };
  /** "Give up" while building, "Show optimaru's answer" after the first try, "Finish" without an engine. */
  reveal: Locator;
  /** Ends the replay. */
  skip: Locator;
  /** The result card, its headline, and the text that is shared. */
  result: Locator;
  headline: Locator;
  shareText: Locator;
  copy: Locator;
  again: Locator;
  /** "Where did the gap open?": opens the slider for a look back at a finished attempt. */
  where: Locator;
  /** The way on to another page (GameText.next), under the result. Absent while the site has no such page. */
  next: Locator;
}

export function shellParts(page: Page): ShellParts {
  const part = (id: string): Locator => page.getByTestId(id);
  const tools = page.locator('.gs-tool');
  return {
    board: part('board'),
    name: part('board-name'),
    mine: part('mine'),
    par: part('par'),
    sealed: part('sealed'),
    status: part('status'),
    gap: part('gap'),
    hint: part('hint'),
    undo: tools.nth(0),
    redo: tools.nth(1),
    reset: tools.nth(2),
    ask: part('ask'),
    fill: {
      value: part('filled'),
      back: part('fill-back'),
      take: part('fill-take'),
      said: part('fill-said'),
      range: part('fill-range'),
      line: part('fill-line'),
    },
    reveal: part('reveal'),
    skip: part('skip'),
    result: part('result'),
    headline: part('result-head'),
    shareText: part('share-text'),
    copy: part('copy'),
    again: part('again'),
    where: part('where'),
    next: part('next'),
  };
}

/** Opens a page with a board on it and waits until the board can be played. */
export async function openGame(page: Page, address: string): Promise<ShellParts> {
  await page.goto(address);
  const shell = shellParts(page);
  await expect(shell.status).toBeVisible();
  await expect(shell.name).not.toHaveText('');
  return shell;
}

/** The line of the share text that starts with some words. */
export async function shareLine(shell: ShellParts, start: string): Promise<string | undefined> {
  return (await shell.shareText.textContent())?.split('\n').find((text) => text.startsWith(start));
}

/** The first day from `from` on that has this game on the home page, where the live games take turns. */
export function featuredDay(id: GameId, from: DateKey): DateKey {
  const live = catalog.filter((game) => game.status === 'live' && !game.download).map((game) => game.id);
  expect(live).toContain(id);
  let day = from;
  while (featuredGame(day, live) !== id) day = addDays(day, 1);
  return day;
}

export interface PagePoint {
  x: number;
  y: number;
}

const phones = new WeakMap<Page, Promise<boolean>>();

/** Whether the test runs as a device with a finger (asked once per page). */
function touches(page: Page): Promise<boolean> {
  let known = phones.get(page);
  if (!known) {
    known = page.evaluate(() => matchMedia('(pointer: coarse)').matches);
    phones.set(page, known);
  }
  return known;
}

/** A tap where the test runs as a phone, a click elsewhere. In pixels of the window. */
export async function press(page: Page, at: PagePoint): Promise<void> {
  if (await touches(page)) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

/**
 * Drags along points with a finger or with the mouse, a few steps to each. Playwright's own finger only taps. In
 * Chromium the drag goes through the browser's input events; elsewhere the part of the page under the first point
 * gets pointer events made here, which nothing can capture (`setPointerCapture` throws) and which scroll nothing.
 */
export async function drag(page: Page, points: readonly PagePoint[]): Promise<void> {
  const [from, ...rest] = points;
  if (!from) return;
  const way: PagePoint[] = [];
  let at = from;
  for (const to of rest) {
    for (let k = 1; k <= 6; k++) way.push({ x: at.x + ((to.x - at.x) * k) / 6, y: at.y + ((to.y - at.y) * k) / 6 });
    at = to;
  }
  if (!(await touches(page))) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const point of way) await page.mouse.move(point.x, point.y);
    await page.mouse.up();
  } else if (page.context().browser()?.browserType().name() === 'chromium') {
    const session = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: PagePoint[]): Promise<unknown> =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', [from]);
    for (const point of way) await touch('touchMove', [point]);
    await touch('touchEnd', []);
    await session.detach();
  } else {
    await page.evaluate(
      async ({ from, way }) => {
        const part = document.elementFromPoint(from.x, from.y);
        const finger = (type: string, { x, y }: { x: number; y: number }, buttons: number): void => {
          const pointer = {
            pointerId: 99,
            pointerType: 'touch',
            isPrimary: true,
            button: type === 'pointermove' ? -1 : 0,
          };
          const event = {
            bubbles: true,
            cancelable: true,
            composed: true,
            clientX: x,
            clientY: y,
            buttons,
            ...pointer,
          };
          part?.dispatchEvent(new PointerEvent(type, event));
        };
        finger('pointerdown', from, 1);
        for (const point of way) {
          await new Promise((frame) => requestAnimationFrame(frame));
          finger('pointermove', point, 1);
        }
        finger('pointerup', way.at(-1) ?? from, 0);
      },
      { from, way }
    );
  }
}

/**
 * The box of a part of the page once it stands still. A phase that begins or ends may scroll the page or change its
 * height, and a tap aimed before that lands somewhere else: a visitor waits for the page, a test has to be told.
 */
export async function restingBox(page: Page, part: Locator): Promise<PagePoint & { width: number; height: number }> {
  let last = await part.boundingBox();
  for (;;) {
    await page.evaluate(() => new Promise((frame) => requestAnimationFrame(frame)));
    const now = await part.boundingBox();
    if (!now) throw new Error('This part is not on the page.');
    if (last && now.x === last.x && now.y === last.y && now.width === last.width && now.height === last.height)
      return now;
    last = now;
  }
}

/**
 * Finds a RouteMap's field in the window, once it stands still, and returns where its points are. `scene` is the
 * part of the map's scene that places it. Ask again after anything that may have scrolled the page: a new board,
 * a reveal, another go.
 */
export async function findMap(
  page: Page,
  scene: { width: number; height: number; nodes: readonly MapNode[]; padding?: 'marks' | 'none' }
): Promise<(point: MapNode) => PagePoint> {
  const box = await restingBox(page, page.locator('.rmap-canvas'));
  const { scale, offsetX, offsetY } = layoutMap(
    { ...scene, routes: [], markers: [] },
    Math.round(box.width),
    Math.round(box.height)
  );
  return ({ x, y }) => ({ x: box.x + offsetX + x * scale, y: box.y + offsetY + y * scale });
}
