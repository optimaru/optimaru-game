// Gangnam Run on the built site. The loop's moves are Round Trip's and are tested there; here it is what the roads
// bring: OSRM answers in the page what it answers under Node, a drive is not a straight line, the way back is another
// one, the map says whose it is, and without the roads there is no board.
import { city, openCity, FIELD } from '../../src/games/gangnam-run/city';
import { driveOf, model, nearestLeg } from '../../src/games/gangnam-run/model';
import type { GangnamRunInstance } from '../../src/games/gangnam-run/model';
import { locales } from '../../src/i18n';
import type { BoardRef } from '../../src/lib/board';
import { dailyBoard, freeBoard } from '../../src/lib/board';
import { levelOf } from '../../src/lib/game';
import { loopLength, moveIntoLeg, nearestFirst } from '../../src/lib/loop';
import { readRoads } from '../../src/lib/roads/node';
import { formatGap, gapTo } from '../../src/lib/scoring';
import { drag, expect, findMap, openGame, parUnderNode, press, test } from '../../src/lib/testing/e2e';
import type { Page } from '@playwright/test';

const TODAY = '2026-12-26';
test.use({ today: TODAY });
test.beforeAll(() => openCity(() => readRoads('gangnam')));

/** A board of the model, and what its loops measure. */
function boardOf(board: BoardRef) {
  const level = levelOf(model, board.level);
  const instance = model.generate(board.seed, level);
  return {
    level,
    instance,
    order: nearestFirst(instance),
    time: (order: readonly number[], lang: 'en' | 'ko' = 'en') => model.format(loopLength(instance, order), lang),
  };
}
const daily = () => boardOf(dailyBoard(model, TODAY));

const mapOf = (page: Page, instance: GangnamRunInstance) =>
  findMap(page, { width: FIELD, height: FIELD, nodes: instance.points, padding: 'none' });

async function visit(page: Page, instance: GangnamRunInstance, stops: readonly number[]): Promise<void> {
  const at = await mapOf(page, instance);
  for (const stop of stops) await press(page, at(instance.points[stop]!));
}

