// Carry-On on the built site, played the way visitors play it: with a mouse on the desktop projects, with a finger on
// the phone projects. The boards and the numbers they must show come from the game's own model, and optimaru's answer
// from the engine under Node, which must be the one the page computes.
import type { Page } from '@playwright/test';
import { catalog } from '../../src/games/catalog';
import { isFull, kilos, model, perKiloBag, roomLeft, valueOfBag } from '../../src/games/carry-on/model';
import type { CarryOnInstance } from '../../src/games/carry-on/model';
import { nameOf } from '../../src/games/carry-on/words';
import type { Lang } from '../../src/i18n';
import { locales } from '../../src/i18n';
import type { BoardRef } from '../../src/lib/board';
import { dailyBoard, freeBoard, readBoard } from '../../src/lib/board';
import { addDays, featuredGame } from '../../src/lib/daily';
import { levelOf } from '../../src/lib/game';
import { formatGap, gapTo } from '../../src/lib/scoring';
import type { ShellParts } from '../../src/lib/testing/e2e';
import { expect, openGame, parUnderNode, press, restingBox, test } from '../../src/lib/testing/e2e';

const TODAY = '2026-12-26';
test.use({ today: TODAY });

/** A board of the model, a way to pack it that falls short of the best bag, and what a bag is worth. */
function boardOf(ref: BoardRef) {
  const level = levelOf(model, ref.level);
  const instance = model.generate(ref.seed, level);
  return {
    level,
    instance,
    bag: perKiloBag(instance),
    points: (taken: readonly number[], lang: Lang = 'en') => model.format(valueOfBag(instance, taken), lang),
  };
}

const daily = boardOf(dailyBoard(model, TODAY));

const cardOf = (page: Page, thing: number) => page.locator(`[data-thing="${thing}"]`);
const blocksOf = (page: Page) => page.locator('.carry-block');

/** Taps things on the table, one after the other, by where their cards are in the window. */
async function tap(page: Page, things: readonly number[]): Promise<void> {
  for (const thing of things) {
    const card = cardOf(page, thing).locator('.carry-tap');
    await card.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await restingBox(page, card);
    await press(page, { x: x + width / 2, y: y + height / 2 });
  }
}

/** The line of the share text that starts with some words. */
const line = async (shell: ShellParts, start: string): Promise<string | undefined> =>
  (await shell.shareText.textContent())?.split('\n').find((text) => text.startsWith(start));

