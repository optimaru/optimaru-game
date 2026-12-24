// Shop Floor on the built site, played the way visitors play it: with a mouse on the desktop project, with a finger
// on the phone project. The boards and the numbers they must show come from the game's own model, and optimaru's
// answer from the engine under Node, which must be the one the page computes.
import type { Page } from '@playwright/test';
import { catalog } from '../../src/games/catalog';
import { obviousPlans } from '../../src/games/shop-floor/generate';
import { model } from '../../src/games/shop-floor/model';
import type { Block, Plan, ShopFloorInstance } from '../../src/games/shop-floor/plan';
import { decidingPairs, moveAhead, moveTo, planOf, slackOf } from '../../src/games/shop-floor/plan';
import { movedSteps, spanOf } from '../../src/games/shop-floor/view';
import { locales } from '../../src/i18n';
import type { BoardRef } from '../../src/lib/board';
import { dailyBoard, freeBoard, readBoard } from '../../src/lib/board';
import { addDays, featuredGame } from '../../src/lib/daily';
import { levelOf } from '../../src/lib/game';
import { formatGap, gapTo } from '../../src/lib/scoring';
import type { ShellParts } from '../../src/lib/testing/e2e';
import { drag, expect, openGame, parUnderNode, press, restingBox, test } from '../../src/lib/testing/e2e';

const TODAY = '2026-12-26';
test.use({ today: TODAY });

/** A board of the model, a plan somebody might make on it, and when its plans end. */
function boardOf(board: BoardRef) {
  const level = levelOf(model, board.level);
  const instance = model.generate(board.seed, level);
  // A, B, C, D and round again: later than it has to be on every board.
  const order = obviousPlans(instance).at(-1)!.order;
  const plan = (jobs: readonly number[]): Plan => planOf(instance, { order: jobs });
  return {
    level,
    instance,
    order,
    plan,
    end: (jobs: readonly number[], lang: 'en' | 'ko' = 'en') => model.format(plan(jobs).end, lang),
  };
}

/** Presses the middle of something on the board, by its name there: job-0, block-5, mark-3-7. */
async function tap(page: Page, spot: string): Promise<void> {
  const part = page.locator(`[data-spot="${spot}"]`);
  // The home page has words above the board: on a low window the last jobs stand below the edge.
  await part.scrollIntoViewIfNeeded();
  const { x, y, width, height } = await restingBox(page, part);
  await press(page, { x: x + width / 2, y: y + height / 2 });
}

/** Sends the next steps of these jobs to their machines. */
async function place(page: Page, jobs: readonly number[]): Promise<void> {
  for (const job of jobs) await tap(page, `job-${job}`);
  // Behind the last step the jobs fold away. For that long the chart takes no press: it would be a tap too many.
  if ((await page.locator('.sf-in[data-phase="build"]').count()) === 0) await page.waitForTimeout(320);
}

/** The steps drawn in some way, by their numbers. */
const drawn = (page: Page, side: string, look: string): Promise<number[]> =>
  page
    .locator(`.sf-chart[data-side="${side}"] .sf-block[data-look="${look}"]`)
    .evaluateAll((blocks) => blocks.map((block) => Number((block as HTMLElement).dataset.block)));

const inOrder = (ids: Iterable<number>): number[] => [...ids].sort((a, b) => a - b);

