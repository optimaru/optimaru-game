// Pick Sides on the built site, played the way visitors play it: with a mouse on the desktop project, with a finger on
// the phone project. The boards and the numbers they must show come from the game's own model, and optimaru's answer from
// the engine under Node, which must be the one the page computes.
import { catalog } from '../../src/games/catalog';
import type { PickSidesInstance, Side } from '../../src/games/pick-sides/model';
import {
  LEFT,
  RIGHT,
  WAITING,
  climb,
  inOrder,
  model,
  pointsApart,
  switched,
  switchesBetween,
  switchGain,
} from '../../src/games/pick-sides/model';
import { names } from '../../src/games/pick-sides/names';
import { locales } from '../../src/i18n';
import type { BoardRef } from '../../src/lib/board';
import { dailyBoard, freeBoard, readBoard } from '../../src/lib/board';
import { addDays, featuredGame } from '../../src/lib/daily';
import { levelOf } from '../../src/lib/game';
import { formatGap, gapTo } from '../../src/lib/scoring';
import type { ShellParts } from '../../src/lib/testing/e2e';
import { drag, expect, openGame, parUnderNode, press, restingBox, test } from '../../src/lib/testing/e2e';
import type { Locator, Page } from '@playwright/test';

const TODAY = '2026-12-26';
test.use({ today: TODAY });

/** A board of the model, and what the obvious way to play it comes to. */
function boardOf(board: BoardRef) {
  const level = levelOf(model, board.level);
  const instance = model.generate(board.seed, level);
  const first = inOrder(instance);
  return {
    level,
    instance,
    /** Everybody where fewer points are lost, one after the other. */
    first,
    /** The same after every single switch that helps. */
    peak: climb(instance, first).side,
    points: (side: readonly Side[], lang: 'en' | 'ko' = 'en') => model.format(pointsApart(instance, side), lang),
    gap: (side: readonly Side[], par: number, lang: 'en' | 'ko' = 'en') =>
      formatGap(gapTo(pointsApart(instance, side), par, model.better).ratio, lang),
  };
}

/** The first decisions of an answer: whoever comes after them waits. */
const firstOf = (side: readonly Side[], count: number): Side[] =>
  side.map((team, person): Side => (person < count ? team : WAITING));

const nameOf = (instance: PickSidesInstance, person: number, lang: 'en' | 'ko' = 'en'): string =>
  names[lang][instance.people[person]!]!;

const middleOf = async (page: Page, part: Locator) => {
  const { x, y, width, height } = await restingBox(page, part);
  return { x: x + width / 2, y: y + height / 2 };
};

/** Answers the questions of the board from `from` on: a tap on its left or right half for each person. */
async function decide(page: Page, side: readonly Side[], from = 0, to = side.length): Promise<void> {
  const board = page.locator('.ps');
  for (let person = from; person < to; person++) {
    const box = await restingBox(page, board);
    const x = box.x + box.width * (side[person] === LEFT ? 0.22 : 0.78);
    await press(page, { x, y: box.y + box.height * 0.65 });
    // After the last one nobody is asked any more; if the answer is as good as optimaru's, the attempt is over as well.
    const left = side.length - 1 - person;
    await expect(board.locator('.ps-chip[data-look="asked"]')).toHaveCount(left > 0 ? 1 : 0);
    if (left > 0) await expect(board.locator('.ps-chip[data-look="mine"]')).toHaveCount(person + 1);
  }
}

/** A tap on somebody's row, on the side where nobody stands. */
async function send(page: Page, person: number): Promise<void> {
  const row = await restingBox(page, page.locator(`button[data-person="${person}"]`));
  await press(page, { x: row.x + row.width / 2, y: row.y + row.height / 2 });
}

/** The line of the share text that starts with some words. */
const line = async (shell: ShellParts, start: string): Promise<string | undefined> =>
  (await shell.shareText.textContent())?.split('\n').find((text) => text.startsWith(start));

const daily = boardOf(dailyBoard(model, TODAY));

