// Seat Plan on the built site, played the way visitors play it: with a mouse on the desktop project, with a finger on the
// phone project. The boards and the numbers they must show come from the game's own model, and optimaru's answer from the
// engine under Node, which must be the one the page computes.
import { catalog } from '../../src/games/catalog';
import { model } from '../../src/games/seat-plan/model';
import { names } from '../../src/games/seat-plan/names';
import type { SeatPlanInstance } from '../../src/games/seat-plan/plan';
import { isStuck, swapChange, swapped, turns, walking } from '../../src/games/seat-plan/plan';
import { locales } from '../../src/i18n';
import type { BoardRef } from '../../src/lib/board';
import { dailyBoard, freeBoard, readBoard } from '../../src/lib/board';
import { addDays, featuredGame } from '../../src/lib/daily';
import { levelOf } from '../../src/lib/game';
import { formatGap, gapTo } from '../../src/lib/scoring';
import type { ShellParts } from '../../src/lib/testing/e2e';
import { drag, expect, openGame, parUnderNode, press, restingBox, test } from '../../src/lib/testing/e2e';
import type { Page } from '@playwright/test';

const TODAY = '2026-12-26';
test.use({ today: TODAY });

/** A board of the model, and what its plans measure. */
function boardOf(board: BoardRef) {
  const level = levelOf(model, board.level);
  const instance = model.generate(board.seed, level);
  return {
    level,
    instance,
    metres: (rooms: readonly number[], lang: 'en' | 'ko' = 'en') => model.format(walking(instance, rooms), lang),
  };
}

/** A first try nobody would be proud of: every team takes the first room that is free. */
const inOrder = (instance: SeatPlanInstance): number[] => instance.teams.map((_, room) => room);

const room = (page: Page, index: number) => page.locator(`button.sp-room[data-room="${index}"]`);