/** The mark between two steps. */
const markOf = (a: Block, b: Block): string => `mark-${inOrder([a.id, b.id]).join('-')}`;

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
    const { instance, level, order, plan, end } = daily;
    const par = await parUnderNode(model, instance, level);
    const gap = gapTo(plan(order).end, par.value, model.better);
    expect(gap.outcome).toBe('behind');

    const shell = await openGame(page, `${lang}/shop-floor/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(lang === 'en' ? 'Shop Floor' : '공장 일정');
    await expect(shell.name).toHaveText(lang === 'en' ? '#3 \u00b7 Dec 26' : '#3 \u00b7 12월 26일');

    // The first tap puts the first step on its machine, and the number runs along. optimaru's stays sealed.
    await place(page, order.slice(0, 1));
    await expect(page.locator('.sf-block')).toHaveCount(1);
    await expect(shell.mine).toHaveText(end(order.slice(0, 1), lang));
    await place(page, order.slice(1, 6));
    await expect(shell.mine).toHaveText(end(order.slice(0, 6), lang));
    await expect(shell.sealed).toBeVisible();
    await expect(shell.par).toHaveCount(0);
    await expect(shell.gap).toHaveCount(0);

    // A tap on the step that was placed last takes it back.
    await tap(page, `block-${plan(order.slice(0, 6)).blocks.at(-1)!.id}`);
    await expect(page.locator('.sf-block')).toHaveCount(5);
    await expect(shell.mine).toHaveText(end(order.slice(0, 5), lang));

    // The last step completes the plan: the first try is recorded and the gap appears.
    await place(page, order.slice(5));
    await expect(shell.mine).toHaveText(end(order, lang));
    await expect(shell.par).toHaveText(model.format(par.value, lang), { timeout: 30_000 });
    await expect(shell.gap).toContainText(formatGap(gap.ratio, lang));

    // The reveal: optimaru's steps play under the player's plan, then the card.
    await shell.reveal.click();
    await expect(page.locator('.sf-chart')).toHaveCount(2);
    await expect(shell.result).toBeVisible({ timeout: 20_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'behind');
    await expect(page.getByTestId('result-mine')).toHaveText(end(order, lang));
    await expect(page.getByTestId('result-par')).toHaveText(model.format(par.value, lang));
    await expect(page.getByTestId('result-gap')).toHaveText(formatGap(gap.ratio, lang));

    // In both charts the steps stand out that the other plan has in another order.
    const moved = inOrder(movedSteps(plan(order), planOf(instance, par.answer)));
    expect(moved.length).toBeGreaterThan(1);
    expect(inOrder(await drawn(page, 'mine', 'moved'))).toEqual(moved);
    expect(inOrder(await drawn(page, 'rival', 'moved'))).toEqual(moved);

    // What is shared: the attempt in a few lines, ending with the link to this very board.
    const text = (await shell.shareText.textContent())!.split('\n');
    expect(text[0]).toBe(`optimaru play \u00b7 ${lang === 'en' ? 'Shop Floor' : '공장 일정'} #3`);
    expect(text[1]).toContain(formatGap(gap.ratio, lang));
    expect(text.at(-1)).toBe(new URL(`${lang}/shop-floor/?d=${TODAY}&vs=${plan(order).end}`, baseURL).href);
    await shell.copy.click();
    await expect(shell.result).toContainText(lang === 'en' ? 'Copied.' : '복사했습니다.');
    if (browserName !== 'firefox') {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text.join('\n'));
    }
  });
}

test('taps as fast as they come: every one counts, and one too many does nothing', async ({ page }) => {
  const { instance, order, end } = daily;
  const shell = await openGame(page, 'en/shop-floor/');
  const at: { x: number; y: number }[] = [];
  for (const job of instance.jobs.keys()) {
    const { x, y, width, height } = await restingBox(page, page.locator(`[data-spot="job-${job}"]`));
    at.push({ x: x + width / 2, y: y + height / 2 });
  }
  // The steps are still on their way to the machines, over the other jobs, when the next tap comes. The one after the
  // last step comes down on the chart, which has grown to where the job was.
  for (const job of [...order, order.at(-1)!]) await press(page, at[job]!);
  await expect(shell.mine).toHaveText(end(order));
  await expect(page.locator('.sf-block')).toHaveCount(order.length);
  await expect(page.locator('[data-picked]')).toHaveCount(0);
});

