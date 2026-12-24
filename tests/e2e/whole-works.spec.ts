// Whole Works on the built site, played the way visitors play it: with a mouse on the desktop project, with a finger
// on the phone project. The numbers the page must show come from the game's own model, and optimaru's from the engine
// under Node, which must be the ones the page computes.
import type { Page } from '@playwright/test';
import { ExactSolver } from '../../src/games/whole-works/exact';
import { obviousWeek } from '../../src/games/whole-works/generate';
import { model } from '../../src/games/whole-works/model';
import type { WholeWorksAnswer } from '../../src/games/whole-works/week';
import { bookWeek, emptyWeek } from '../../src/games/whole-works/week';
import { locales } from '../../src/i18n';
import { dailyBoard } from '../../src/lib/board';
import { levelOf } from '../../src/lib/game';
import { formatGap, gapTo } from '../../src/lib/scoring';
import { expect, openGame, parUnderNode, press, restingBox, test } from '../../src/lib/testing/e2e';

const TODAY = '2026-12-26';
test.use({ today: TODAY });

const daily = dailyBoard(model, TODAY);
const level = levelOf(model, daily.level);
const instance = model.generate(daily.seed, level);
const obvious = obviousWeek(instance);

/** The switches of a week that are on, by their names on the board: the line's first. */
const spotsOf = ({ runs, trips }: WholeWorksAnswer): string[] =>
  [runs, trips].flatMap((calendar, k) =>
    calendar.flatMap((on, at) =>
      on ? [`${k === 0 ? 'runs' : 'trips'}-${Math.floor(at / instance.days)}-${at % instance.days}`] : []
    )
  );

const spot = (page: Page, name: string) => page.locator(`[data-spot="${name}"]`);

async function tap(page: Page, name: string): Promise<void> {
  await spot(page, name).scrollIntoViewIfNeeded();
  const { x, y, width, height } = await restingBox(page, spot(page, name));
  await press(page, { x: x + width / 2, y: y + height / 2 });
}

const switchedOn = (page: Page): Promise<string[]> =>
  page
    .locator('.ww-switch[data-on]')
    .evaluateAll((all) => all.map((button) => (button as HTMLElement).dataset.spot as string));

