// Round Trip on the built site, played the way visitors play it: with a mouse on the desktop project, with a
// finger on the phone project. The boards and the numbers they must show come from the game's own model, and
// optimaru's answer from the engine under Node, which must be the one the page computes.
import { catalog } from '../../src/games/catalog';
import { model, crossings, nearestLeg, uncross, FIELD } from '../../src/games/round-trip/model';
import { loopLength, moveIntoLeg, nearestFirst, nodeAt } from '../../src/lib/loop';
import type { RoundTripInstance } from '../../src/games/round-trip/model';
import { locales } from '../../src/i18n';
import type { BoardRef } from '../../src/lib/board';
import { dailyBoard, freeBoard, readBoard } from '../../src/lib/board';
import { addDays, featuredGame } from '../../src/lib/daily';
import { levelOf } from '../../src/lib/game';
import { formatGap, gapTo } from '../../src/lib/scoring';
import type { ShellParts } from '../../src/lib/testing/e2e';
import { drag, expect, findMap, openGame, parUnderNode, press, restingBox, test } from '../../src/lib/testing/e2e';
import type { Page } from '@playwright/test';

const TODAY = '2026-12-26';
test.use({ today: TODAY });

/** A board of the model, and what its loops measure. */
function boardOf(board: BoardRef) {
  const level = levelOf(model, board.level);
  const instance = model.generate(board.seed, level);
  return {
    level,
    instance,
    order: nearestFirst(instance),
    length: (order: readonly number[], lang: 'en' | 'ko' = 'en') => model.format(loopLength(instance, order), lang),
  };
}

const mapOf = (page: Page, instance: RoundTripInstance) =>
  findMap(page, { width: FIELD, height: FIELD, nodes: instance.points, padding: 'none' });

/** Taps stops one after the other, by where they are on the map. */
async function visit(page: Page, instance: RoundTripInstance, stops: readonly number[]): Promise<void> {
  const at = await mapOf(page, instance);
  for (const stop of stops) await press(page, at(instance.points[stop]!));
}

