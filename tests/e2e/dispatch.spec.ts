// Dispatch on the built site, played the way visitors play it: with a mouse on the desktop project, with a finger on
// the phone project. The boards and the numbers they must show come from the game's own model, and optimaru's answer from
// the engine under Node, which must be the one the page computes.
import { catalog } from '../../src/games/catalog';
import { fieldOf } from '../../src/games/dispatch/compare';
import { sensibleTry } from '../../src/games/dispatch/generate';
import { courierName, duration, model } from '../../src/games/dispatch/model';
import type { DispatchAnswer, DispatchInstance, Placement } from '../../src/games/dispatch/plan';
import {
  besidePlace,
  bestPlace,
  byTheClock,
  courierOf,
  driving,
  firstOf,
  nextPlace,
  placeAt,
  placeNear,
  roundOf,
  without,
} from '../../src/games/dispatch/plan';
import { clock } from '../../src/games/dispatch/view';
import { locales } from '../../src/i18n';
import type { BoardRef } from '../../src/lib/board';
import { dailyBoard, freeBoard, readBoard } from '../../src/lib/board';
import { addDays, featuredGame } from '../../src/lib/daily';
import { levelOf } from '../../src/lib/game';
import type { Point } from '../../src/lib/geometry';
import { distance2, distanceToSegment2 } from '../../src/lib/geometry';
import { createRng } from '../../src/lib/rng';
import { formatGap, gapTo } from '../../src/lib/scoring';
import type { ShellParts } from '../../src/lib/testing/e2e';
import { drag, expect, findMap, openGame, parUnderNode, press, restingBox, test } from '../../src/lib/testing/e2e';
import type { Page } from '@playwright/test';

const TODAY = '2026-12-26';
test.use({ today: TODAY });

/** A board, and a plan for it as a sensible person makes one: everybody is served in time, and it could be shorter. */
function boardOf(board: BoardRef) {
  const level = levelOf(model, board.level);
  const instance = model.generate(board.seed, level);
  const rng = createRng(`${board.seed}, by a person`);
  let made = sensibleTry(instance, rng);
  while (made.left.length > 0) made = sensibleTry(instance, rng);
  return {
    level,
    instance,
    plan: { routes: made.routes } as DispatchAnswer,
    time: (plan: DispatchAnswer, lang: 'en' | 'ko' = 'en') => duration(driving(instance, plan), lang),
  };
}

/** Taps doors one after the other, by where they are on the map. 0 is the depot. */
async function tap(page: Page, instance: DispatchInstance, ...doors: readonly number[]): Promise<void> {
  const at = await findMap(page, fieldOf(instance));
  for (const door of doors) await press(page, at(instance.points[door]!));
}

const rowOf = (page: Page, courier: number) => page.locator(`.dsp-day[data-courier="${courier}"]`);

async function middleOfRow(page: Page, courier: number): Promise<Point> {
  const { x, y, width, height } = await restingBox(page, rowOf(page, courier));
  return { x: x + width / 2, y: y + height / 2 };
}

async function tapRow(page: Page, courier: number): Promise<void> {
  await press(page, await middleOfRow(page, courier));
}

/** Makes a plan the way the board explains it: a courier's row, then their orders, then the next courier's row. */
async function deal(page: Page, instance: DispatchInstance, { routes }: DispatchAnswer, from = 0): Promise<void> {
  for (const [courier, route] of routes.entries()) {
    if (courier < from || route.length === 0) continue;
    if (courier > 0) await tapRow(page, courier);
    await tap(page, instance, ...route);
  }
}

interface Move {
  order: number;
  to: Placement;
  next: DispatchAnswer;
}

/** The move of a single order that leaves the least driving, among the places it is offered. */
function bestMove(
  instance: DispatchInstance,
  plan: DispatchAnswer,
  placesFor: (order: number) => (Placement | null)[]
): Move {
  let best: Move | null = null;
  for (let order = 1; order <= instance.orders; order++) {
    for (const to of placesFor(order)) {
      if (to === null || to.harm > 0) continue;
      const next = placeAt(plan, order, to.courier, to.place);
      if (best === null || driving(instance, next) < driving(instance, best.next)) best = { order, to, next };
    }
  }
  return best!;
}