/** One thing out of a full bag and others in for it, so that it is full again and worth something else. */
function exchangeIn(instance: CarryOnInstance, bag: readonly number[]): { out: number; into: number } {
  for (const out of bag) {
    const rest = bag.filter((thing) => thing !== out);
    for (let into = 0; into < instance.things.length; into++) {
      if (bag.includes(into)) continue;
      const next = [...rest, into];
      if (isFull(instance, next) && valueOfBag(instance, next) !== valueOfBag(instance, bag)) return { out, into };
    }
  }
  throw new Error('No exchange of one for one on this board.');
}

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
    const { instance, level, bag, points } = daily;
    const par = await parUnderNode(model, instance, level);
    const gap = gapTo(valueOfBag(instance, bag), par.value, model.better);
    expect(gap.outcome).toBe('behind');

    const shell = await openGame(page, `${lang}/carry-on/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(lang === 'en' ? 'Carry-On' : '배낭 싸기');
    await expect(shell.name).toHaveText(lang === 'en' ? '#3 \u00b7 Dec 26' : '#3 \u00b7 12월 26일');
    await expect(page.locator('.carry-card')).toHaveCount(14);

    // The number runs along from the first tap. optimaru's stays sealed, whether it is done or not.
    const [first, ...others] = bag as [number, ...number[]];
    await tap(page, [first]);
    await expect(shell.mine).toHaveText(points([first], lang));
    await expect(cardOf(page, first)).toHaveAttribute('data-state', 'in');
    await expect(blocksOf(page)).toHaveCount(1);
    await expect(shell.board).toContainText(kilos(roomLeft(instance, [first]), lang));
    await expect(shell.hint).toContainText(nameOf(instance, first, lang));
    await expect(shell.sealed).toBeVisible();
    await expect(shell.par).toHaveCount(0);
    await expect(shell.gap).toHaveCount(0);

    // A second tap takes it out again.
    await tap(page, [first]);
    await expect(shell.mine).toHaveText(points([], lang));
    await expect(blocksOf(page)).toHaveCount(0);

    // The last thing that fits ends the first try: the board says so, and the gap appears.
    const nothingElse = lang === 'en' ? 'Nothing else fits' : '더 들어갈 물건';
    await tap(page, [first, ...others.slice(0, -1)]);
    await expect(shell.board).not.toContainText(nothingElse);
    await expect(shell.sealed).toBeVisible();
    await tap(page, others.slice(-1));
    await expect(shell.mine).toHaveText(points(bag, lang));
    await expect(shell.hint).toContainText(nothingElse);
    await expect(shell.hint).toContainText(lang === 'en' ? 'your first try' : '첫 시도');
    await expect(shell.par).toHaveText(model.format(par.value, lang), { timeout: 30_000 });
    await expect(shell.gap).toContainText(formatGap(gap.ratio, lang));

    // The reveal: optimaru's steps play on the board, then the two bags side by side, and the card.
    await shell.reveal.click();
    await expect(shell.result).toBeVisible({ timeout: 20_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'behind');
    await expect(page.getByTestId('result-mine')).toHaveText(points(bag, lang));
    await expect(page.getByTestId('result-par')).toHaveText(model.format(par.value, lang));
    await expect(page.getByTestId('result-gap')).toHaveText(formatGap(gap.ratio, lang));
    await expect(shell.result).toContainText(lang === 'en' ? '1-day streak' : '1일 연속');
    const apart = (a: readonly number[], b: readonly number[]) => a.filter((thing) => !b.includes(thing));
    const theirs = par.answer.taken;
    /** On the board the points are written short in English. */
    const short = (things: readonly number[]) => points(things, lang).replace(/ points?$/, ' pts');
    await expect(shell.board).toContainText(`${lang === 'en' ? 'Only you' : '나만'} ${short(apart(bag, theirs))}`);
    await expect(shell.board).toContainText(
      `${lang === 'en' ? 'Only optimaru' : 'optimaru만'} ${short(apart(theirs, bag))}`
    );
    await expect(page.locator('.carry-card[data-state="rival"]')).toHaveCount(apart(theirs, bag).length);

    // What is shared: the attempt in a few lines, ending with the link to this very board.
    const text = (await shell.shareText.textContent())!.split('\n');
    expect(text[0]).toBe(`optimaru play \u00b7 ${lang === 'en' ? 'Carry-On' : '배낭 싸기'} #3`);
    expect(text[1]).toContain(formatGap(gap.ratio, lang));
    expect(text.at(-1)).toBe(new URL(`${lang}/carry-on/?d=${TODAY}&vs=${valueOfBag(instance, bag)}`, baseURL).href);
    await shell.copy.click();
    await expect(shell.result).toContainText(lang === 'en' ? 'Copied.' : '복사했습니다.');
    if (browserName !== 'firefox') {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text.join('\n'));
    }

    // The home page remembers.
    await page.goto(`${lang}/`);
    const card = page.locator('#games .card[href$="/carry-on/"]');
    await expect(card.locator('.today-badge')).toContainText(formatGap(gap.ratio, lang));
  });
}

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('a bag that is too heavy says so, and does not count', async ({ page }) => {
    const { instance, points } = daily;
    const shell = await openGame(page, 'en/carry-on/');
    // The heaviest things first, until it is too much, and never exactly full on the way: that would be a first try.
    const heavy = instance.things
      .map((_, i) => i)
      .sort((a, b) => instance.things[b]!.weight - instance.things[a]!.weight);
    let taken: number[] = [];
    for (const thing of heavy) {
      if (isFull(instance, [...taken, thing])) continue;
      taken = [...taken, thing];
      if (roomLeft(instance, taken) < 0) break;
    }
    expect(roomLeft(instance, taken)).toBeLessThan(0);
    await tap(page, taken);
    const over = kilos(-roomLeft(instance, taken), 'en');
    await expect(shell.status).toContainText(`${over} over the limit`);
    await expect(shell.board).toContainText(`${over} over`);
    await expect(shell.hint).toHaveText(`${over} too heavy. Take something out.`);
    await expect(page.locator('.carry-excess')).toHaveCount(1);
    await expect(shell.sealed).toBeVisible();
    await expect(shell.mine).toHaveText('\u2013');

    // Out with the last one, by its block in the bag, and all is well.
    const block = await restingBox(page, page.locator(`[data-block="${taken.at(-1)}"]`));
    await press(page, { x: block.x + block.width / 2, y: block.y + block.height / 2 });
    await expect(shell.mine).toHaveText(points(taken.slice(0, -1)));
    await expect(page.locator('.carry-excess')).toHaveCount(0);
    await expect(shell.sealed).toBeVisible();
  });

  test('the bag is polished: something out, something else in, undone', async ({ page }) => {
    const { instance, level, bag, points } = daily;
    const shell = await openGame(page, 'en/carry-on/');
    await tap(page, bag);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });

    const { out, into } = exchangeIn(instance, bag);
    const less = bag.filter((thing) => thing !== out);
    await tap(page, [out]);
    await expect(shell.mine).toHaveText(points(less));
    // What it takes now is said: more points than have just come out.
    await expect(shell.hint).toContainText(`Took out ${nameOf(instance, out, 'en')}. Put more than ${points([out])}`);
    // The gap stays in sight, and the cards that fit now stand out.
    await expect(shell.gap).toBeVisible();
    await expect(cardOf(page, into)).toHaveAttribute('data-state', 'fits');
    await tap(page, [into]);
    const next = [...less, into];
    await expect(shell.mine).toHaveText(points(next));
    await expect(shell.hint).toContainText('Full again, ');

    // Undo and redo, by button and by key.
    await shell.undo.click();
    await expect(shell.mine).toHaveText(points(less));
    await shell.redo.click();
    await expect(shell.mine).toHaveText(points(next));
    await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.mine).toHaveText(points(less));
    await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.mine).toHaveText(points(bag));
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(shell.mine).toHaveText(points(next));

    // The result tells the first try from the best bag after it. The undone steps are not edits.
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    const par = await parUnderNode(model, instance, level);
    const gap = (taken: readonly number[]) =>
      formatGap(gapTo(valueOfBag(instance, taken), par.value, 'higher').ratio, 'en');
    expect(await line(shell, 'first try')).toContain(gap(bag));
    const best = valueOfBag(instance, next) > valueOfBag(instance, bag) ? next : bag;
    await expect(page.getByTestId('result-mine')).toHaveText(points(best));
  });

  test('a tie ends the board by itself', async ({ page }) => {
    const { instance, level } = daily;
    const par = await parUnderNode(model, instance, level);
    const shell = await openGame(page, 'en/carry-on/');
    await tap(page, par.answer.taken);
    await expect(shell.headline).toHaveText('You tied optimaru.', { timeout: 30_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'tie');
    await expect(shell.reveal).toHaveCount(0);
    // The page has checked it with its own exact method, and says so in those words.
    await expect(shell.board).toContainText('Checked: no better bag');
    expect(await line(shell, 'first try')).toMatch(/0\.0%\s+\u25a0{5}\s+tied optimaru$/);

    // The way on to Load Up is there as soon as the site has that page, and not before.
    const open = catalog.some((game) => game.id === 'load-up' && game.status === 'live');
    await expect(shell.next).toHaveCount(open ? 1 : 0);
    if (open) await expect(shell.next.getByRole('link')).toHaveAttribute('href', /\/en\/load-up\/$/);

    // Another go is practice, and says so where it is shared.
    await shell.again.click();
    await expect(shell.sealed).toBeVisible();
    await expect(blocksOf(page)).toHaveCount(0);
    await tap(page, par.answer.taken);
    await expect(shell.result).toContainText('not recorded');
    expect(await line(shell, 'optimaru play')).toBe('optimaru play \u00b7 Carry-On #3 \u00b7 practice');
  });

  test('optimize from here: what is in the bag stays, and optimaru packs the rest', async ({ page }) => {
    const { instance, level, bag, points } = daily;
    const kept = bag.slice(0, 2);
    const par = await parUnderNode(model, instance, level, undefined, { taken: kept, closed: false });
    const shell = await openGame(page, 'en/carry-on/');
    await tap(page, kept);
    await page.getByTestId('ask').click();
    await expect(page.getByTestId('fill-said')).toContainText(points(par.answer.taken), { timeout: 30_000 });
    const added = par.answer.taken.filter((thing) => !kept.includes(thing));
    await expect(page.locator('.carry-card[data-state="rival"]')).toHaveCount(added.length);
    for (const thing of added) await expect(cardOf(page, thing)).toHaveAttribute('data-state', 'rival');
    for (const thing of kept) await expect(cardOf(page, thing)).toHaveAttribute('data-state', 'mine');
    await page.getByTestId('fill-back').click();
    await expect(shell.mine).toHaveText(points(kept));
  });

  test('a refresh in the middle restores the bag and its undo steps', async ({ page }) => {
    const { bag, points } = daily;
    let shell = await openGame(page, 'en/carry-on/');
    await tap(page, bag.slice(0, 3));
    await expect(shell.mine).toHaveText(points(bag.slice(0, 3)));
    await page.reload();
    shell = await openGame(page, 'en/carry-on/');
    await expect(shell.mine).toHaveText(points(bag.slice(0, 3)));
    await expect(blocksOf(page)).toHaveCount(3);
    await shell.undo.click();
    await expect(shell.mine).toHaveText(points(bag.slice(0, 2)));

    // It goes on from there, and a finished board stays finished.
    await tap(page, bag.slice(2));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    await page.reload();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(points(bag));
    await expect(shell.board).toContainText('Only optimaru');
  });

  test('free play: the address is the board', async ({ page }) => {
    const small = boardOf(freeBoard(model, '10', 'k3x9qf'));
    const shell = await openGame(page, 'en/carry-on/?seed=k3x9qf&level=10');
    await expect(shell.name).toHaveText('10 things');
    await tap(page, small.bag.slice(0, 2));
    await expect(shell.mine).toHaveText(small.points(small.bag.slice(0, 2)));

    // Another size is another board with an address of its own, and Back is the board before, as it was left.
    await page.getByRole('button', { name: '20 things' }).click();
    await expect(page).toHaveURL(/\?seed=[a-z0-9]{6}&level=20$/);
    await expect(shell.name).toHaveText('20 things');
    await expect(page.locator('.carry-card')).toHaveCount(20);
    const { board } = readBoard(model, new URL(page.url()).search, TODAY);
    const large = boardOf(board);
    await tap(page, large.bag.slice(0, 1));
    await expect(shell.mine).toHaveText(large.points(large.bag.slice(0, 1)));
    await page.goBack();
    await expect(shell.name).toHaveText('10 things');
    await expect(shell.mine).toHaveText(small.points(small.bag.slice(0, 2)));

    await page.getByTestId('daily').click();
    await expect(shell.name).toHaveText('#3 \u00b7 Dec 26');
    expect(new URL(page.url()).search).toBe('');
  });

  test('a friend\u2019s link opens their board and says how they did', async ({ page }) => {
    const past = boardOf(dailyBoard(model, '2026-12-24'));
    const par = await parUnderNode(model, past.instance, past.level);
    const theirs = valueOfBag(past.instance, past.bag);
    const shell = await openGame(page, `en/carry-on/?d=2026-12-24&vs=${theirs}`);
    await expect(shell.name).toHaveText('#1 \u00b7 Dec 24');
    const percent = formatGap(gapTo(theirs, par.value, 'higher').ratio, 'en').replace(/^\D/, '');
    await expect(page.getByText(`A friend finished ${percent} behind optimaru.`)).toBeVisible({ timeout: 30_000 });
    await tap(page, past.bag);
    await shell.reveal.click();
    await expect(shell.result).toContainText(`Your friend: ${past.points(past.bag)} \u00b7 the same as yours`);
  });

  test('the keyboard alone plays a whole board', async ({ page }) => {
    const { instance, bag, points } = boardOf(freeBoard(model, '10', 'keys'));
    const shell = await openGame(page, 'en/carry-on/?seed=keys&level=10');
    // One stop of the Tab key for the whole table; the arrows move on it.
    await expect(page.locator('.carry-tap[tabindex="0"]')).toHaveCount(1);
    await page.locator('.carry-tap[tabindex="0"]').focus();
    const at = () =>
      page.evaluate(() => Number(document.activeElement?.closest('[data-thing]')?.getAttribute('data-thing')));
    expect(await at()).toBe(0);
    const seen = new Set<number>();
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'End', 'Home']) {
      await page.keyboard.press(key);
      seen.add(await at());
    }
    expect(seen.size).toBeGreaterThan(3);
    expect(await at()).toBe(0);

    // Home, then to the right: every card in reading order. Enter and the space bar both pack.
    for (const [k, thing] of bag.entries()) {
      await page.keyboard.press('Home');
      for (let step = 0; step < thing; step++) await page.keyboard.press('ArrowRight');
      expect(await at()).toBe(thing);
      const name = nameOf(instance, thing, 'en');
      await expect(page.locator(':focus')).toHaveAccessibleName(new RegExp(`^${name}, .*: put it in the bag$`));
      await page.keyboard.press(k % 2 === 0 ? 'Enter' : 'Space');
      await expect(page.locator(':focus')).toHaveAccessibleName(new RegExp(`^${name}, .*: take it out$`));
    }
    await expect(shell.mine).toHaveText(points(bag));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.reveal.focus();
    await page.keyboard.press('Enter');
    // The button is gone: the focus goes on to the card.
    await expect(shell.headline).toBeFocused();
  });

  test('the board, the status and the tools are in sight at once', async ({ page, isMobile }) => {
    if (!isMobile) await page.setViewportSize({ width: 1280, height: 800 });
    const { height } = page.viewportSize()!;
    for (const level of model.levels) {
      const shell = await openGame(page, `en/carry-on/?seed=insight&level=${level.id}`);
      await expect(page.locator('.carry-card')).toHaveCount(level.things);
      // On a phone the tools stand below the hint, one flick away on the smallest ones.
      for (const part of [shell.status, shell.board, shell.hint, ...(isMobile ? [] : [shell.undo, shell.reset])]) {
        const box = await restingBox(page, part);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
      }
    }
  });

  test('the board on the home page is the same board', async ({ page, context }) => {
    // The home page shows another game every day: a day of Carry-On's.
    const live = catalog.filter((game) => game.status === 'live' && !game.download).map((game) => game.id);
    let day = TODAY;
    while (featuredGame(day, live) !== 'carry-on') day = addDays(day, 1);
    await context.clock.setSystemTime(new Date(`${day}T10:00:00`));
    const { bag, points } = boardOf(dailyBoard(model, day));

    const home = await openGame(page, 'en/');
    await tap(page, bag.slice(0, 2));
    await expect(home.mine).toHaveText(points(bag.slice(0, 2)));
    // What is begun here goes on there, and the other way round.
    await page.getByRole('link', { name: 'Open the game' }).click();
    const shell = await openGame(page, 'en/carry-on/');
    await expect(shell.mine).toHaveText(points(bag.slice(0, 2)));
    await tap(page, bag.slice(2));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await page.goto('en/');
    await expect(home.gap).toBeVisible();
    await home.reveal.click();
    await page.getByRole('link', { name: 'Full result' }).click();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(points(bag));
  });
});

test.describe('when the engine cannot start', () => {
  test.use({ expected: /engine\/knapsack|ERR_FAILED/, contextOptions: { reducedMotion: 'reduce' } });

  test('the board is played all the same, and nothing is compared', async ({ page }) => {
    await page.route('**/engine/knapsack.*', (route) => route.abort());
    const { bag, points } = daily;
    const shell = await openGame(page, 'en/carry-on/');
    await tap(page, bag);
    await expect(shell.mine).toHaveText(points(bag));
    await expect(page.getByTestId('engine-off')).toContainText('optimaru could not start on this device', {
      timeout: 30_000,
    });
    await expect(shell.gap).toHaveCount(0);
    await shell.reveal.click();
    await expect(shell.result).toHaveAttribute('data-outcome', 'solo');
    await expect(page.getByTestId('result-mine')).toHaveText(points(bag));
    // Nothing on the board speaks of a side that is not there.
    await expect(shell.board).not.toContainText('optimaru');
    const text = (await shell.shareText.textContent())!;
    expect(text).toContain(`my answer: ${points(bag)}`);
    expect(text).not.toContain('%');
  });
});