/** The line of the share text that starts with some words. */
const line = async (shell: ShellParts, start: string): Promise<string | undefined> =>
  (await shell.shareText.textContent())?.split('\n').find((text) => text.startsWith(start));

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
    const { instance, level, order } = daily;
    const par = await parUnderNode(model, instance, level);
    const gap = gapTo(loopLength(instance, order), par.value, model.better);
    expect(gap.outcome).toBe('behind');

    const shell = await openGame(page, `${lang}/round-trip/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(lang === 'en' ? 'Round Trip' : '한 바퀴');
    await expect(shell.name).toHaveText(lang === 'en' ? '#3 \u00b7 Dec 26' : '#3 \u00b7 12월 26일');

    // The number runs along from the first tap. optimaru's stays sealed, whether it is done or not.
    await visit(page, instance, order.slice(0, 1));
    await expect(shell.mine).toHaveText(daily.length(order.slice(0, 1), lang));
    await visit(page, instance, order.slice(1, 6));
    await expect(shell.mine).toHaveText(daily.length(order.slice(0, 6), lang));
    await expect(shell.sealed).toBeVisible();
    await expect(shell.par).toHaveCount(0);
    await expect(shell.gap).toHaveCount(0);

    // A tap on the last stop steps back.
    await visit(page, instance, order.slice(5, 6));
    await expect(shell.mine).toHaveText(daily.length(order.slice(0, 5), lang));

    // The last stop closes the loop: the first try is recorded and the gap appears.
    await visit(page, instance, order.slice(5));
    await expect(shell.mine).toHaveText(daily.length(order, lang));
    await expect(shell.par).toHaveText(model.format(par.value, lang), { timeout: 30_000 });
    await expect(shell.gap).toContainText(formatGap(gap.ratio, lang));

    // The reveal: optimaru's steps play over the player's loop, then the card.
    await shell.reveal.click();
    await expect(shell.result).toBeVisible({ timeout: 20_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'behind');
    await expect(page.getByTestId('result-mine')).toHaveText(daily.length(order, lang));
    await expect(page.getByTestId('result-par')).toHaveText(model.format(par.value, lang));
    await expect(page.getByTestId('result-gap')).toHaveText(formatGap(gap.ratio, lang));
    await expect(shell.result).toContainText(lang === 'en' ? '1-day streak' : '1일 연속');

    // What is shared: the attempt in a few lines, ending with the link to this very board.
    const text = (await shell.shareText.textContent())!.split('\n');
    expect(text[0]).toBe(`optimaru play \u00b7 ${lang === 'en' ? 'Round Trip' : '한 바퀴'} #3`);
    expect(text[1]).toContain(formatGap(gap.ratio, lang));
    expect(text.at(-1)).toBe(new URL(`${lang}/round-trip/?d=${TODAY}&vs=${loopLength(instance, order)}`, baseURL).href);
    await shell.copy.click();
    await expect(shell.result).toContainText(lang === 'en' ? 'Copied.' : '복사했습니다.');
    if (browserName !== 'firefox') {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text.join('\n'));
    }

    // The home page remembers.
    await page.goto(`${lang}/`);
    const card = page.locator('#games .card').first();
    await expect(card.locator('.today-badge')).toContainText(formatGap(gap.ratio, lang));
  });
}

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('the loop is polished: uncrossed, a stop moved, undone', async ({ page }) => {
    const { instance, level } = daily;
    const shell = await openGame(page, 'en/round-trip/');
    // A loop with exactly the crossings of its worst neighbour: the nearest-first loop with two stops swapped.
    const order = [...daily.order];
    [order[3], order[9]] = [order[9]!, order[3]!];
    await visit(page, instance, order);
    await expect(shell.mine).toHaveText(daily.length(order));
    const marks = crossings(instance, order);
    expect(marks.length).toBeGreaterThan(0);
    await expect(page.locator('[data-spot]')).toHaveCount(marks.length);

    // One tap on a mark uncrosses it.
    const [{ a, b } = { a: 0, b: 0 }] = marks;
    const uncrossed = uncross(order, a, b);
    const mark = await restingBox(page, page.locator(`[data-spot="${a}-${b}"]`));
    await press(page, { x: mark.x + mark.width / 2, y: mark.y + mark.height / 2 });
    await expect(shell.mine).toHaveText(daily.length(uncrossed));
    await expect(shell.hint).toContainText('Uncrossed');

    // Undo and redo, by button and by key.
    await shell.undo.click();
    await expect(shell.mine).toHaveText(daily.length(order));
    await shell.redo.click();
    await expect(shell.mine).toHaveText(daily.length(uncrossed));
    await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.mine).toHaveText(daily.length(order));
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(shell.mine).toHaveText(daily.length(uncrossed));

    // A stop dragged onto the middle of another leg goes there: the best such move there is.
    let best = { stop: 0, leg: 0, change: Infinity, to: { x: 0, y: 0 } };
    for (let stop = 1; stop <= instance.stops; stop++) {
      const rest = uncrossed.filter((other) => other !== stop);
      for (let leg = 0; leg <= rest.length; leg++) {
        const [p, q] = [instance.points[nodeAt(rest, leg)]!, instance.points[nodeAt(rest, leg + 1)]!];
        const to = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        if (nearestLeg(instance, rest, to) !== leg) continue;
        const change = loopLength(instance, moveIntoLeg(uncrossed, stop, leg)) - loopLength(instance, uncrossed);
        if (change < best.change) best = { stop, leg, change, to };
      }
    }
    expect(best.change).toBeLessThan(0);
    const at = await mapOf(page, instance);
    await drag(page, [at(instance.points[best.stop]!), at(best.to)]);
    const moved = moveIntoLeg(uncrossed, best.stop, best.leg);
    await expect(shell.mine).toHaveText(daily.length(moved));
    await expect(shell.hint).toContainText('Moved');

    // The result counts what was done, and tells the first try from the last. The undone steps are not edits.
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    const par = await parUnderNode(model, instance, level);
    const gap = (value: readonly number[]) =>
      formatGap(gapTo(loopLength(instance, value), par.value, 'lower').ratio, 'en');
    expect(await line(shell, 'first try')).toContain(gap(order));
    expect(await line(shell, '2 fixes')).toContain(gap(moved));
  });

  test('a tie ends the board by itself', async ({ page }) => {
    const { instance, level } = daily;
    const par = await parUnderNode(model, instance, level);
    const shell = await openGame(page, 'en/round-trip/');
    await visit(page, instance, par.answer.order);
    await expect(shell.headline).toHaveText('You tied optimaru.', { timeout: 30_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'tie');
    await expect(shell.reveal).toHaveCount(0);
    expect(await line(shell, 'first try')).toMatch(/0\.0%\s+\u25a0{5}\s+tied optimaru$/);

    // The way on to Dispatch is there as soon as the site has that page, and not before.
    const open = catalog.some((game) => game.id === 'dispatch' && game.status === 'live');
    await expect(shell.next).toHaveCount(open ? 1 : 0);
    if (open) await expect(shell.next.getByRole('link')).toHaveAttribute('href', /\/en\/dispatch\/$/);

    // Another go is practice, and says so where it is shared.
    await shell.again.click();
    await expect(shell.sealed).toBeVisible();
    await visit(page, instance, par.answer.order);
    await expect(shell.result).toContainText('not recorded');
    expect(await line(shell, 'optimaru play')).toBe('optimaru play \u00b7 Round Trip #3 \u00b7 practice');
  });

  test('optimaru goes on from the stops taken so far, and the board comes back', async ({ page, baseURL }) => {
    const { instance, level, order } = daily;
    const begun = order.slice(0, 7);
    const [par, rest] = [
      await parUnderNode(model, instance, level),
      await parUnderNode(model, instance, level, undefined, { order: begun }),
    ];
    expect(rest.answer.order.slice(0, 7)).toEqual(begun);
    const filled = model.format(rest.value, 'en');

    let shell = await openGame(page, 'en/round-trip/');
    await expect(shell.ask).toHaveCount(0);
    await visit(page, instance, begun);
    await shell.ask.click();
    await expect(shell.fill.value).toHaveText(filled, { timeout: 30_000 });
    await expect(shell.fill.said).toHaveText(`With your 7 decisions kept, the best optimaru found is ${filled}.`);
    // The player's number is still their own, the board takes no stop, and par is as sealed as it was.
    await visit(page, instance, order.slice(7, 8));
    await expect(shell.mine).toHaveText(daily.length(begun));
    await expect(shell.par).toHaveCount(0);
    await shell.fill.back.click();
    await expect(shell.sealed).toBeVisible();
    await expect(shell.status).toContainText('7 of 18');

    // A reload forgets neither the board nor that somebody asked. The same question is not counted twice.
    await page.reload();
    shell = await openGame(page, 'en/round-trip/');
    await shell.ask.click();
    await expect(shell.fill.value).toHaveText(filled, { timeout: 30_000 });
    await shell.fill.take.click();
    await expect(shell.mine).toHaveText(filled);
    await expect(shell.gap).toContainText('Together');
    await expect(shell.hint).toContainText('optimaru finished the puzzle.');
    // One step back is the player's own board.
    await shell.undo.click();
    await expect(shell.mine).toHaveText(daily.length(begun));
    await shell.redo.click();
    await expect(shell.mine).toHaveText(filled);

    // The result is nobody's alone: no rank, no streak, and no number for a friend to beat.
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    await expect(shell.result).toHaveAttribute('data-outcome', 'joint');
    await expect(shell.result).toContainText('You asked optimaru once on the way.');
    await expect(shell.result).not.toContainText('streak');
    const gap = formatGap(gapTo(rest.value, par.value, 'lower').ratio, 'en');
    expect(await line(shell, 'finished together')).toBe(`finished together with optimaru  ${gap}`);
    expect(await line(shell, 'asked')).toBe('asked optimaru once');
    expect(await line(shell, 'http')).toBe(new URL(`en/round-trip/?d=${TODAY}`, baseURL).href);
    await page.goto('en/');
    await expect(page.locator('#games .card').first().locator('.today-badge')).toHaveText('Done with optimaru');
  });

  test('who only asked has finished alone, and it is told', async ({ page }) => {
    const { instance, order } = daily;
    const shell = await openGame(page, 'en/round-trip/');
    for (const [from, to] of [
      [0, 5],
      [5, 9],
    ] as const) {
      await visit(page, instance, order.slice(from, to));
      await shell.ask.click();
      await expect(shell.fill.said).toContainText(`With your ${to} decisions kept`, { timeout: 30_000 });
      await page.keyboard.press('Escape');
      await expect(shell.fill.back).toHaveCount(0);
    }
    await visit(page, instance, order.slice(9));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.reveal.click();
    await expect(shell.result).toHaveAttribute('data-outcome', 'behind');
    await expect(shell.result).toContainText('1-day streak');
    expect(await line(shell, 'asked')).toBe('asked optimaru twice');
  });

  test('after the end the slider says where the gap opened', async ({ page }) => {
    const { instance, level, order } = daily;
    const shell = await openGame(page, 'en/round-trip/');
    await visit(page, instance, order);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.reveal.click();
    await shell.where.click();
    await expect(shell.fill.range).toBeFocused();
    await expect(shell.fill.range).toHaveValue('9');
    await expect(shell.fill.line).toHaveText(/^The largest gap came at decision \d+: \+[\d.]+ km\.$/, {
      timeout: 60_000,
    });

    // Each place of the slider is what the engine makes of that many stops: with the arrow keys, and with a tap.
    const length = async (): Promise<number> => Math.round(10 * Number.parseFloat(await shell.fill.value.innerText()));
    const seven = await parUnderNode(model, instance, level, undefined, { order: order.slice(0, 7) });
    const strip = await restingBox(page, page.locator('.fill-bars'));
    await press(page, { x: strip.x + (strip.width * 7) / 18, y: strip.y + strip.height / 2 });
    await expect(shell.fill.range).toHaveValue('7');
    await expect(shell.fill.value).toHaveText(model.format(seven.value, 'en'));
    await expect(shell.fill.range).toHaveAttribute('aria-valuetext', /^First 7 of my 18 decisions kept: /);
    await page.keyboard.press('Home');
    await expect(shell.fill.value).toHaveText(model.format((await parUnderNode(model, instance, level)).value, 'en'));

    // The costliest decision cost what the line says: the difference between two places next to each other.
    const [, worst, cost] = /decision (\d+): \+([\d.]+) km/.exec(await shell.fill.line.innerText()) ?? [];
    for (let k = 1; k < Number(worst); k++) await page.keyboard.press('ArrowRight');
    await expect(shell.fill.range).toHaveValue(String(Number(worst) - 1));
    const before = await length();
    await page.keyboard.press('ArrowRight');
    await expect(shell.fill.range).toHaveValue(String(worst));
    expect((await length()) - before).toBe(Math.round(10 * Number(cost)));

    // A look back changes nothing about the result, and nobody is counted as having asked.
    await expect(shell.fill.take).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(shell.fill.range).toHaveCount(0);
    await expect(shell.where).toBeFocused();
    expect(await line(shell, 'asked')).toBeUndefined();
  });

  test('a refresh in the middle restores the board and its undo steps', async ({ page }) => {
    const { instance, order } = daily;
    let shell = await openGame(page, 'en/round-trip/');
    await visit(page, instance, order.slice(0, 7));
    await expect(shell.status).toContainText('7 of 18');
    await page.reload();
    shell = await openGame(page, 'en/round-trip/');
    await expect(shell.status).toContainText('7 of 18');
    await expect(shell.mine).toHaveText(daily.length(order.slice(0, 7)));
    await shell.undo.click();
    await expect(shell.mine).toHaveText(daily.length(order.slice(0, 6)));

    // It goes on from there, and a finished board stays finished.
    await visit(page, instance, order.slice(6));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    await page.reload();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(daily.length(order));
  });

  test('a finger whose end nobody tells of does not block the board', async ({ page }) => {
    const { instance, order } = daily;
    const shell = await openGame(page, 'en/round-trip/');
    const at = (await mapOf(page, instance))(instance.points[order[1]!]!);
    // What a system gesture can leave behind: a pointer that went down, and neither came up nor was taken away.
    await page.evaluate(({ x, y }) => {
      const lost = { bubbles: true, isPrimary: true, pointerId: 77, pointerType: 'touch', clientX: x, clientY: y };
      document.elementFromPoint(x, y)?.dispatchEvent(new PointerEvent('pointerdown', lost));
    }, at);
    await visit(page, instance, order.slice(0, 2));
    await expect(shell.mine).toHaveText(daily.length(order.slice(0, 2)));
  });

  test('free play: the address is the board', async ({ page }) => {
    const small = boardOf(freeBoard(model, '10', 'k3x9qf'));
    const shell = await openGame(page, 'en/round-trip/?seed=k3x9qf&level=10');
    await expect(shell.name).toHaveText('10 stops');
    await visit(page, small.instance, small.order.slice(0, 2));
    await expect(shell.mine).toHaveText(small.length(small.order.slice(0, 2)));

    // Another size is another board with an address of its own, and Back is the board before, as it was left.
    await page.getByRole('button', { name: '25 stops' }).click();
    await expect(page).toHaveURL(/\?seed=[a-z0-9]{6}&level=25$/);
    await expect(shell.name).toHaveText('25 stops');
    const { board } = readBoard(model, new URL(page.url()).search, TODAY);
    const large = boardOf(board);
    await visit(page, large.instance, large.order.slice(0, 1));
    await expect(shell.mine).toHaveText(large.length(large.order.slice(0, 1)));
    await page.goBack();
    await expect(shell.name).toHaveText('10 stops');
    await expect(shell.mine).toHaveText(small.length(small.order.slice(0, 2)));

    await page.getByTestId('daily').click();
    await expect(shell.name).toHaveText('#3 \u00b7 Dec 26');
    expect(new URL(page.url()).search).toBe('');
  });

  test('a friend\u2019s link opens their board and says how they did', async ({ page }) => {
    const past = boardOf(dailyBoard(model, '2026-12-24'));
    const par = await parUnderNode(model, past.instance, past.level);
    const theirs = loopLength(past.instance, past.order);
    const shell = await openGame(page, `en/round-trip/?d=2026-12-24&vs=${theirs}`);
    await expect(shell.name).toHaveText('#1 \u00b7 Dec 24');
    const percent = formatGap(gapTo(theirs, par.value, 'lower').ratio, 'en').replace('+', '');
    await expect(page.getByText(`A friend finished ${percent} behind optimaru.`)).toBeVisible({ timeout: 30_000 });
    // Their number itself would give par away: it comes with the first try.
    await expect(shell.board.locator('..')).not.toContainText(past.length(past.order));

    await visit(page, past.instance, past.order);
    await shell.reveal.click();
    await expect(shell.result).toContainText(`Your friend: ${past.length(past.order)} \u00b7 the same as yours`);
    await expect(shell.result).toContainText('This was the puzzle of Dec 24, so it does not count for your streak.');
  });

  test('the keyboard alone plays a whole board', async ({ page }) => {
    const { order, length } = boardOf(freeBoard(model, '10', 'keys'));
    const shell = await openGame(page, 'en/round-trip/?seed=keys&level=10');
    const target = (stop: number) => page.locator(`.rmap-target[data-node="${stop}"]`);
    // One stop of the Tab key for the whole map; the arrows move on it.
    await expect(page.locator('.rmap-target[tabindex="0"]')).toHaveCount(1);
    await page.locator('.rmap-target[tabindex="0"]').focus();
    const before = await page.evaluate(() => document.activeElement?.getAttribute('data-node'));
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) await page.keyboard.press(key);
    const after = await page.evaluate(() => document.activeElement?.getAttribute('data-node'));
    expect([before, after].every((node) => Number(node) > 0)).toBe(true);

    for (const [i, stop] of order.entries()) {
      await target(stop).focus();
      await page.keyboard.press('Enter');
      if (i !== 3) continue;
      // The question takes the focus along, to the way back, and gives it back.
      await shell.ask.focus();
      await page.keyboard.press('Enter');
      await expect(shell.fill.back).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(shell.ask).toBeFocused();
    }
    await expect(shell.mine).toHaveText(length(order));
    // Pick a stop up and put it down beside another one: the same move as a drag.
    await target(order[0]!).focus();
    await page.keyboard.press('Enter');
    await expect(shell.hint).toContainText('Picked up');
    await page.keyboard.press('Escape');
    await expect(shell.hint).not.toContainText('Picked up');
    await shell.reveal.focus();
    await page.keyboard.press('Enter');
    // The button is gone: the focus goes on to the card.
    await expect(shell.headline).toBeFocused();
  });

  test('the board on the home page is the same board', async ({ page, context }) => {
    // The home page shows another game every weekday once there are more: a day of Round Trip's.
    const live = catalog.filter((game) => game.status === 'live' && !game.download).map((game) => game.id);
    let day = TODAY;
    while (featuredGame(day, live) !== 'round-trip') day = addDays(day, 1);
    await context.clock.setSystemTime(new Date(`${day}T10:00:00`));
    const { instance, order, length } = boardOf(dailyBoard(model, day));

    const home = await openGame(page, 'en/');
    await visit(page, instance, order.slice(0, 5));
    await expect(home.mine).toHaveText(length(order.slice(0, 5)));
    // There is no room for the strip on the home page: optimaru is asked on the game's own.
    await expect(home.ask).toHaveCount(0);
    // What is begun here goes on there, and the other way round.
    await page.getByRole('link', { name: 'Open the game' }).click();
    const shell = await openGame(page, 'en/round-trip/');
    await expect(shell.mine).toHaveText(length(order.slice(0, 5)));
    await visit(page, instance, order.slice(5));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await page.goto('en/');
    await expect(home.gap).toBeVisible();
    await home.reveal.click();
    await page.getByRole('link', { name: 'Full result' }).click();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(length(order));
  });
});

test.describe('when the engine cannot start', () => {
  test.use({ expected: /engine\/routing|ERR_FAILED/, contextOptions: { reducedMotion: 'reduce' } });

  test('the board is played all the same, and nothing is compared', async ({ page }) => {
    await page.route('**/engine/routing.*', (route) => route.abort());
    const { instance, order } = daily;
    const shell = await openGame(page, 'en/round-trip/');
    await visit(page, instance, order);
    await expect(shell.mine).toHaveText(daily.length(order));
    await expect(page.getByTestId('engine-off')).toContainText('optimaru could not start on this device', {
      timeout: 30_000,
    });
    await expect(shell.gap).toHaveCount(0);
    await expect(shell.ask).toHaveCount(0);
    await expect(shell.reveal).toHaveText('Finish');
    await shell.reveal.click();
    await expect(shell.result).toHaveAttribute('data-outcome', 'solo');
    await expect(page.getByTestId('result-mine')).toHaveText(daily.length(order));
    const text = (await shell.shareText.textContent())!;
    expect(text).toContain(`my answer: ${daily.length(order)}`);
    expect(text).not.toContain('%');
  });
});