/** The best move from one courier to another, as the couriers' rows do it. */
const bestHandover = (instance: DispatchInstance, plan: DispatchAnswer): Move =>
  bestMove(instance, plan, (order) =>
    plan.routes.map((_, courier) =>
      courier === courierOf(plan, order) ? null : bestPlace(instance, plan, order, courier)
    )
  );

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
    const { instance, level, plan } = daily;
    const par = await parUnderNode(model, instance, level);
    const polished = bestHandover(instance, plan);
    const gap = (one: DispatchAnswer) => gapTo(driving(instance, one), par.value, model.better);
    // A first plan, a better one, and optimaru's: three different numbers.
    expect(driving(instance, polished.next)).toBeLessThan(driving(instance, plan));
    expect(gap(polished.next).outcome).toBe('behind');

    const shell = await openGame(page, `${lang}/dispatch/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(lang === 'en' ? 'Dispatch' : '배차');
    await expect(shell.name).toHaveText(lang === 'en' ? '#3 \u00b7 Dec 26' : '#3 \u00b7 12월 26일');

    // The first tap: courier A drives there and back, and the board says when they are at the door.
    const [route] = plan.routes as [number[]];
    await tap(page, instance, route[0]!);
    const alone = placeAt(model.emptyAnswer(instance), route[0]!, 0, 0);
    await expect(shell.mine).toHaveText(daily.time(alone, lang));
    await expect(shell.hint).toContainText(clock(roundOf(instance, [route[0]!]).visits[0]!.arrive));
    await expect(shell.sealed).toBeVisible();

    // The rest of A's day, then the others'. optimaru's number stays sealed, whether it is done or not.
    await tap(page, instance, ...route.slice(1));
    await expect(shell.mine).toHaveText(daily.time({ routes: [route, [], []] }, lang));
    await expect(shell.par).toHaveCount(0);
    await expect(shell.gap).toHaveCount(0);
    await deal(page, instance, plan, 1);

    // Everybody is served in time: the first try is recorded and the gap appears.
    await expect(shell.mine).toHaveText(daily.time(plan, lang));
    await expect(shell.par).toHaveText(model.format(par.value, lang), { timeout: 30_000 });
    await expect(shell.gap).toContainText(formatGap(gap(plan).ratio, lang));

    // An order is picked up and given to another courier, who takes it where it costs the least.
    await tap(page, instance, polished.order);
    await expect(rowOf(page, polished.to.courier)).toContainText('\u2212');
    await tapRow(page, polished.to.courier);
    await expect(shell.mine).toHaveText(daily.time(polished.next, lang));
    await expect(shell.hint).toContainText(lang === 'en' ? 'less driving' : '줄어듦');

    // The reveal: optimaru's steps play on the map, then the card.
    await shell.reveal.click();
    await expect(shell.result).toBeVisible({ timeout: 30_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'behind');
    await expect(page.getByTestId('result-mine')).toHaveText(daily.time(polished.next, lang));
    await expect(page.getByTestId('result-par')).toHaveText(model.format(par.value, lang));
    await expect(page.getByTestId('result-gap')).toHaveText(formatGap(gap(polished.next).ratio, lang));
    await expect(shell.result).toContainText(lang === 'en' ? '1-day streak' : '1일 연속');

    // What is shared: the attempt in a few lines, ending with the link to this very board.
    const text = (await shell.shareText.textContent())!.split('\n');
    expect(text[0]).toBe(`optimaru play \u00b7 ${lang === 'en' ? 'Dispatch' : '배차'} #3`);
    expect(text[1]).toContain(formatGap(gap(plan).ratio, lang));
    expect(text[2]).toContain(formatGap(gap(polished.next).ratio, lang));
    expect(text.at(-1)).toBe(
      new URL(`${lang}/dispatch/?d=${TODAY}&vs=${driving(instance, polished.next)}`, baseURL).href
    );
    await shell.copy.click();
    await expect(shell.result).toContainText(lang === 'en' ? 'Copied.' : '복사했습니다.');
    if (browserName !== 'firefox') {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text.join('\n'));
    }

    // The home page remembers.
    await page.goto(`${lang}/`);
    const card = page.locator('#games .card').nth(catalog.findIndex(({ id }) => id === 'dispatch'));
    await expect(card.locator('.today-badge')).toContainText(formatGap(gap(polished.next).ratio, lang));
  });
}

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('an order that comes too late is shown with its minutes, and ends no try', async ({ page }) => {
    const { instance, plan } = daily;
    // An order that a courier with a finished day can only reach too late.
    let found: { order: number; courier: number; late: number } | null = null;
    for (let order = 1; order <= instance.orders; order++) {
      for (let courier = 0; courier < instance.couriers; courier++) {
        const { harm, round } = nextPlace(instance, without(plan, order), order, courier);
        const late = round.visits.at(-1)!.late;
        // Only this delivery is late, so that there is one thing to say.
        if (courier !== courierOf(plan, order) && harm === late && late > 0 && round.overtime === 0) {
          found ??= { order, courier, late };
        }
      }
    }
    const { order, courier, late } = found!;
    const others = without(plan, order);
    const stop = `${courierName(courier)}${others.routes[courier]!.length + 1}`;

    const shell = await openGame(page, 'en/dispatch/');
    await deal(page, instance, others);
    await expect(shell.status).toContainText('11 of 12');
    await tapRow(page, courier);
    await tap(page, instance, order);
    await expect(shell.status).toContainText(`${stop} is ${late} min late`);
    await expect(shell.hint).toContainText(`${late} min late`);
    await expect(page.locator('.dsp-label[data-late]')).toHaveText(`\u2715 +${late} min`);
    // Everything is on the plan, and it still counts for nothing.
    await expect(shell.mine).toHaveText('\u2013');
    await expect(shell.gap).toHaveCount(0);
    await expect(shell.sealed).toBeVisible();

    // Picked up and put where it belongs, it makes the first try.
    await tap(page, instance, order);
    await expect(shell.hint).toContainText('Picked up');
    const home = bestPlace(instance, others, order, courierOf(plan, order));
    await tapRow(page, home.courier);
    await expect(shell.mine).toHaveText(daily.time(placeAt(others, order, home.courier, home.place)));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
  });

  test('the plan is polished: beside another order, off the plan and on it again, undone and redone', async ({
    page,
  }) => {
    const { instance, plan } = daily;
    const shell = await openGame(page, 'en/dispatch/');
    await deal(page, instance, plan);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });

    // Beside another order, on the better side of it.
    const doors = Array.from({ length: instance.orders }, (_, i) => i + 1);
    const move = bestMove(instance, plan, (order) =>
      doors.map((other) => (other === order ? null : besidePlace(instance, plan, order, other)))
    );
    expect(driving(instance, move.next)).toBeLessThan(driving(instance, plan));
    const beside = doors.find((other) => {
      const place = other === move.order ? null : besidePlace(instance, plan, move.order, other);
      return place !== null && place.courier === move.to.courier && place.place === move.to.place;
    })!;
    await tap(page, instance, move.order, beside);
    await expect(shell.mine).toHaveText(daily.time(move.next));
    await expect(shell.hint).toContainText('less driving');

    // Undo and redo, by button and by key.
    await shell.undo.click();
    await expect(shell.mine).toHaveText(daily.time(plan));
    await shell.redo.click();
    await expect(shell.mine).toHaveText(daily.time(move.next));
    await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.mine).toHaveText(daily.time(plan));
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await expect(shell.mine).toHaveText(daily.time(move.next));

    // A second tap on a picked-up order lets go of it; a tap on the depot takes it off the plan.
    await tap(page, instance, move.order, move.order);
    await expect(shell.mine).toHaveText(daily.time(move.next));
    await tap(page, instance, move.order, 0);
    await expect(shell.mine).toHaveText(daily.time(without(move.next, move.order)));
    await expect(shell.hint).toContainText('needs a courier again');
    // The row makes its courier the next one to take an order, and the tap gives it to them.
    const back = nextPlace(instance, without(move.next, move.order), move.order, 0);
    await tapRow(page, 0);
    await tap(page, instance, move.order);
    const last = placeAt(move.next, move.order, 0, back.place);
    await expect(shell.mine).toHaveText(back.harm > 0 ? '\u2013' : daily.time(last));
  });

  test('orders are dragged: onto a line, onto a courier, and along a whole route', async ({ page }) => {
    const { instance, plan } = daily;
    const { points } = instance;
    const shell = await openGame(page, 'en/dispatch/');

    // One stroke from the depot over two doors gives both to courier A. Nothing else may lie on the way.
    const clear = (from: number, to: number): boolean =>
      points.every(
        (point, door) => door === from || door === to || distanceToSegment2(point, points[from]!, points[to]!) > 90 ** 2
      );
    const stroke = points.flatMap((_, a) =>
      points.flatMap((_, b) =>
        a > 0 && b > 0 && a !== b && clear(0, a) && clear(a, b) && clear(0, b)
          ? [[a, b]].filter((pair) => roundOf(instance, pair).visits.every((visit) => visit.late === 0))
          : []
      )
    )[0]!;
    let at = await findMap(page, fieldOf(instance));
    await drag(page, [at(points[0]!), ...stroke.map((door) => at(points[door]!))]);
    await expect(shell.status).toContainText('2 of 12');
    await expect(shell.mine).toHaveText(daily.time({ routes: [stroke, [], []] }));
    await shell.reset.click();
    await expect(shell.status).toContainText('0 of 12');

    await deal(page, instance, plan);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });

    // Onto the middle of a leg: the best such move there is.
    const middles = plan.routes.flatMap((route) => {
      const path = [0, ...route, 0].map((door) => points[door]!);
      return path.slice(1).map((to, i) => ({ x: (path[i]!.x + to.x) / 2, y: (path[i]!.y + to.y) / 2 }));
    });
    const free = middles.filter((middle) => distance2(middle, points[0]!) > 120 ** 2);
    const onLine = bestMove(instance, plan, (order) => free.map((middle) => placeNear(instance, plan, order, middle)));
    const spot = free.find((middle) => {
      const place = placeNear(instance, plan, onLine.order, middle);
      return place?.courier === onLine.to.courier && place.place === onLine.to.place;
    })!;
    at = await findMap(page, fieldOf(instance));
    await drag(page, [at(points[onLine.order]!), at(spot)]);
    await expect(shell.mine).toHaveText(daily.time(onLine.next));
    await expect(shell.hint).toContainText('Now ');

    // Onto a courier's row: the same as picking it up and tapping the row.
    const handover = bestHandover(instance, onLine.next);
    await drag(page, [at(points[handover.order]!), await middleOfRow(page, handover.to.courier)]);
    await expect(shell.mine).toHaveText(daily.time(handover.next));
  });

  test('a tie ends the board by itself, and the way on is the same board in the Lab', async ({ page }) => {
    const { instance, level } = daily;
    const par = await parUnderNode(model, instance, level);
    const shell = await openGame(page, 'en/dispatch/');
    await deal(page, instance, par.answer);
    await expect(shell.headline).toHaveText('You tied optimaru.', { timeout: 30_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'tie');
    await expect(shell.reveal).toHaveCount(0);
    expect(await line(shell, 'first try')).toMatch(/0\.0%\s+\u25a0{5}\s+tied optimaru$/);
    const link = shell.next.getByRole('link');
    await expect(link).toHaveAttribute('href', /\/en\/lab\/\?board=12%3Adispatch%3A2026-12-26$/);

    // Another go is practice, and says so where it is shared.
    await shell.again.click();
    await expect(shell.sealed).toBeVisible();
    await deal(page, instance, par.answer);
    await expect(shell.result).toContainText('not recorded');
    expect(await line(shell, 'optimaru play')).toBe('optimaru play \u00b7 Dispatch #3 \u00b7 practice');
  });

  test('optimaru plans the rest of the day around the deliveries given so far, and the plan comes back', async ({
    page,
  }) => {
    const { instance, level, plan } = daily;
    const [first, second] = plan.routes as [number[], number[]];
    const begun: DispatchAnswer = { routes: [first, second.slice(0, 1), []] };
    const count = first.length + 1;
    const rest = await parUnderNode(model, instance, level, undefined, begun);
    const filled = model.format(rest.value, 'en');

    const shell = await openGame(page, 'en/dispatch/');
    await deal(page, instance, begun);
    await shell.ask.click();
    await expect(shell.fill.value).toHaveText(filled, { timeout: 30_000 });
    await expect(shell.fill.said).toHaveText(
      `With your ${count} decisions kept, the best optimaru found is ${filled}.`
    );
    // The couriers' days are whole: what they had stays, and what is new in them is not the player's.
    await expect(page.locator('.dsp-stop:not([data-added])')).toHaveCount(count);
    await expect(page.locator('.dsp-stop[data-added]')).toHaveCount(instance.orders - count);
    await expect(rowOf(page, 1)).toHaveAccessibleName(
      new RegExp(`^Courier B: ${rest.answer.routes[1]!.length} stops?, `)
    );
    // Nothing on it can be tapped, and the player's own number is what it was.
    await tap(page, instance, second[1]!);
    await expect(shell.mine).toHaveText(daily.time(begun));
    await page.keyboard.press('Escape');
    await expect(shell.sealed).toBeVisible();
    await expect(shell.status).toContainText(`${count} of 12`);
    await expect(page.locator('.dsp-stop')).toHaveCount(count);

    // Taken over, the plan is a joint one, and one step back is the player's own again.
    await shell.ask.click();
    await shell.fill.take.click();
    await expect(shell.mine).toHaveText(filled);
    await expect(shell.gap).toContainText('Together');
    await shell.undo.click();
    await expect(shell.mine).toHaveText(daily.time(begun));
    // The board goes on where it was: it is still courier B's turn.
    await tap(page, instance, ...second.slice(1));
    await expect(shell.mine).toHaveText(daily.time({ routes: [first, second, []] }));
  });

  test('where nobody can deliver what is left, optimaru says so too', async ({ page }) => {
    const { instance } = daily;
    const rng = createRng(`${TODAY}, in a hurry`);
    let made = sensibleTry(instance, rng);
    while (made.left.length === 0) made = sensibleTry(instance, rng);
    const { routes, left } = made;

    const shell = await openGame(page, 'en/dispatch/');
    await deal(page, instance, { routes });
    await expect(shell.status).toContainText(`${instance.orders - left.length} of 12`);
    await expect(shell.hint).toContainText('nowhere in time');
    await shell.ask.click();
    await expect(shell.fill.said).toHaveText(
      'With these decisions kept, optimaru found no answer either that keeps every rule.',
      { timeout: 30_000 }
    );
    await expect(shell.fill.take).toBeDisabled();
    await expect(page.locator('.dsp-stop')).toHaveCount(instance.orders - left.length);
    await shell.fill.back.click();
    await expect(shell.ask).toBeVisible();
  });

  test('the slider goes through a finished plan by the clock', async ({ page }) => {
    const { instance, level, plan } = daily;
    const clockwise = byTheClock(instance, plan);
    const shell = await openGame(page, 'en/dispatch/');
    await deal(page, instance, plan);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.ask.click();
    await expect(shell.fill.line).toHaveText(/^The gap opened most at decision \d+: \+.+\.$/, { timeout: 60_000 });

    // With nothing kept it is optimaru's own plan, and then one delivery after the other comes in as the day goes on.
    await expect(shell.fill.range).toBeFocused();
    await page.keyboard.press('Home');
    await expect(shell.fill.value).toHaveText(model.format((await parUnderNode(model, instance, level)).value, 'en'));
    await expect(page.locator('.dsp-stop[data-mark]')).toHaveCount(0);
    for (const k of [1, 2, 3, 4, 5]) {
      await page.keyboard.press('ArrowRight');
      const order = clockwise[k - 1]!;
      const courier = courierOf(plan, order);
      await expect(page.locator('.dsp-stop[data-mark]')).toHaveCount(1);
      await expect(rowOf(page, courier).locator('.dsp-stop[data-mark]')).toHaveText(
        String(plan.routes[courier]!.indexOf(order) + 1)
      );
      await expect(page.locator('.dsp-stop:not([data-added])')).toHaveCount(k);
    }
    const five = await parUnderNode(model, instance, level, undefined, firstOf(instance, plan, 5));
    await expect(shell.fill.value).toHaveText(model.format(five.value, 'en'));
    await page.keyboard.press('End');
    await expect(shell.fill.value).toHaveText(daily.time(plan));
    await expect(page.locator('.dsp-stop[data-added]')).toHaveCount(0);

    // The plan that is polished afterwards is still the player's.
    await page.keyboard.press('Escape');
    await expect(shell.mine).toHaveText(daily.time(plan));
    await expect(shell.gap).not.toContainText('Together');
  });

  test('a refresh in the middle restores the plan and its undo steps', async ({ page }) => {
    const { instance, plan } = daily;
    const [first, second] = plan.routes as [number[], number[]];
    const begun: DispatchAnswer = { routes: [first, second.slice(0, 1), []] };
    const done = `${first.length + 1} of 12`;
    let shell = await openGame(page, 'en/dispatch/');
    await deal(page, instance, begun);
    await expect(shell.status).toContainText(done);
    await page.reload();
    shell = await openGame(page, 'en/dispatch/');
    await expect(shell.status).toContainText(done);
    await expect(shell.mine).toHaveText(daily.time(begun));
    await shell.undo.click();
    await expect(shell.mine).toHaveText(daily.time({ routes: [first, [], []] }));
    await shell.redo.click();

    // Courier B still has the turn.
    await expect(rowOf(page, 1)).toHaveAttribute('aria-pressed', 'true');
    await tap(page, instance, ...second.slice(1));
    await expect(shell.mine).toHaveText(daily.time({ routes: [first, second, []] }));

    // It goes on from there, and a finished board stays finished.
    await deal(page, instance, plan, 2);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    await page.reload();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(daily.time(plan));
  });

  test('free play: the address is the board', async ({ page }) => {
    const small = boardOf(freeBoard(model, '8', 'k3x9qf'));
    const shell = await openGame(page, 'en/dispatch/?seed=k3x9qf&level=8');
    await expect(shell.name).toHaveText('8 orders');
    await expect(page.locator('.dsp-day')).toHaveCount(2);
    await deal(page, small.instance, small.plan);
    await expect(shell.mine).toHaveText(small.time(small.plan));

    // Another size is another board with an address of its own, and Back is the board before, as it was left.
    await page.getByRole('button', { name: '18 orders' }).click();
    await expect(page).toHaveURL(/\?seed=[a-z0-9]{6}&level=18$/);
    await expect(shell.name).toHaveText('18 orders');
    const large = boardOf(readBoard(model, new URL(page.url()).search, TODAY).board);
    await expect(page.locator('.dsp-day')).toHaveCount(4);
    await deal(page, large.instance, large.plan);
    await expect(shell.mine).toHaveText(large.time(large.plan));
    await page.goBack();
    await expect(shell.name).toHaveText('8 orders');
    await expect(shell.mine).toHaveText(small.time(small.plan));
  });

  test('the keyboard alone plays a whole board', async ({ page, browserName }) => {
    const { instance, plan, time } = boardOf(freeBoard(model, '8', 'keys'));
    const shell = await openGame(page, 'en/dispatch/?seed=keys&level=8');
    const target = (door: number) => page.locator(`.rmap-target[data-node="${door}"]`);
    // One stop of the Tab key for the whole map, then one for every courier.
    await expect(page.locator('.rmap-target[tabindex="0"]')).toHaveCount(1);
    await page.locator('.rmap-target[tabindex="0"]').focus();
    // Safari's Tab key goes to text fields only, unless it is held together with Option.
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    await page.keyboard.press(tab);
    await expect(rowOf(page, 0)).toBeFocused();
    await page.keyboard.press(tab);
    await expect(rowOf(page, 1)).toBeFocused();

    for (const [courier, route] of plan.routes.entries()) {
      await rowOf(page, courier).focus();
      await page.keyboard.press('Enter');
      await expect(rowOf(page, courier)).toHaveAttribute('aria-pressed', 'true');
      for (const order of route) {
        await expect(target(order)).toHaveAccessibleName(new RegExp(`give it to courier ${courierName(courier)}$`));
        await target(order).focus();
        await page.keyboard.press('Enter');
      }
    }
    await expect(shell.mine).toHaveText(time(plan));
    // Pick an order up, hear what each courier could do with it, and let go of it again.
    const [order] = plan.routes[0] as [number];
    await target(order).focus();
    await page.keyboard.press('Enter');
    await expect(shell.hint).toContainText('Picked up');
    const { harm } = bestPlace(instance, plan, order, 1);
    await expect(rowOf(page, 1)).toHaveAccessibleName(
      harm > 0 ? /which does not fit in$/ : /Courier B: give them the picked-up order, .*min$/
    );
    await target(order).focus();
    await page.keyboard.press('Enter');
    await expect(shell.hint).not.toContainText('Picked up');
    await expect(shell.mine).toHaveText(time(plan));
    await shell.reveal.focus();
    await page.keyboard.press('Enter');
    // The button is gone: the focus goes on to the card.
    await expect(shell.headline).toBeFocused();
  });

  test('the board on the home page is the same board', async ({ page, context }) => {
    const live = catalog.filter((game) => game.status === 'live' && !game.download).map((game) => game.id);
    test.skip(!live.includes('dispatch'), 'The game is not live yet.');
    // The home page shows another game every weekday: a day of this one's.
    let day = TODAY;
    while (featuredGame(day, live) !== 'dispatch') day = addDays(day, 1);
    await context.clock.setSystemTime(new Date(`${day}T10:00:00`));
    const { instance, plan, time } = boardOf(dailyBoard(model, day));
    const [route] = plan.routes as [number[]];

    const home = await openGame(page, 'en/');
    await tap(page, instance, ...route);
    await expect(home.mine).toHaveText(time({ routes: [route, [], []] }));
    // What is begun here goes on there, and the other way round.
    await page.getByRole('link', { name: 'Open the game' }).click();
    const shell = await openGame(page, 'en/dispatch/');
    await expect(shell.mine).toHaveText(time({ routes: [route, [], []] }));
    await deal(page, instance, plan, 1);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await page.goto('en/');
    await expect(home.gap).toBeVisible();
    await home.reveal.click();
    await page.getByRole('link', { name: 'Full result' }).click();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(time(plan));
  });
});

test.describe('when the engine cannot start', () => {
  test.use({ expected: /engine\/routing|ERR_FAILED/, contextOptions: { reducedMotion: 'reduce' } });

  test('the board is played all the same, and nothing is compared', async ({ page }) => {
    await page.route('**/engine/routing.*', (route) => route.abort());
    const { instance, plan } = daily;
    const shell = await openGame(page, 'en/dispatch/');
    await deal(page, instance, plan);
    await expect(shell.mine).toHaveText(daily.time(plan));
    await expect(page.getByTestId('engine-off')).toContainText('optimaru could not start on this device', {
      timeout: 30_000,
    });
    await expect(shell.gap).toHaveCount(0);
    await expect(shell.reveal).toHaveText('Finish');
    await shell.reveal.click();
    await expect(shell.result).toHaveAttribute('data-outcome', 'solo');
    await expect(page.getByTestId('result-mine')).toHaveText(daily.time(plan));
    const text = (await shell.shareText.textContent())!;
    expect(text).toContain(`my answer: ${daily.time(plan)}`);
    expect(text).not.toContain('%');
  });
});