/** An obvious plan of the board, and the swap that helps it most without making it as good as `par`. */
function firstSwap(instance: ShopFloorInstance, par = 0) {
  const found = obviousPlans(instance)
    .flatMap(({ order }) => {
      const plan = planOf(instance, { order });
      return decidingPairs(plan, slackOf(plan)).map((pair) => {
        const swapped = moveAhead(instance, order, pair.after.id)!.order;
        const { end } = planOf(instance, { order: swapped });
        return { order, pair, swapped, gain: end > par ? plan.end - end : 0 };
      });
    })
    .reduce((a, b) => (b.gain > a.gain ? b : a));
  expect(found.gain).toBeGreaterThan(0);
  return found;
}

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('the plan is polished: two steps swapped, undone, one dragged past its neighbours', async ({ page }) => {
    const { instance, level, plan, end } = daily;
    const par = await parUnderNode(model, instance, level);
    const { order, pair, swapped } = firstSwap(instance, par.value);
    const shell = await openGame(page, 'en/shop-floor/');
    await place(page, order);
    await expect(shell.mine).toHaveText(end(order));

    // The steps that decide the end stand out, with a mark between any two that are neighbours on a machine.
    const slack = slackOf(plan(order));
    const deciding = [...slack].filter(([, spare]) => spare === 0).map(([id]) => id);
    expect(inOrder(await drawn(page, 'mine', 'chain'))).toEqual(inOrder(deciding));
    await expect(page.locator('.sf-mark')).toHaveCount(decidingPairs(plan(order), slack).length);

    // One tap on a mark swaps the two, and says what came of it.
    await tap(page, markOf(pair.before, pair.after));
    await expect(shell.mine).toHaveText(end(swapped));
    await expect(shell.hint).toContainText('now goes before');
    await expect(shell.hint).toContainText('earlier.');

    // Undo and redo, by button and by key.
    await shell.undo.click();
    await expect(shell.mine).toHaveText(end(order));
    await shell.redo.click();
    await expect(shell.mine).toHaveText(end(swapped));
    await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.mine).toHaveText(end(order));
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(shell.mine).toHaveText(end(swapped));

    // A step is dragged to the other end of its machine's row: the longest way there is that changes the number.
    const now = plan(swapped);
    const drags = now.lanes
      .flatMap((lane) =>
        [lane[0]!, lane.at(-1)!].map((block, i) => {
          const to = i === 0 ? lane.length - 1 : 0;
          return { block, to, lane, order: moveTo(instance, swapped, block.id, to).order };
        })
      )
      .filter((one) => plan(one.order).end !== now.end && plan(one.order).end !== par.value);
    const { block, to, lane, order: moved } = drags[0]!;
    const rest = lane.filter((other) => other !== block);
    const middle = (one: Block): number => (one.start + one.end) / 2;
    const chart = await restingBox(page, page.locator('.sf-plot'));
    const at = (time: number): number => chart.x + (time * chart.width) / spanOf(instance, now.end, par.value);
    const y = chart.y + ((block.machine + 0.3) * chart.height) / instance.machines;
    const goal = to === 0 ? middle(rest[0]!) - 0.5 : middle(rest.at(-1)!) + 0.5;
    await drag(page, [
      { x: at(middle(block)), y },
      { x: at(goal), y },
    ]);
    await expect(shell.mine).toHaveText(end(moved));
    await expect(shell.hint).toContainText('now goes before');

    // The result counts what was done, and tells the first try from the best plan. The undone steps are not edits.
    const kept = plan(moved).end < now.end ? moved : swapped;
    await shell.reveal.click();
    await expect(page.getByTestId('result-mine')).toHaveText(end(kept));
    const gap = (value: readonly number[]) => formatGap(gapTo(plan(value).end, par.value, 'lower').ratio, 'en');
    expect(await line(shell, 'first try')).toContain(gap(order));
    expect(await line(shell, '2 fixes')).toContain(gap(kept));
  });

  test('a step is picked up to change places with neighbours that decide nothing', async ({ page }) => {
    const { instance, order, plan, end } = daily;
    const shell = await openGame(page, 'en/shop-floor/');
    await place(page, order);
    const now = plan(order);
    const slack = slackOf(now);
    const pairs = decidingPairs(now, slack);
    // A step with time to spare, and the neighbour on its left.
    const lane = now.lanes.find((one) => one.slice(1).some(({ id }) => slack.get(id)! > 0))!;
    const at = lane.findIndex(({ id }, i) => i > 0 && slack.get(id)! > 0);
    const [before, block] = [lane[at - 1]!, lane[at]!];
    const box = await restingBox(page, page.locator(`[data-spot="block-${block.id}"]`));
    await press(page, { x: box.x + box.width / 2, y: box.y + box.height * 0.3 });
    await expect(shell.hint).toContainText('moving it alone gains nothing');
    await expect(page.locator('.sf-mark')).toHaveCount(pairs.length + (lane[at + 1] ? 2 : 1));
    await tap(page, markOf(before, block));
    await expect(shell.mine).toHaveText(end(moveAhead(instance, order, block.id)!.order));
    // Whatever was picked up is put down with the swap.
    await expect(page.locator('.sf-block[data-picked]')).toHaveCount(0);
  });

  test('a tie ends the board by itself', async ({ page }) => {
    const { instance, level } = daily;
    const par = await parUnderNode(model, instance, level);
    const shell = await openGame(page, 'en/shop-floor/');
    await place(page, par.answer.order);
    await expect(shell.headline).toHaveText('You tied optimaru.', { timeout: 30_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'tie');
    await expect(shell.reveal).toHaveCount(0);
    // The same plan is one chart.
    await expect(page.locator('.sf-chart')).toHaveCount(1);
    await expect(page.locator('.sf-chart')).toHaveAttribute('data-side', 'same');
    expect(await line(shell, 'first try')).toMatch(/0\.0%\s+\u25a0{5}\s+tied optimaru$/);

    // Another go is practice, and says so where it is shared.
    await shell.again.click();
    await expect(shell.sealed).toBeVisible();
    await expect(page.locator('.sf-block')).toHaveCount(0);
    await place(page, par.answer.order);
    await expect(shell.result).toContainText('not recorded');
    expect(await line(shell, 'optimaru play')).toBe('optimaru play \u00b7 Shop Floor #3 \u00b7 practice');
  });

  test('optimize from here: what is placed stays, and optimaru places the rest', async ({ page }) => {
    const { instance, level, order, plan, end } = daily;
    const ids = (blocks: readonly Block[]): number[] => inOrder(blocks.map((block) => block.id));
    const keep = { order: order.slice(0, 7) };
    const best = await parUnderNode(model, instance, level, undefined, keep);
    const shell = await openGame(page, 'en/shop-floor/');
    const ask = page.getByTestId('ask');
    await place(page, keep.order);
    await ask.click();
    await expect(page.getByTestId('fill-said')).toContainText(model.format(best.value, 'en'), { timeout: 30_000 });
    expect(await drawn(page, 'mine', 'plain')).toHaveLength(7);
    expect(inOrder(await drawn(page, 'mine', 'plain'))).toEqual(ids(plan(keep.order).blocks));
    expect(await drawn(page, 'mine', 'added')).toHaveLength(order.length - 7);

    // Back, and the board is as it was; taken, and it is one step to undo.
    await page.getByTestId('fill-back').click();
    await expect(page.locator('.sf-block')).toHaveCount(7);
    await expect(shell.mine).toHaveText(end(keep.order));
    await ask.click();
    await page.getByTestId('fill-take').click();
    await expect(shell.mine).toHaveText(model.format(best.value, 'en'));
    await expect(page.locator('.sf-block')).toHaveCount(order.length);
    await shell.undo.click();
    await expect(page.locator('.sf-block')).toHaveCount(7);

    // Of a finished plan the first few steps stay, or all of them, or none.
    await place(page, order.slice(7));
    await ask.click();
    const slider = page.getByTestId('fill-range');
    for (const kept of [5, order.length, 0]) {
      await slider.fill(String(kept));
      await expect(page.locator('.sf-block[data-look="added"]')).toHaveCount(order.length - kept);
      const stays = plan(order.slice(0, kept)).blocks;
      // The last step that stays is the decision the slider stands at.
      expect(inOrder(await drawn(page, 'mine', 'plain'))).toEqual(ids(stays.slice(0, -1)));
      expect(await drawn(page, 'mine', 'latest')).toEqual(ids(stays.slice(-1)));
    }
  });

  test('a refresh in the middle restores the board and its undo steps', async ({ page }) => {
    const { order, end } = daily;
    let shell = await openGame(page, 'en/shop-floor/');
    await place(page, order.slice(0, 7));
    await expect(shell.status).toContainText('7 of 16');
    await page.reload();
    shell = await openGame(page, 'en/shop-floor/');
    await expect(shell.status).toContainText('7 of 16');
    await expect(shell.mine).toHaveText(end(order.slice(0, 7)));
    await expect(page.locator('.sf-block')).toHaveCount(7);
    await shell.undo.click();
    await expect(shell.mine).toHaveText(end(order.slice(0, 6)));

    // It goes on from there, and a finished board stays finished.
    await place(page, order.slice(6));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    await page.reload();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(end(order));
  });

  test('a finger whose end nobody tells of does not block the board', async ({ page }) => {
    const { instance, plan, end } = daily;
    const { order, pair, swapped } = firstSwap(instance);
    const shell = await openGame(page, 'en/shop-floor/');
    await place(page, order);
    const block = plan(order).blocks[0]!;
    const box = await restingBox(page, page.locator(`[data-spot="block-${block.id}"]`));
    // What a system gesture can leave behind: a pointer that went down and moved, and neither came up nor was taken away.
    await page.evaluate(
      ({ x, y }) => {
        const finger = { bubbles: true, isPrimary: true, pointerId: 77, pointerType: 'touch', clientY: y };
        const part = document.elementFromPoint(x, y);
        part?.dispatchEvent(new PointerEvent('pointerdown', { ...finger, clientX: x }));
        part?.dispatchEvent(new PointerEvent('pointermove', { ...finger, button: -1, clientX: x + 30 }));
      },
      { x: box.x + box.width / 2, y: box.y + box.height * 0.3 }
    );
    // The next press ends it, and the one after that is an ordinary tap on a mark.
    await press(page, { x: box.x + box.width / 2, y: box.y + box.height * 0.3 });
    await tap(page, markOf(pair.before, pair.after));
    await expect(shell.mine).toHaveText(end(swapped));
  });

  test('free play: the address is the board', async ({ page }) => {
    const small = boardOf(freeBoard(model, '3x3', 'k3x9qf'));
    const shell = await openGame(page, 'en/shop-floor/?seed=k3x9qf&level=3x3');
    await expect(shell.name).toHaveText('3 jobs');
    await place(page, small.order.slice(0, 2));
    await expect(shell.mine).toHaveText(small.end(small.order.slice(0, 2)));

    // Another size is another board with an address of its own, and Back is the board before, as it was left.
    await page.getByRole('button', { name: '6 jobs' }).click();
    await expect(page).toHaveURL(/\?seed=[a-z0-9]{6}&level=6x5$/);
    await expect(shell.name).toHaveText('6 jobs');
    const { board } = readBoard(model, new URL(page.url()).search, TODAY);
    const large = boardOf(board);
    await expect(page.locator('.sf-job')).toHaveCount(6);
    await place(page, large.order.slice(0, 7));
    await expect(shell.mine).toHaveText(large.end(large.order.slice(0, 7)));
    await page.goBack();
    await expect(shell.name).toHaveText('3 jobs');
    await expect(shell.mine).toHaveText(small.end(small.order.slice(0, 2)));

    // The small board is played to its end, too.
    await place(page, small.order.slice(2));
    const par = await parUnderNode(model, small.instance, small.level);
    await expect(shell.par).toHaveText(model.format(par.value, 'en'), { timeout: 30_000 });
  });

  test('the keyboard alone plays a whole board', async ({ page }) => {
    const { instance, plan, end } = boardOf(freeBoard(model, '3x3', 'keys'));
    const { order, swapped } = firstSwap(instance);
    const shell = await openGame(page, 'en/shop-floor/?seed=keys&level=3x3');
    const focused = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.spot ?? '');
    // One stop of the Tab key for the whole board; the arrows move on it, Enter and Space press.
    await expect(page.locator('.sf [tabindex="0"]')).toHaveCount(1);
    await page.locator('.sf [tabindex="0"]').focus();
    expect(await focused()).toBe('job-0');
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toBe('job-1');
    await page.keyboard.press('ArrowUp');
    for (const [i, job] of order.entries()) {
      // The letter of a job is the job, too.
      if (i % 2 === 0) await page.keyboard.press('ABC'[job]!);
      else {
        while ((await focused()) !== `job-${job}`) {
          const at = Number((await focused()).slice(4));
          await page.keyboard.press(at < job ? 'ArrowDown' : 'ArrowUp');
        }
        await page.keyboard.press(i % 4 === 1 ? 'Enter' : 'Space');
      }
    }
    await expect(shell.mine).toHaveText(end(order));

    // The jobs are gone, and the focus went on to a mark. The arrows find the others.
    const now = plan(order);
    const pairs = decidingPairs(now, slackOf(now));
    const marks = pairs.map(({ before, after }) => markOf(before, after));
    expect(marks).toContain(await focused());
    const goal =
      marks[
        pairs.findIndex(({ after }) => plan(moveAhead(instance, order, after.id)!.order).end === plan(swapped).end)
      ]!;
    const seen = new Set<string>();
    for (const key of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown'].flatMap((key) => [
      key,
      ...Array<string>(8).fill('ArrowLeft'),
      ...Array<string>(8).fill('ArrowRight'),
    ])) {
      seen.add(await focused());
      await page.keyboard.press(key);
    }
    for (const mark of marks) expect(seen).toContain(mark);
    await page.locator(`[data-spot="${goal}"]`).focus();
    await page.keyboard.press('Enter');
    await expect(shell.mine).toHaveText(end(swapped));
    expect(await focused()).not.toBe('');

    // A step is picked up and put down again.
    await page.locator('.sf-block').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.sf-block[data-picked]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('.sf-block[data-picked]')).toHaveCount(0);

    if ((await shell.result.count()) === 0) {
      await shell.reveal.focus();
      await page.keyboard.press('Enter');
    }
    // The button is gone: the focus goes on to the card.
    await expect(shell.headline).toBeFocused();
  });

  test('the board on the home page is the same board', async ({ page, context }) => {
    // The home page shows another game every weekday: a day of Shop Floor's.
    const live = catalog.filter((game) => game.status === 'live' && !game.download).map((game) => game.id);
    expect(live).toContain('shop-floor');
    let day = TODAY;
    while (featuredGame(day, live) !== 'shop-floor') day = addDays(day, 1);
    await context.clock.setSystemTime(new Date(`${day}T10:00:00`));
    const { order, end } = boardOf(dailyBoard(model, day));

    const home = await openGame(page, 'en/');
    await place(page, order.slice(0, 5));
    await expect(home.mine).toHaveText(end(order.slice(0, 5)));
    // What is begun here goes on there, and the other way round.
    await page.getByRole('link', { name: 'Open the game' }).click();
    const shell = await openGame(page, 'en/shop-floor/');
    await expect(shell.mine).toHaveText(end(order.slice(0, 5)));
    await place(page, order.slice(5));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await page.goto('en/');
    await expect(home.gap).toBeVisible();
    await home.reveal.click();
    await page.getByRole('link', { name: 'Full result' }).click();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(end(order));
  });
});

test.describe('when the engine cannot start', () => {
  test.use({ expected: /engine\/jobshop|ERR_FAILED/, contextOptions: { reducedMotion: 'reduce' } });

  test('the board is played all the same, and nothing is compared', async ({ page }) => {
    await page.route('**/engine/jobshop.*', (route) => route.abort());
    const { order, end } = daily;
    const shell = await openGame(page, 'en/shop-floor/');
    await place(page, order);
    await expect(shell.mine).toHaveText(end(order));
    await expect(page.getByTestId('engine-off')).toContainText('optimaru could not start on this device', {
      timeout: 30_000,
    });
    await expect(shell.gap).toHaveCount(0);
    await expect(shell.reveal).toHaveText('Finish');
    await shell.reveal.click();
    await expect(shell.result).toHaveAttribute('data-outcome', 'solo');
    await expect(page.getByTestId('result-mine')).toHaveText(end(order));
    await expect(page.locator('.sf-chart')).toHaveCount(1);
    const text = (await shell.shareText.textContent())!;
    expect(text).toContain(`my answer: ${end(order)}`);
    expect(text).not.toContain('%');
  });
});