for (const lang of locales) {
  test(`the daily board, from the first tap to the shared text (${lang})`, async ({ page, baseURL }) => {
    const { instance, level, order, time } = daily();
    const par = await parUnderNode(model, instance, level);
    const gap = gapTo(loopLength(instance, order), par.value, model.better);
    expect(gap.outcome).toBe('behind');

    const shell = await openGame(page, `${lang}/gangnam-run/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(lang === 'en' ? 'Gangnam Run' : '강남 한 바퀴');
    const credit = shell.board.getByRole('link', { name: '© OpenStreetMap contributors' });
    await expect(credit).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');

    // The page's OSRM gives the times of the one under Node, and the hint names the two places.
    await visit(page, instance, order.slice(0, 1));
    await expect(shell.mine).toHaveText(time(order.slice(0, 1), lang));
    await expect(shell.hint).toContainText(city().places[instance.places[order[0]!]!]!.name[lang]);
    await visit(page, instance, order.slice(1));
    await expect(shell.mine).toHaveText(time(order, lang));
    await expect(shell.par).toHaveText(model.format(par.value, lang), { timeout: 30_000 });
    await expect(shell.gap).toContainText(formatGap(gap.ratio, lang));

    await shell.reveal.click();
    await expect(shell.result).toBeVisible({ timeout: 20_000 });
    await expect(shell.result).toHaveAttribute('data-outcome', 'behind');
    await expect(page.getByTestId('result-par')).toHaveText(model.format(par.value, lang));
    const text = (await shell.shareText.textContent())!.split('\n');
    expect(text[0]).toBe(`optimaru play \u00b7 ${lang === 'en' ? 'Gangnam Run' : '강남 한 바퀴'} #3`);
    expect(text.at(-1)).toBe(
      new URL(`${lang}/gangnam-run/?d=${TODAY}&vs=${loopLength(instance, order)}`, baseURL).href
    );
  });
}

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('a stop dragged onto a drive goes there', async ({ page }) => {
    const { instance, order, time } = daily();
    const shell = await openGame(page, 'en/gangnam-run/');
    await visit(page, instance, order);
    await expect(shell.mine).toHaveText(time(order));

    // The best move onto the middle of a drive: that is a point of a street, not of the line between two stops.
    let best = { stop: 0, leg: 0, change: Infinity, to: { x: 0, y: 0 } };
    for (let stop = 1; stop <= instance.stops; stop++) {
      const rest = [0, ...order.filter((other) => other !== stop), 0];
      for (let leg = 0; leg < rest.length - 1; leg++) {
        const line = driveOf(instance, rest[leg]!, rest[leg + 1]!);
        const to = line[Math.floor(line.length / 2)]!;
        if (to.x < 20 || to.x > FIELD - 20 || to.y < 20 || to.y > FIELD - 20) continue;
        if (nearestLeg(instance, rest.slice(1, -1), to) !== leg) continue;
        // Off by a pixel, the pointer must still mean the same leg.
        const near = [-3, 3].flatMap((dx) => [-3, 3].map((dy) => ({ x: to.x + dx, y: to.y + dy })));
        if (near.some((point) => nearestLeg(instance, rest.slice(1, -1), point) !== leg)) continue;
        const change = loopLength(instance, moveIntoLeg(order, stop, leg)) - loopLength(instance, order);
        if (change < best.change) best = { stop, leg, change, to };
      }
    }
    expect(best.change).toBeLessThan(0);
    const at = await mapOf(page, instance);
    await drag(page, [at(instance.points[best.stop]!), at(best.to)]);
    await expect(shell.mine).toHaveText(time(moveIntoLeg(order, best.stop, best.leg)));
    await expect(shell.hint).toContainText('faster');
    await shell.undo.click();
    await expect(shell.mine).toHaveText(time(order));
  });

  test('the same loop the other way round is another drive', async ({ page }) => {
    const { instance, order, time } = boardOf(freeBoard(model, '8', 'k3x9qf'));
    const back = [...order].reverse();
    expect(loopLength(instance, back)).not.toBe(loopLength(instance, order));
    const shell = await openGame(page, 'en/gangnam-run/?seed=k3x9qf&level=8');
    await expect(shell.name).toHaveText('8 stops');
    await visit(page, instance, back);
    await expect(shell.mine).toHaveText(time(back));
  });

  test('optimaru goes on from the stops taken so far', async ({ page }) => {
    const { instance, level, order } = daily();
    const begun = order.slice(0, 5);
    const rest = await parUnderNode(model, instance, level, undefined, { order: begun });
    expect(rest.answer.order.slice(0, 5)).toEqual(begun);
    const shell = await openGame(page, 'en/gangnam-run/');
    await visit(page, instance, begun);
    await shell.ask.click();
    await expect(shell.fill.value).toHaveText(model.format(rest.value, 'en'), { timeout: 30_000 });
    await shell.fill.take.click();
    await expect(shell.mine).toHaveText(model.format(rest.value, 'en'));
  });

  test('the keyboard alone plays a whole board', async ({ page }) => {
    const { order, time } = boardOf(freeBoard(model, '8', 'keys'));
    const shell = await openGame(page, 'en/gangnam-run/?seed=keys&level=8');
    for (const stop of order) {
      await page.locator(`.rmap-target[data-node="${stop}"]`).focus();
      await page.keyboard.press('Enter');
    }
    await expect(shell.mine).toHaveText(time(order));
  });
});

test('no other page downloads the roads', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    if (/\/osrm\//.test(request.url())) asked.push(request.url());
  });
  for (const address of ['en/', 'en/round-trip/']) {
    await openGame(page, address);
    await page.waitForLoadState('networkidle');
  }
  expect(asked).toEqual([]);
});

test.describe('when the roads do not arrive', () => {
  // Firefox prints the error the page logs as an object without its words.
  test.use({ expected: /osrm|JSHandle@object|ERR_FAILED|Failed to fetch|Load failed|NetworkError/ });

  test('the page says so', async ({ page }) => {
    await page.route('**/osrm/gangnam.roads*', (route) => route.abort());
    await page.goto('en/gangnam-run/');
    await expect(page.getByText('This board could not be loaded.')).toBeVisible();
  });
});