/** The middle of a room in the window. */
async function middleOf(page: Page, index: number): Promise<{ x: number; y: number }> {
  const box = await restingBox(page, room(page, index));
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Taps rooms one after the other: seats the teams, or picks one up and swaps it. */
async function tapRooms(page: Page, rooms: readonly number[]): Promise<void> {
  for (const index of rooms) await press(page, await middleOf(page, index));
}

/** The names on the board, room by room. */
const seated = (page: Page): Promise<(string | null)[]> =>
  page.locator('.sp-tile').evaluateAll((tiles) => {
    const names: (string | null)[] = [];
    for (const tile of tiles) if (tile.dataset.room !== undefined) names[Number(tile.dataset.room)] = tile.textContent;
    return Array.from(names, (name) => name ?? null);
  });

/** The same as the model has it. */
function namesIn(instance: SeatPlanInstance, rooms: readonly number[], lang: 'en' | 'ko' = 'en'): string[] {
  return instance.teams.map((_, index) => names[lang][instance.teams[rooms.indexOf(index)]!]!);
}

/** The line of the share text that starts with some words. */
const line = async (shell: ShellParts, start: string): Promise<string | undefined> =>
  (await shell.shareText.textContent())?.split('\n').find((text) => text.startsWith(start));

/** The swap that saves the most. */
function bestSwap(instance: SeatPlanInstance, rooms: readonly number[]): { a: number; b: number; change: number } {
  let best = { a: 0, b: 0, change: Infinity };
  for (let a = 0; a < rooms.length; a++) {
    for (let b = a + 1; b < rooms.length; b++) {
      const change = swapChange(instance, rooms, a, b);
      if (change < best.change) best = { a, b, change };
    }
  }
  return best;
}

const daily = boardOf(dailyBoard(model, TODAY));

for (const lang of locales) {
  test(`the daily board, from the first tap to the shared text (${lang})`, async ({
    page,
    context,
    baseURL,
    browserName,
  }) => {
    // Only Chromium asks before a page may write to the clipboard.
    const permissions = ['clipboard-read', ...(browserName === 'chromium' ? ['clipboard-write'] : [])];
    // Playwright cannot let a page of Firefox read the clipboard.
    if (browserName !== 'firefox') await context.grantPermissions(permissions);
    const { instance, level, metres } = daily;
    const plan = inOrder(instance);
    const par = await parUnderNode(model, instance, level);
    const first = gapTo(walking(instance, plan), par.value, model.better);
    expect(first.outcome).toBe('behind');

    const shell = await openGame(page, `${lang}/seat-plan/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(lang === 'en' ? 'Seat Plan' : '자리 배치');
    await expect(shell.name).toHaveText(lang === 'en' ? '#3 \u00b7 Dec 26' : '#3 \u00b7 12월 26일');

    // The number runs along from the second team on. optimaru's stays sealed, whether it is done or not.
    await tapRooms(page, plan.slice(0, 4));
    await expect(shell.mine).toHaveText(metres(plan.slice(0, 4), lang));
    await expect(shell.sealed).toBeVisible();
    await expect(shell.par).toHaveCount(0);
    await expect(shell.gap).toHaveCount(0);
    // A room that is taken takes nobody else.
    await tapRooms(page, [0]);
    await expect(shell.status).toContainText(lang === 'en' ? '4 of 9' : '9');
    await expect(shell.mine).toHaveText(metres(plan.slice(0, 4), lang));

    // Eight taps: the last team gets the room that is left. The first try is recorded and the gap appears.
    await tapRooms(page, plan.slice(4, 8));
    await expect(shell.mine).toHaveText(metres(plan, lang));
    await expect(shell.par).toHaveText(model.format(par.value, lang), { timeout: 30_000 });
    await expect(shell.gap).toContainText(formatGap(first.ratio, lang));
    await expect.poll(() => seated(page)).toEqual(namesIn(instance, plan, lang));

    // The first polishing move: one team is picked up, the second tap swaps.
    const { a, b, change } = bestSwap(instance, plan);
    expect(change).toBeLessThan(0);
    await tapRooms(page, [plan[a]!]);
    await expect(page.locator(`.sp-tile[data-room="${plan[b]}"]`)).toContainText(`\u2212${-change}`);
    await tapRooms(page, [plan[b]!]);
    const polished = swapped(plan, a, b);
    await expect(shell.mine).toHaveText(metres(polished, lang));
    await expect(shell.hint).toContainText(lang === 'en' ? `${-change} m less` : `${-change} m 줄어듦`);
    await expect.poll(() => seated(page)).toEqual(namesIn(instance, polished, lang));

    // The reveal: optimaru's steps play over the player's plan, then the card.
    const last = gapTo(walking(instance, polished), par.value, model.better);
    await shell.reveal.click();
    await expect(shell.result).toBeVisible({ timeout: 20_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', last.outcome);
    await expect(page.getByTestId('result-mine')).toHaveText(metres(polished, lang));
    await expect(page.getByTestId('result-par')).toHaveText(model.format(par.value, lang));
    await expect(page.getByTestId('result-gap')).toHaveText(formatGap(last.ratio, lang));

    // The board shows optimaru's plan, turned the way that agrees best with the player's.
    const shown = turns(instance.rows).map((turn) =>
      namesIn(
        instance,
        par.answer.rooms.map((at) => turn[at]!),
        lang
      )
    );
    expect(shown.map(String)).toContain(String(await seated(page)));
    const agreeing = (plan: readonly (string | null)[]): number =>
      plan.filter((name, index) => name === namesIn(instance, polished, lang)[index]).length;
    expect(agreeing(await seated(page))).toBe(Math.max(...shown.map(agreeing)));

    // What is shared: the attempt in a few lines, ending with the link to this very board.
    const text = (await shell.shareText.textContent())!.split('\n');
    expect(text[0]).toBe(`optimaru play \u00b7 ${lang === 'en' ? 'Seat Plan' : '자리 배치'} #3`);
    expect(text.join('\n')).toContain(formatGap(last.ratio, lang));
    expect(text.at(-1)).toBe(new URL(`${lang}/seat-plan/?d=${TODAY}&vs=${walking(instance, polished)}`, baseURL).href);
    await shell.copy.click();
    await expect(shell.result).toContainText(lang === 'en' ? 'Copied.' : '복사했습니다.');
    if (browserName !== 'firefox') {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text.join('\n'));
    }
  });
}

test('a click counts although the team slides under the mouse in the middle of it', async ({ page, isMobile }) => {
  test.skip(isMobile, 'A finger does not hover.');
  const { metres } = daily;
  const shell = await openGame(page, 'en/seat-plan/');
  const plan = [4, 1, 0];
  for (const index of plan) {
    const at = await middleOf(page, index);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    // The waiting team comes to the room that is pointed at.
    await expect(page.locator('.sp-tile[data-waiting]')).toHaveAttribute('data-room', String(index));
    await page.waitForTimeout(350);
    await page.mouse.up();
  }
  await expect(shell.status).toContainText('3 of 9');
  await expect(shell.mine).toHaveText(metres(plan));
});

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('a team is dragged into a room, and onto another team', async ({ page }) => {
    const { instance, metres } = daily;
    const shell = await openGame(page, 'en/seat-plan/');
    /** The middle of the team that moves in next. */
    const lobby = async (): Promise<{ x: number; y: number }> => {
      const box = await restingBox(page, page.locator('.sp-tile[data-waiting]'));
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    // The waiting team is dragged in; one that already has a room stays where it is while others move in, and what a
    // finger drags there is the page.
    await drag(page, [await lobby(), await middleOf(page, 4)]);
    await expect(shell.status).toContainText('1 of 9');
    await drag(page, [await middleOf(page, 4), await middleOf(page, 0)]);
    await expect(shell.status).toContainText('1 of 9');
    // Dropped on a team, or outside of the floor, it goes back to the lobby.
    await drag(page, [await lobby(), await middleOf(page, 4)]);
    const from = await lobby();
    await drag(page, [from, { x: from.x, y: from.y - 8 }]);
    await expect(shell.status).toContainText('1 of 9');

    const plan = [4, 0, 1, 2, 3, 5, 6, 7, 8];
    await tapRooms(page, plan.slice(1, 8));
    await expect(shell.mine).toHaveText(metres(plan));

    // One team dragged onto another: they change places.
    const { a, b, change } = bestSwap(instance, plan);
    await drag(page, [await middleOf(page, plan[a]!), await middleOf(page, plan[b]!)]);
    const polished = swapped(plan, a, b);
    await expect(shell.mine).toHaveText(metres(polished));
    await expect(shell.hint).toContainText(`${-change} m less`);
    expect(await seated(page)).toEqual(namesIn(instance, polished));

    // Undo and redo, by button and by key.
    await shell.undo.click();
    await expect(shell.mine).toHaveText(metres(plan));
    await shell.redo.click();
    await expect(shell.mine).toHaveText(metres(polished));
    await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.mine).toHaveText(metres(plan));

    // Dropped on its own room: nothing happens, and nothing stays in the hand.
    const at = await middleOf(page, 0);
    await drag(page, [at, { x: at.x + 20, y: at.y + 10 }]);
    await expect(shell.mine).toHaveText(metres(plan));
    await expect(page.locator('.sp-change')).toHaveCount(0);

    // A tap beside the rooms puts down what was picked up.
    await tapRooms(page, [2]);
    await expect(page.locator('.sp-change')).toHaveCount(8);
    await tapRooms(page, [2]);
    await expect(page.locator('.sp-change')).toHaveCount(0);
  });

  test('the board says when no single swap helps any more', async ({ page }) => {
    const { instance, metres } = daily;
    const par = await parUnderNode(model, instance, daily.level);
    /** Taking the best swap every time: the rooms to tap, and the plan it ends at. */
    const greedy = (start: number[]): { start: number[]; taps: number[]; plan: number[] } => {
      const taps: number[] = [];
      let plan = start;
      while (!isStuck(instance, plan)) {
        const { a, b } = bestSwap(instance, plan);
        taps.push(plan[a]!, plan[b]!);
        plan = swapped(plan, a, b);
      }
      return { start, taps, plan };
    };
    // From most first tries that ends at a plan that is not the best one: there the puzzle begins.
    const { start, taps, plan } = inOrder(instance)
      .map((shift) => greedy(inOrder(instance).map((at) => (at + shift) % 9)))
      .find((end) => end.taps.length > 0 && walking(instance, end.plan) > par.value)!;

    const shell = await openGame(page, 'en/seat-plan/');
    await tapRooms(page, start.slice(0, 8));
    await expect(shell.board).toContainText('walks a day');
    await expect(shell.board).not.toContainText('No single swap helps any more');
    await tapRooms(page, taps);
    await expect(shell.mine).toHaveText(metres(plan));
    await expect(shell.board).toContainText('No single swap helps any more');
    await expect(shell.hint).toContainText('Try one that costs a little');
    // Every other team says that swapping it with the first one costs something, or nothing.
    await tapRooms(page, [0]);
    const changes = await page.locator('.sp-change').allTextContents();
    expect(changes).toHaveLength(8);
    expect(changes.every((change) => /^(\+\d+|\u00b10)$/.test(change))).toBe(true);
  });

  test('optimaru seats the rest around the teams that have a room', async ({ page }) => {
    const { instance, level, metres } = daily;
    const rooms = [4, 1, 3, 0];
    const rest = await parUnderNode(model, instance, level, undefined, { rooms });
    const shell = await openGame(page, 'en/seat-plan/');
    await tapRooms(page, rooms);
    await shell.ask.click();
    await expect(shell.fill.value).toHaveText(metres(rest.answer.rooms), { timeout: 30_000 });
    await expect(shell.fill.said).toHaveText(
      `With your 4 decisions kept, the best optimaru found is ${metres(rest.answer.rooms)}.`
    );
    // The four are where they were, and it can be told whose the others are.
    await expect.poll(() => seated(page)).toEqual(namesIn(instance, rest.answer.rooms));
    const theirs = page.locator('.sp-tile[data-by="theirs"]');
    await expect(theirs).toHaveCount(5);
    const nameOf = (team: number): string => names.en[instance.teams[team]!]!;
    await expect(shell.board).toContainText(`Yours up to ${nameOf(3)}, then optimaru's`);

    // Back: the board as it was, with the same team next.
    await shell.fill.back.click();
    await expect(theirs).toHaveCount(0);
    await expect(shell.mine).toHaveText(metres(rooms));
    await expect(page.locator('.sp-tile[data-room]')).toHaveCount(4);
    await expect(page.locator('.sp-tile[data-waiting]')).toHaveText(nameOf(4));

    // Taken, it is on the board, as one step that can be undone.
    await shell.ask.click();
    await shell.fill.take.click();
    await expect(shell.mine).toHaveText(metres(rest.answer.rooms));
    await expect.poll(() => seated(page)).toEqual(namesIn(instance, rest.answer.rooms));
    await expect(theirs).toHaveCount(0);
    await shell.undo.click();
    await expect(shell.mine).toHaveText(metres(rooms));
    await expect(page.locator('.sp-tile[data-waiting]')).toHaveText(nameOf(4));
  });

  test('a finished plan is taken back team by team, to see where the gap opened', async ({ page }) => {
    const { instance, level } = daily;
    const plan = inOrder(instance);
    // What comes out when only the first k teams stay, for every k.
    const values: number[] = [];
    for (let k = 0; k <= plan.length; k++) {
      values.push((await parUnderNode(model, instance, level, undefined, { rooms: plan.slice(0, k) })).value);
    }
    expect(values.at(-1)).toBe(walking(instance, plan));
    const costs = plan.map((_, k) => values[k + 1]! - values[k]!);
    const most = costs.indexOf(Math.max(...costs));

    const shell = await openGame(page, 'en/seat-plan/');
    await tapRooms(page, plan.slice(0, 8));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.ask.click();
    await expect(shell.fill.line).toHaveText(
      `The largest gap came at decision ${most + 1}: +${model.format(costs[most]!, 'en')}.`,
      { timeout: 30_000 }
    );
    // Step by step with the keyboard, from the whole plan on. The first k teams stay, and the last of them is marked.
    await expect(shell.fill.range).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.locator('.sp-tile[data-by="theirs"]')).toHaveCount(0);
    for (let k = plan.length - 1; k >= 0; k--) {
      await page.keyboard.press('ArrowLeft');
      await expect(shell.fill.value).toHaveText(model.format(values[k]!, 'en'));
      await expect(page.locator('.sp-tile[data-by="theirs"]')).toHaveCount(plan.length - k);
      const now = await seated(page);
      expect(now.every((name) => name !== null)).toBe(true);
      for (let team = 0; team < k; team++) expect(now[plan[team]!]).toBe(names.en[instance.teams[team]!]);
      await expect(page.locator('.sp-tile[data-last]')).toHaveCount(k > 0 ? 1 : 0);
      if (k > 0) await expect(page.locator('.sp-tile[data-last]')).toHaveText(names.en[instance.teams[k - 1]!]!);
    }
    // Escape closes it, and the player's plan is there.
    await page.keyboard.press('Escape');
    await expect(shell.fill.range).toHaveCount(0);
    await expect.poll(() => seated(page)).toEqual(namesIn(instance, plan));
  });

  test('a tie ends the board by itself, and the page knows that no plan is shorter', async ({ page }) => {
    const { instance, level } = daily;
    const par = await parUnderNode(model, instance, level);
    const shell = await openGame(page, 'en/seat-plan/');
    // optimaru's plan turned upside down is the same plan.
    const half = turns(instance.rows)[3]!;
    await tapRooms(page, par.answer.rooms.map((at) => half[at]!).slice(0, 8));
    await expect(shell.headline).toHaveText('You tied optimaru.', { timeout: 30_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'tie');
    await expect(shell.reveal).toHaveCount(0);
    await expect(shell.board).toContainText('The same plan \u00b7 No plan is shorter');
    expect(await line(shell, 'first try')).toMatch(/0\.0%\s+\u25a0{5}\s+tied optimaru$/);

    // The way on is there as soon as the site has that page, and not before.
    const open = catalog.some((game) => game.id === 'shop-floor' && game.status === 'live');
    await expect(shell.next).toHaveCount(open ? 1 : 0);
    if (open) await expect(shell.next.getByRole('link')).toHaveAttribute('href', /\/en\/shop-floor\/$/);
  });

  test('giving up in the middle shows the whole plan beside the rooms that were filled', async ({ page }) => {
    const { instance } = daily;
    const shell = await openGame(page, 'en/seat-plan/');
    await tapRooms(page, [4, 1, 0]);
    // The first press asks, the second one means it.
    await shell.reveal.click();
    await shell.reveal.click();
    await expect(shell.result).toBeVisible({ timeout: 30_000 });
    expect((await seated(page)).filter((name) => name !== null)).toHaveLength(instance.teams.length);
    await page.getByRole('button', { name: 'Mine' }).click();
    expect((await seated(page)).filter((name) => name !== null)).toHaveLength(3);
  });

  test('a refresh in the middle restores the board and its undo steps', async ({ page }) => {
    const { instance, metres } = daily;
    const plan = inOrder(instance);
    let shell = await openGame(page, 'en/seat-plan/');
    await tapRooms(page, plan.slice(0, 5));
    await expect(shell.status).toContainText('5 of 9');
    await page.reload();
    shell = await openGame(page, 'en/seat-plan/');
    await expect(shell.status).toContainText('5 of 9');
    await expect(shell.mine).toHaveText(metres(plan.slice(0, 5)));
    expect((await seated(page)).slice(0, 5)).toEqual(namesIn(instance, plan).slice(0, 5));
    await shell.undo.click();
    await expect(shell.mine).toHaveText(metres(plan.slice(0, 4)));

    // It goes on from there, and a finished board stays finished.
    await tapRooms(page, plan.slice(4, 8));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    await page.reload();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(metres(plan));
  });

  test('a finger whose end nobody tells of does not block the board', async ({ page }) => {
    const { instance, metres } = daily;
    const plan = inOrder(instance);
    const shell = await openGame(page, 'en/seat-plan/');
    await tapRooms(page, plan.slice(0, 8));
    // What a system gesture can leave behind: a pointer that went down on a team, and neither came up nor was taken away.
    await page.evaluate(
      ({ x, y }) => {
        const lost = { bubbles: true, isPrimary: true, pointerId: 77, pointerType: 'touch', clientX: x, clientY: y };
        document.elementFromPoint(x, y)?.dispatchEvent(new PointerEvent('pointerdown', lost));
      },
      await middleOf(page, 3)
    );
    await tapRooms(page, [0, 8]);
    await expect(shell.mine).toHaveText(metres(swapped(plan, 0, 8)));
  });

  test('free play: the address is the board', async ({ page }) => {
    const small = boardOf(freeBoard(model, '6', 'k3x9qf'));
    const shell = await openGame(page, 'en/seat-plan/?seed=k3x9qf&level=6');
    await expect(shell.name).toHaveText('6 rooms');
    await expect(page.locator('button.sp-room')).toHaveCount(6);
    await tapRooms(page, [1, 4, 0]);
    await expect(shell.mine).toHaveText(small.metres([1, 4, 0]));

    // Another size is another board with an address of its own, and Back is the board before, as it was left.
    await page.getByRole('button', { name: '12 rooms' }).click();
    await expect(page).toHaveURL(/\?seed=[a-z0-9]{6}&level=12$/);
    await expect(shell.name).toHaveText('12 rooms');
    const { board } = readBoard(model, new URL(page.url()).search, TODAY);
    const large = boardOf(board);
    const plan = inOrder(large.instance);
    await tapRooms(page, plan.slice(0, 11));
    await expect(shell.mine).toHaveText(large.metres(plan));
    await expect(shell.par).toHaveText(
      model.format((await parUnderNode(model, large.instance, large.level)).value, 'en'),
      { timeout: 30_000 }
    );
    await page.goBack();
    await expect(shell.name).toHaveText('6 rooms');
    await expect(shell.mine).toHaveText(small.metres([1, 4, 0]));

    await page.getByTestId('daily').click();
    await expect(shell.name).toHaveText('#3 \u00b7 Dec 26');
    expect(new URL(page.url()).search).toBe('');
  });

  test('a friend\u2019s link opens their board and says how they did', async ({ page }) => {
    const past = boardOf(dailyBoard(model, '2026-12-24'));
    const plan = inOrder(past.instance);
    const par = await parUnderNode(model, past.instance, past.level);
    const theirs = walking(past.instance, plan);
    const shell = await openGame(page, `en/seat-plan/?d=2026-12-24&vs=${theirs}`);
    await expect(shell.name).toHaveText('#1 \u00b7 Dec 24');
    const percent = formatGap(gapTo(theirs, par.value, 'lower').ratio, 'en').replace('+', '');
    await expect(page.getByText(`A friend finished ${percent} behind optimaru.`)).toBeVisible({ timeout: 30_000 });
  });

  test('the keyboard alone plays a whole board', async ({ page }) => {
    const { instance, metres } = boardOf(freeBoard(model, '6', 'arrows'));
    const shell = await openGame(page, 'en/seat-plan/?seed=arrows&level=6');
    const label = (): Promise<string | null | undefined> =>
      page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    const nameOf = (team: number): string => names.en[instance.teams[team]!]!;
    // One stop of the Tab key for the whole floor; the arrows move on it, and not beyond it.
    await expect(page.locator('button.sp-room[tabindex="0"]')).toHaveCount(1);
    await page.locator('button.sp-room[tabindex="0"]').focus();
    expect(await label()).toContain(`Row 1, column 1, empty: put ${nameOf(0)} here`);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowLeft');
    expect(await label()).toContain('Row 1, column 1');

    // Along the rows, there and back:  0 1 2 5 4 (3).
    const plan = [0, 1, 2, 5, 4, 3];
    await page.keyboard.press('Enter');
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft']) {
      await page.keyboard.press(key);
      await page.keyboard.press(key === 'ArrowDown' ? 'Space' : 'Enter');
    }
    await expect(shell.mine).toHaveText(metres(plan));
    expect(await label()).toContain(`Row 2, column 2: ${nameOf(4)}, pick up. Walks to`);

    // Picked up, put down again, picked up and swapped with the team above.
    await page.keyboard.press('Enter');
    await expect(shell.hint).toContainText(`${nameOf(4)} is picked up`);
    await page.keyboard.press('Escape');
    await expect(shell.hint).not.toContainText('picked up');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowUp');
    const change = swapChange(instance, plan, 4, 1);
    const said = change === 0 ? 'the same walking' : `${Math.abs(change)} m ${change < 0 ? 'less' : 'more'}`;
    expect(await label()).toBe(`Row 1, column 2: ${nameOf(1)}, swap with ${nameOf(4)}: ${said}`);
    await page.keyboard.press('Enter');
    await expect(shell.mine).toHaveText(metres(swapped(plan, 4, 1)));
    await shell.reveal.focus();
    await page.keyboard.press('Enter');
    // The button is gone: the focus goes on to the card.
    await expect(shell.headline).toBeFocused();
  });

  test('the board on the home page is the same board', async ({ page, context }) => {
    // The home page shows another game every day: a day of Seat Plan's, if it is open.
    const live = catalog.filter((game) => game.status === 'live' && !game.download).map((game) => game.id);
    test.skip(!live.includes('seat-plan'), 'Seat Plan is not open yet.');
    let day = TODAY;
    while (featuredGame(day, live) !== 'seat-plan') day = addDays(day, 1);
    await context.clock.setSystemTime(new Date(`${day}T10:00:00`));
    const { instance, metres } = boardOf(dailyBoard(model, day));
    const plan = inOrder(instance);

    const home = await openGame(page, 'en/');
    await tapRooms(page, plan.slice(0, 4));
    await expect(home.mine).toHaveText(metres(plan.slice(0, 4)));
    // What is begun here goes on there.
    await page.getByRole('link', { name: 'Open the game' }).click();
    const shell = await openGame(page, 'en/seat-plan/');
    await expect(shell.mine).toHaveText(metres(plan.slice(0, 4)));
    await tapRooms(page, plan.slice(4, 8));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
  });
});

test.describe('when the engine cannot start', () => {
  test.use({ expected: /engine\/qap|ERR_FAILED/, contextOptions: { reducedMotion: 'reduce' } });

  test('the board is played all the same, and nothing is compared', async ({ page }) => {
    await page.route('**/engine/qap.*', (route) => route.abort());
    const { instance, metres } = daily;
    const plan = inOrder(instance);
    const shell = await openGame(page, 'en/seat-plan/');
    await tapRooms(page, plan.slice(0, 8));
    await expect(shell.mine).toHaveText(metres(plan));
    await expect(page.getByTestId('engine-off')).toContainText('optimaru could not start on this device', {
      timeout: 30_000,
    });
    await expect(shell.gap).toHaveCount(0);
    await expect(shell.reveal).toHaveText('Finish');
    await shell.reveal.click();
    await expect(shell.result).toHaveAttribute('data-outcome', 'solo');
    await expect(page.getByTestId('result-mine')).toHaveText(metres(plan));
    // Nothing to compare with: the player's plan stays on the board.
    expect(await seated(page)).toEqual(namesIn(instance, plan));
  });
});