for (const lang of locales) {
  test(`the daily board, from the first tap to the shared text (${lang})`, async ({ page, context, baseURL }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
    const { instance, level, first, peak } = daily;
    const par = await parUnderNode(model, instance, level);
    expect(pointsApart(instance, peak)).toBeLessThan(par.value);

    const shell = await openGame(page, `${lang}/pick-sides/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(lang === 'en' ? 'Pick Sides' : '편 가르기');
    await expect(shell.name).toHaveText(lang === 'en' ? '#3 \u00b7 Dec 26' : '#3 \u00b7 12월 26일');
    // The board asks about the first person and shows whose rival that is.
    const says = page.locator('.ps-says');
    await expect(says).toContainText(nameOf(instance, 0, lang));
    const rivals = instance.rivalries.filter(([a]) => a === 0);
    await expect(page.locator('.ps-line[data-kind="later"]')).toHaveCount(rivals.length);

    // One tap decides, and the next person is asked about at once.
    await decide(page, first, 0, 1);
    await expect(says).toContainText(nameOf(instance, 1, lang));
    await expect(shell.mine).toHaveText(model.format(0, lang));
    await decide(page, first, 1, 7);
    await expect(shell.mine).toHaveText(daily.points(firstOf(first, 7), lang));
    await expect(shell.sealed).toBeVisible();
    await expect(shell.par).toHaveCount(0);
    await expect(shell.gap).toHaveCount(0);

    // The last decision ends the first try: it is recorded, and the gap appears.
    await decide(page, first, 7);
    await expect(shell.mine).toHaveText(daily.points(first, lang));
    await expect(shell.par).toHaveText(model.format(par.value, lang), { timeout: 30_000 });
    await expect(shell.gap).toContainText(daily.gap(first, par.value, lang));

    // Every rivalry inside a team is an arc with a sign.
    const clashes = instance.rivalries.filter(([a, b]) => first[a] === first[b]);
    await expect(page.locator('.ps-sign')).toHaveCount(clashes.length);

    // The best single switch, by a tap on the row.
    let best = 0;
    for (let person = 0; person < first.length; person++)
      if (switchGain(instance, first, person) > switchGain(instance, first, best)) best = person;
    const better = switched(first, best);
    await send(page, best);
    await expect(shell.mine).toHaveText(daily.points(better, lang));
    await expect(shell.hint).toContainText(nameOf(instance, best, lang));
    await expect(shell.hint).toContainText(`+${switchGain(instance, first, best)}`);

    // The reveal: optimaru's steps play on the board, then the card.
    await shell.reveal.click();
    await expect(shell.result).toBeVisible({ timeout: 30_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'behind');
    await expect(page.getByTestId('result-mine')).toHaveText(daily.points(better, lang));
    await expect(page.getByTestId('result-par')).toHaveText(model.format(par.value, lang));
    // Whoever stands elsewhere in optimaru's answer is marked, with a mark where the player had them.
    const others = switchesBetween(par.answer.side, better);
    await expect(page.locator('.ps-chip[data-look="moved"]')).toHaveCount(others);
    await expect(page.locator('.ps-ghost')).toHaveCount(others);
    const moved = await page.locator('.ps-chip[data-look="moved"]').allTextContents();
    await expect(page.locator('.ps > p')).toContainText(`: ${moved.join(', ')}.`);

    // What is shared: the attempt in a few lines, ending with the link to this very board.
    const text = (await shell.shareText.textContent())!.split('\n');
    expect(text[0]).toBe(`optimaru play \u00b7 ${lang === 'en' ? 'Pick Sides' : '편 가르기'} #3`);
    expect(text[1]).toContain(daily.gap(first, par.value, lang));
    expect(text[2]).toContain(daily.gap(better, par.value, lang));
    expect(text.at(-1)).toBe(
      new URL(`${lang}/pick-sides/?d=${TODAY}&vs=${pointsApart(instance, better)}`, baseURL).href
    );
  });
}

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('single switches end at a peak, and the board says so', async ({ page }) => {
    const { instance, first, peak } = daily;
    const shell = await openGame(page, 'en/pick-sides/');
    await decide(page, first);
    let side = [...first];
    while (side.join() !== peak.join()) {
      let best = 0;
      for (let person = 0; person < side.length; person++)
        if (switchGain(instance, side, person) > switchGain(instance, side, best)) best = person;
      await send(page, best);
      side = switched(side, best);
      await expect(shell.mine).toHaveText(daily.points(side));
    }
    await expect(shell.hint).toContainText('No single switch helps any more.');

    // One more switch loses points and says how many; undo and redo, by button and by key.
    const worse = switched(peak, 0);
    await send(page, 0);
    await expect(shell.mine).toHaveText(daily.points(worse));
    await expect(shell.hint).toContainText(`${nameOf(instance, 0)} switched`);
    await shell.undo.click();
    await expect(shell.mine).toHaveText(daily.points(peak));
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(shell.mine).toHaveText(daily.points(worse));
    await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.mine).toHaveText(daily.points(peak));
  });

  test('a person can be dragged to a side as well', async ({ page }) => {
    const { first } = daily;
    const shell = await openGame(page, 'en/pick-sides/');
    const box = await restingBox(page, page.locator('.ps'));
    const chip = (person: number) => middleOf(page, page.locator(`[data-person="${person}"] .ps-chip`));
    const reach = box.width * 0.25;

    // Let go near the middle, nothing is decided.
    let at = await chip(0);
    await drag(page, [at, { x: at.x + reach, y: at.y }, { x: at.x + 6, y: at.y }]);
    await expect(shell.status).toContainText('0 of 12');
    for (let person = 0; person < 3; person++) {
      at = await chip(person);
      await drag(page, [at, { x: at.x + (first[person] === LEFT ? -reach : reach), y: at.y + 4 }]);
      await expect(shell.status).toContainText(`${person + 1} of 12`);
    }
    // Somebody who waits can be taken out of the order.
    at = await chip(5);
    await drag(page, [at, { x: at.x + (first[5] === LEFT ? -reach : reach), y: at.y }]);
    const soFar = first.map((team, person): Side => (person < 3 || person === 5 ? team : WAITING));
    await expect(shell.mine).toHaveText(daily.points(soFar));
  });

  test('a tie ends the board by itself, and the page knows that nothing is better', async ({ page }) => {
    const { instance, level } = daily;
    const par = await parUnderNode(model, instance, level);
    const shell = await openGame(page, 'en/pick-sides/');
    // The mirror image of optimaru's answer is the same answer.
    const mirrored = par.answer.side.map((team) => (team === LEFT ? RIGHT : LEFT));
    await decide(page, mirrored);
    await expect(shell.headline).toHaveText('You tied optimaru.', { timeout: 30_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'tie');
    await expect(page.locator('.ps-chip[data-look="moved"]')).toHaveCount(0);
    await expect(page.locator('.ps-says')).toHaveText('No split does better');
    expect(await line(shell, 'first try')).toMatch(/0\.0%\s+\u25a0{5}\s+tied optimaru$/);

    // Another go starts with an empty board, and is practice.
    await shell.again.click();
    await expect(shell.sealed).toBeVisible();
    await expect(page.locator('.ps-chip[data-look="waiting"]')).toHaveCount(instance.people.length - 1);
  });

  test('optimaru goes on from a board that is half decided', async ({ page }) => {
    const { instance, level, first } = daily;
    const half = firstOf(first, 5);
    const rest = await parUnderNode(model, instance, level, undefined, { side: half });
    // One of the five is a mistake, so this is no tie and the board can be played on.
    expect(rest.value).toBeLessThan((await parUnderNode(model, instance, level)).value);
    const shell = await openGame(page, 'en/pick-sides/');
    const ask = page.getByTestId('ask');
    const chips = (look: string) => page.locator(`.ps-chip[data-look="${look}"]`);
    await decide(page, first, 0, 5);
    await ask.click();
    await expect(page.getByTestId('filled')).toHaveText(model.format(rest.value, 'en'), { timeout: 30_000 });
    await expect(page.getByTestId('fill-said')).toContainText(model.format(rest.value, 'en'));
    // The five stand where they stood, the others where optimaru wants them, and nothing can be moved.
    await expect(chips('mine')).toHaveCount(5);
    await expect(chips('theirs')).toHaveCount(7);
    const box = await restingBox(page, page.locator('.ps'));
    for (let person = 0; person < first.length; person++) {
      const { x } = await middleOf(page, page.locator(`[data-person="${person}"] .ps-chip`));
      expect(x < box.x + box.width / 2 ? LEFT : RIGHT).toBe(rest.answer.side[person]);
    }
    await expect(page.locator('.ps button')).toHaveCount(0);

    // Back: nothing has happened to the board, and par is still a secret.
    await page.keyboard.press('Escape');
    await expect(shell.mine).toHaveText(daily.points(half));
    await expect(shell.status).toContainText('5 of 12');
    await expect(shell.sealed).toBeVisible();
    await expect(page.locator('.ps-says')).toContainText(nameOf(instance, 5));

    // Filled in, it is the board in play. One undo brings the five back.
    await ask.click();
    await page.getByTestId('fill-take').click();
    await expect(shell.mine).toHaveText(model.format(rest.value, 'en'));
    await expect(chips('mine')).toHaveCount(12);
    await shell.undo.click();
    await expect(shell.status).toContainText('5 of 12');
    await expect(shell.mine).toHaveText(daily.points(half));
  });

  test('of a finished answer, the first decisions stay that the player wants to keep', async ({ page }) => {
    const { instance, level, first } = daily;
    /** What it comes to when none of the decisions stay, the first one, the first two, and so on to all of them. */
    const kept: number[] = [];
    for (let count = 0; count <= first.length; count++)
      kept.push((await parUnderNode(model, instance, level, undefined, { side: firstOf(first, count) })).value);
    expect(kept.at(-1)).toBe(pointsApart(instance, first));
    const costs = kept.slice(1).map((value, i) => (kept[i] as number) - value);
    const most = Math.max(...costs);

    const shell = await openGame(page, 'en/pick-sides/');
    await decide(page, first);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('ask').click();
    // The line under the strip names the decision that cost the most.
    await expect(page.getByTestId('fill-line')).toHaveText(
      new RegExp(`\\b${costs.indexOf(most) + 1}\\b.*\u2212${model.format(most, 'en')}`),
      { timeout: 30_000 }
    );
    await page.getByTestId('fill-range').focus();
    await page.keyboard.press('End');
    for (let count = first.length; count >= 0; count--) {
      await expect(page.getByTestId('filled')).toHaveText(model.format(kept[count] as number, 'en'));
      await expect(page.locator('.ps-chip[data-look="mine"]')).toHaveCount(count);
      await expect(page.locator('.ps-says')).toHaveText(`${kept[count]} of 50 kept apart`);
      await page.keyboard.press('ArrowLeft');
    }
    await page.getByTestId('fill-back').click();
    await expect(shell.mine).toHaveText(daily.points(first));

    // The same question once the board is over, from the card. There is nothing to fill in any more.
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    await page.getByTestId('where').click();
    await expect(page.getByTestId('fill-range')).toBeVisible();
    await expect(page.getByTestId('fill-take')).toHaveCount(0);
    await page.getByTestId('fill-back').click();
    await expect(page.locator('.ps-chip[data-look="moved"]')).toHaveCount(
      switchesBetween((await parUnderNode(model, instance, level)).answer.side, first)
    );
  });

  test('a refresh in the middle restores the board and its undo steps', async ({ page }) => {
    const { first } = daily;
    let shell = await openGame(page, 'en/pick-sides/');
    await decide(page, first, 0, 5);
    await expect(shell.status).toContainText('5 of 12');
    await page.reload();
    shell = await openGame(page, 'en/pick-sides/');
    await expect(shell.status).toContainText('5 of 12');
    await shell.undo.click();
    await expect(shell.status).toContainText('4 of 12');
    await decide(page, first, 4);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });

    // Undoing the last decision asks about that person again.
    await shell.undo.click();
    await expect(page.locator('.ps-half')).toHaveCount(2);
    await expect(shell.status).toContainText('11 of 12');
    await decide(page, first, 11);
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    await page.reload();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(daily.points(first));
  });

  test('free play: the address is the board', async ({ page }) => {
    const small = boardOf(freeBoard(model, '8', 'k3x9qf'));
    const shell = await openGame(page, 'en/pick-sides/?seed=k3x9qf&level=8');
    await expect(shell.name).toHaveText('8 people');
    await decide(page, small.first);
    await expect(shell.mine).toHaveText(small.points(small.first));

    // Another size is another board with an address of its own.
    await page.getByRole('button', { name: '16 people' }).click();
    await expect(page).toHaveURL(/\?seed=[a-z0-9]{6}&level=16$/);
    await expect(shell.name).toHaveText('16 people');
    const large = boardOf(readBoard(model, new URL(page.url()).search, TODAY).board);
    await decide(page, large.first);
    await expect(shell.mine).toHaveText(large.points(large.first));
    const par = await parUnderNode(model, large.instance, large.level);
    await expect(shell.par).toHaveText(model.format(par.value, 'en'), { timeout: 30_000 });
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    await expect(page.locator('.ps-chip[data-look="moved"]')).toHaveCount(
      switchesBetween(par.answer.side, large.first)
    );
    // The two answers on their own: nobody is marked in either.
    await page.getByRole('button', { name: 'Mine' }).click();
    await expect(page.locator('.ps-chip[data-look="mine"]')).toHaveCount(16);
    await page.getByRole('button', { name: 'optimaru', exact: true }).click();
    await expect(page.locator('.ps-chip[data-look="theirs"]')).toHaveCount(16);
    await expect(page.locator('.ps-says')).toHaveText(`${par.value} of 70, the most possible`);
  });

  test('the keyboard alone plays a whole board', async ({ page }) => {
    const { instance, first, points } = boardOf(freeBoard(model, '8', 'keys'));
    const shell = await openGame(page, 'en/pick-sides/?seed=keys&level=8');
    await page.locator('.ps-half').first().focus();
    // Down goes to the next who waits, up comes back.
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.ps-says')).toContainText(nameOf(instance, 1));
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('.ps-says')).toContainText(nameOf(instance, 0));
    for (const team of first) await page.keyboard.press(team === LEFT ? 'ArrowLeft' : 'ArrowRight');
    await expect(shell.mine).toHaveText(points(first));

    // The rows take over the focus: one stop of the Tab key, the arrows move on it.
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-person'));
    await expect.poll(focused).toBe('7');
    await expect(page.locator('button.ps-row[tabindex="0"]')).toHaveCount(1);
    await page.keyboard.press('ArrowDown');
    await expect.poll(focused).toBe('0');
    const away = switched(first, 0);
    await page.keyboard.press(first[0] === LEFT ? 'ArrowRight' : 'ArrowLeft');
    await expect(shell.mine).toHaveText(points(away));
    await page.keyboard.press('Enter');
    await expect(shell.mine).toHaveText(points(first));
    // Undo takes a decision back, and the halves have the focus again.
    for (let i = 0; i < 3; i++) await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.status).toContainText('7 of 8');
    await expect.poll(() => page.evaluate(() => document.activeElement?.className)).toBe('ps-half');
    await page.keyboard.press(first[7] === LEFT ? 'ArrowLeft' : 'ArrowRight');
    await expect(shell.mine).toHaveText(points(first));
  });

  test('the board on the home page is the same board', async ({ page, context }) => {
    // The home page shows another game every weekday: a day of this one's.
    const live = catalog.filter((game) => game.status === 'live' && !game.download).map((game) => game.id);
    test.skip(!live.includes('pick-sides'), 'The game is not live yet.');
    let day = TODAY;
    while (featuredGame(day, live) !== 'pick-sides') day = addDays(day, 1);
    await context.clock.setSystemTime(new Date(`${day}T10:00:00`));
    const { first, points } = boardOf(dailyBoard(model, day));

    const home = await openGame(page, 'en/');
    await decide(page, first, 0, 5);
    const soFar = firstOf(first, 5);
    await expect(home.mine).toHaveText(points(soFar));
    // What is begun here goes on there.
    await page.getByRole('link', { name: 'Open the game' }).click();
    const shell = await openGame(page, 'en/pick-sides/');
    await expect(shell.mine).toHaveText(points(soFar));
    await decide(page, first, 5);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
  });
});

test.describe('when the engine cannot start', () => {
  test.use({ expected: /engine\/maxcut|ERR_FAILED/, contextOptions: { reducedMotion: 'reduce' } });

  test('the board is played all the same, and nothing is compared', async ({ page }) => {
    await page.route('**/engine/maxcut.*', (route) => route.abort());
    const { first } = daily;
    const shell = await openGame(page, 'en/pick-sides/');
    await decide(page, first);
    await expect(shell.mine).toHaveText(daily.points(first));
    await expect(page.getByTestId('engine-off')).toBeVisible({ timeout: 30_000 });
    await expect(shell.gap).toHaveCount(0);
    await shell.reveal.click();
    await expect(shell.result).toHaveAttribute('data-outcome', 'solo');
    await expect(page.locator('.ps-chip[data-look="mine"]')).toHaveCount(first.length);
  });
});