for (const lang of locales) {
  test(`the daily board, from the first tap to the weeks of the departments (${lang})`, async ({ page }) => {
    const par = await parUnderNode(model, instance, level);
    const books = bookWeek(instance, obvious);
    const gap = gapTo(books.total, par.value, model.better);
    const shell = await openGame(page, `${lang}/whole-works/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(lang === 'en' ? 'Whole Works' : '통째로');

    // Runs alone cost their cleaning, and no order has a way yet.
    const spots = spotsOf(obvious);
    const runs = spots.filter((name) => name.startsWith('runs'));
    for (const name of runs) await tap(page, name);
    await expect(shell.mine).toHaveText(String(books.runs));
    await expect(shell.sealed).toBeVisible();

    // The last trip gives the last order its way: that is the first try.
    for (const name of spots.slice(runs.length)) await tap(page, name);
    await expect(shell.mine).toHaveText(String(books.total));
    await expect(page.locator('.ww-books dd')).toContainText(
      [books.runs, books.stock, books.trips, books.late].map(String)
    );
    await expect(shell.gap).toContainText(formatGap(gap.ratio, lang), { timeout: 30_000 });

    // The reveal, then what two departments make of the same week when they plan one after the other.
    await shell.reveal.click();
    await expect(shell.result).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('result-par')).toHaveText(String(par.value));
    const solver = new ExactSolver(instance);
    for (const [i, first] of (['production', 'delivery'] as const).entries()) {
      const week = solver.departments(first)!;
      await tap(page, `first-${i}`);
      await expect(page.locator('.ww-end p')).toContainText(String(week.total));
      await expect(page.locator('.ww-end p')).toContainText(String(week.total - par.value));
      expect(await switchedOn(page)).toEqual(spotsOf(week.answer));
    }
  });
}

test('a full day refuses, a switch goes off again, and undo and a refresh keep the week', async ({ page }) => {
  const shell = await openGame(page, 'en/whole-works/');
  await tap(page, 'runs-0-0');
  await tap(page, 'runs-1-0');
  await tap(page, 'runs-2-0');
  await expect(shell.hint).toContainText('Mon: the line has time for 2 runs');
  expect(await switchedOn(page)).toEqual(['runs-0-0', 'runs-1-0']);
  await tap(page, 'runs-1-0');
  await tap(page, 'runs-2-0');
  expect(await switchedOn(page)).toEqual(['runs-0-0', 'runs-2-0']);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.ww-switch[data-on]')).toHaveCount(1);
  await page.reload();
  await expect(page.locator('.ww-switch[data-on]')).toHaveCount(1);
  await expect(shell.mine).toHaveText(String(instance.runCost));
});

test('optimize from here: what is on stays on, and optimaru switches the rest', async ({ page }) => {
  const keep = { ...emptyWeek(instance), runs: obvious.runs };
  const par = await parUnderNode(model, instance, level, undefined, keep);
  await openGame(page, 'en/whole-works/');
  for (const name of spotsOf(keep)) await tap(page, name);
  await page.getByTestId('ask').click();
  await expect(page.getByTestId('fill-said')).toContainText(String(par.value), { timeout: 30_000 });
  expect(await switchedOn(page)).toEqual(spotsOf(par.answer));
  const mine = await page
    .locator('.ww-switch[data-on][data-by="mine"]')
    .evaluateAll((all) => all.map((button) => (button as HTMLElement).dataset.spot));
  expect(mine).toEqual(spotsOf(keep));
  await page.getByTestId('fill-back').click();
  await expect(page.locator('.ww-switch[data-on]')).toHaveCount(spotsOf(keep).length);
});

test('the keyboard alone plays a week', async ({ page }) => {
  const shell = await openGame(page, 'en/whole-works/');
  await spot(page, 'runs-0-0').focus();
  let [row, day] = [0, 0];
  for (const name of spotsOf(obvious)) {
    const [table, r, d] = name.split('-') as [string, string, string];
    if (name.startsWith('trips') && !(await page.locator('[data-kind="trips"]:focus').count())) {
      // Each table is one stop of the Tab key.
      await page.keyboard.press('Tab');
      await expect(spot(page, 'trips-0-0')).toBeFocused();
      [row, day] = [0, 0];
    }
    for (; row < +r; row++) await page.keyboard.press('ArrowDown');
    for (; day < +d; day++) await page.keyboard.press('ArrowRight');
    for (; day > +d; day--) await page.keyboard.press('ArrowLeft');
    await expect(spot(page, `${table}-${r}-${d}`)).toBeFocused();
    await page.keyboard.press('Space');
  }
  await expect(shell.mine).toHaveText(String(bookWeek(instance, obvious).total));
});

test('the rows are high enough for a finger, and nothing leaves its cell', async ({ page, hasTouch }) => {
  await openGame(page, 'en/whole-works/?level=5x5&seed=rows');
  const { height } = await restingBox(page, spot(page, 'runs-0-0'));
  expect(height).toBeGreaterThanOrEqual(hasTouch ? 44 : 32);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  // One truck to every region on Friday, or the day before: as many late orders in one cell as there can be.
  const last = [4, 4, 3, 3, 2];
  for (const name of ['runs-0-0', 'runs-1-0', 'runs-2-1', 'runs-3-1', 'runs-4-2']) await tap(page, name);
  for (const [region, day] of last.entries()) await tap(page, `trips-${region}-${day}`);
  const out = await page.locator('.ww-cell').evaluateAll(
    (cells) =>
      cells.filter((cell) => {
        const box = cell.getBoundingClientRect();
        return [...cell.querySelectorAll('.ww-chip')].some((chip) => {
          const { left, right, top, bottom } = chip.getBoundingClientRect();
          return left < box.left - 1 || right > box.right + 1 || top < box.top - 1 || bottom > box.bottom + 1;
        });
      }).length
  );
  expect(out).toBe(0);
});
