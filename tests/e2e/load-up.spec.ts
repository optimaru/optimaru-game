// Load Up on the built site, played the way visitors play it: with a mouse on the desktop project, with a finger on the
// phone project. Every box goes to a place worked out beforehand, with taps where taps lead there and by a drag
// elsewhere. The numbers the page must show come from the game's own model, and optimaru's from the engine under Node.
import { catalog, catalogEntry } from '../../src/games/catalog';
import type { Box, Load, Place } from '../../src/games/load-up/floor';
import {
  cellsOf,
  emptyCells,
  has,
  isPacked,
  landingOn,
  leftOut,
  placeOf,
  placesFor,
  sizeOf,
  swapOn,
  takenBy,
} from '../../src/games/load-up/floor';
import type { Rect } from '../../src/games/load-up/layout';
import { FINGER_GAP, layoutPlay, quarter, rectOn } from '../../src/games/load-up/layout';
import type { LoadUpInstance } from '../../src/games/load-up/model';
import { model, putBox } from '../../src/games/load-up/model';
import { locales } from '../../src/i18n';
import type { BoardRef } from '../../src/lib/board';
import { dailyBoard, freeBoard } from '../../src/lib/board';
import { addDays, featuredGame } from '../../src/lib/daily';
import { levelOf } from '../../src/lib/game';
import { formatGap, gapTo } from '../../src/lib/scoring';
import type { PagePoint, ShellParts } from '../../src/lib/testing/e2e';
import { drag, expect, openGame, parUnderNode, press, restingBox, test } from '../../src/lib/testing/e2e';
import type { Page } from '@playwright/test';

const TODAY = '2026-12-26';
test.use({ today: TODAY });

const boxOf = (truck: LoadUpInstance, box: number): Box => truck.boxes[box] as Box;
const cellsIn = (truck: LoadUpInstance, loaded: readonly Load[]): number =>
  loaded.reduce((sum, [box]) => sum + cellsOf(boxOf(truck, box)), 0);
const loadAt = (box: number, { x, y, turned }: Place): Load => [box, x, y, turned];

/** The load filled up the obvious way: the biggest box first, each at the first place that takes it. */
function fillUp(truck: LoadUpInstance, loaded: readonly Load[] = []): Load[] {
  const full = [...loaded];
  const bySize = leftOut(truck, loaded).sort((a, b) => cellsOf(boxOf(truck, b)) - cellsOf(boxOf(truck, a)));
  for (const box of bySize) {
    const place = placesFor(truck, takenBy(truck, full), boxOf(truck, box))[0];
    if (place) full.push(loadAt(box, place));
  }
  return full;
}

/** A board of the model, with the obvious way to load it. */
function boardOf(board: BoardRef) {
  const level = levelOf(model, board.level);
  const truck = model.generate(board.seed, level);
  return {
    level,
    truck,
    obvious: fillUp(truck),
    cells: (loaded: readonly Load[], lang: 'en' | 'ko' = 'en') => model.format(cellsIn(truck, loaded), lang),
  };
}

/** A hand for the board on the page. Ask for it again after anything that may have scrolled the page. */
async function handOn(page: Page, truck: LoadUpInstance) {
  const board = await restingBox(page, page.locator('.lu'));
  const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  const { truck: at, tray } = layoutPlay(Math.round(board.width), Math.round(board.height), truck);
  const onPage = (x: number, y: number): PagePoint => ({ x: board.x + x, y: board.y + y });
  const middle = ({ x, y, width, height }: Rect): PagePoint => onPage(x + width / 2, y + height / 2);

  /** Where a box is now: on the floor or in its place beside the truck. */
  const where = (box: number, loaded: readonly Load[] = []): PagePoint => {
    const load = loaded.find(([other]) => other === box);
    return middle(load ? rectOn(at, boxOf(truck, box), placeOf(load)) : (tray.slots[box] as Rect));
  };
  /** Where the pointer lets go of a box it holds by the middle: a finger is below the box it drags. */
  const dropAt = (rect: Rect): PagePoint => {
    const { x, y } = middle(rect);
    return coarse ? { x, y: y + rect.height / 2 + FINGER_GAP } : { x, y };
  };
  const cell = (x: number, y: number): PagePoint =>
    onPage(at.floor.x + (x + 0.5) * at.cell, at.floor.y + (y + 0.5) * at.cell);
  /** Drags a box; the way round makes it long enough for the box to have risen above the finger. */
  const dragTo = async (from: PagePoint, to: PagePoint): Promise<void> =>
    drag(page, [from, { x: to.x + (to.x > board.x + board.width / 2 ? -100 : 100), y: to.y }, to]);

  /** Puts a box where it is wanted: by taps, or by a drag when that is asked for or no tap leads there. */
  const put = async (loaded: readonly Load[], next: Load, how: 'taps' | 'drag' = 'taps'): Promise<void> => {
    const [box, x, y, turned] = next;
    const sides = boxOf(truck, box);
    const { dx, dy } = sizeOf(sides, turned);
    const from = where(box, loaded);
    if (turned === 1) {
      // Picked up, and turned in the hand.
      await press(page, from);
      await press(page, from);
    }
    if (how === 'taps') {
      const taken = takenBy(truck, loaded, box);
      for (let k = 0; k < dx * dy; k++) {
        const [col, row] = [x + (k % dx), y + Math.floor(k / dx)];
        const land = landingOn(truck, taken, sides, turned, { x: col + 0.5, y: row + 0.5 });
        if (land && land.x === x && land.y === y && land.turned === turned) {
          if (turned === 0) await press(page, from);
          await press(page, cell(col, row));
          return;
        }
      }
    }
    await dragTo(from, dropAt(rectOn(at, sides, { x, y, turned })));
  };

  /** The point beside the truck that is farthest from every place of a waiting box: a tap near one takes the box. */
  const away = (x: number, y: number): number =>
    Math.min(
      ...tray.slots.map((slot) => {
        const { x: left, y: top, width, height } = slot as Rect;
        return Math.hypot(Math.max(left - x, 0, x - left - width), Math.max(top - y, 0, y - top - height));
      })
    );
  const free = Array.from({ length: 41 * 41 }, (_, i) => ({
    x: tray.area.x + 2 + ((tray.area.width - 4) * (i % 41)) / 40,
    y: tray.area.y + 2 + ((tray.area.height - 4) * Math.floor(i / 41)) / 40,
  })).reduce((best, point) => (away(point.x, point.y) > away(best.x, best.y) ? point : best));

  return {
    cell,
    where,
    put,
    dragTo,
    dropAt: (box: number, place: Place) => dropAt(rectOn(at, boxOf(truck, box), place)),
    /** Beside the truck, among the waiting boxes: where nothing is. */
    beside: onPage(free.x, free.y),
    /** Loads boxes one after the other onto what is loaded already. */
    load: async (loads: readonly Load[], loaded: readonly Load[] = []): Promise<void> => {
      const done = [...loaded];
      for (const next of loads) {
        await put(done, next);
        done.push(next);
      }
    },
    /** The middle of a waiting box as it lies when it is turned: the same point. */
    turned: (box: number): PagePoint => middle(quarter(tray.slots[box] as Rect)),
  };
}

/** The line of the share text that starts with some words. */
const line = async (shell: ShellParts, start: string): Promise<string | undefined> =>
  (await shell.shareText.textContent())?.split('\n').find((text) => text.startsWith(start));

const daily = boardOf(dailyBoard(model, TODAY));
const title = catalogEntry('load-up').title;

for (const lang of locales) {
  test(`the daily board, from the first box to the shared text (${lang})`, async ({
    page,
    context,
    baseURL,
    browserName,
  }) => {
    // Only Chromium asks before a page may write to the clipboard.
    const permissions = ['clipboard-read', ...(browserName === 'chromium' ? ['clipboard-write'] : [])];
    // Playwright cannot let a page of Firefox read the clipboard.
    if (browserName !== 'firefox') await context.grantPermissions(permissions);
    const { truck, level, obvious, cells } = daily;
    const par = await parUnderNode(model, truck, level);
    const gap = gapTo(cellsIn(truck, obvious), par.value, model.better);
    expect(gap.outcome).toBe('behind');

    const shell = await openGame(page, `${lang}/load-up/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title[lang]);
    await expect(shell.name).toHaveText(lang === 'en' ? '#3 \u00b7 Dec 26' : '#3 \u00b7 12월 26일');
    await expect(shell.mine).toHaveText(cells([], lang));

    // The first tap takes a box, the second one puts it down, and the number runs along.
    const hand = await handOn(page, truck);
    const first = page.locator(`.lu-box[data-box="${obvious[0]![0]}"]`);
    await press(page, hand.where(obvious[0]![0]));
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(shell.hint).toContainText(lang === 'en' ? 'Picked up' : '집었습니다');
    await press(page, hand.where(obvious[0]![0]));
    await press(page, hand.where(obvious[0]![0]));
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(first).toHaveAttribute('aria-pressed', 'false');
    await hand.put([], obvious[0]!);
    await expect(shell.mine).toHaveText(cells(obvious.slice(0, 1), lang));

    // The next one is dragged. The page stays where it is under the finger.
    const scrolled = await page.evaluate(() => scrollY);
    await hand.put(obvious.slice(0, 1), obvious[1]!, 'drag');
    await expect(shell.mine).toHaveText(cells(obvious.slice(0, 2), lang));
    expect(await page.evaluate(() => scrollY)).toBe(scrolled);
    await expect(shell.status).toContainText(lang === 'en' ? '' : '60');
    await expect(shell.sealed).toBeVisible();
    await expect(shell.par).toHaveCount(0);
    await expect(shell.gap).toHaveCount(0);

    // When nothing fits any more, the doors close: the first try is recorded and the gap appears.
    await expect(page.locator('.lu-doors[data-closed]')).toHaveCount(0);
    await hand.load(obvious.slice(2), obvious.slice(0, 2));
    await expect(page.locator('.lu-doors[data-closed]')).toHaveCount(1);
    await expect(shell.mine).toHaveText(cells(obvious, lang));
    await expect(shell.par).toHaveText(model.format(par.value, lang), { timeout: 30_000 });
    await expect(shell.gap).toContainText(formatGap(gap.ratio, lang));

    // The reveal: optimaru's truck is loaded under the player's, then the card.
    await shell.reveal.click();
    await expect(page.locator('.lu-truck')).toHaveCount(2);
    await expect(shell.result).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.lu-box[data-side="rival"]')).toHaveCount(par.answer.loaded.length);
    await expect(shell.result).toHaveAttribute('data-outcome', 'behind');
    await expect(page.getByTestId('result-mine')).toHaveText(cells(obvious, lang));
    await expect(page.getByTestId('result-par')).toHaveText(model.format(par.value, lang));
    await expect(page.getByTestId('result-gap')).toHaveText(formatGap(gap.ratio, lang));

    // What is shared: the attempt in a few lines, ending with the link to this very board.
    const text = (await shell.shareText.textContent())!.split('\n');
    expect(text[0]).toBe(`optimaru play \u00b7 ${title[lang]} #3`);
    expect(text[1]).toContain(formatGap(gap.ratio, lang));
    expect(text.at(-1)).toBe(new URL(`${lang}/load-up/?d=${TODAY}&vs=${cellsIn(truck, obvious)}`, baseURL).href);
    await shell.copy.click();
    await expect(shell.result).toContainText(lang === 'en' ? 'Copied.' : '복사했습니다.');
    if (browserName !== 'firefox') {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text.join('\n'));
    }

    // The home page remembers.
    await page.goto(`${lang}/`);
    const card = page.locator('#games .card').filter({ hasText: title[lang] });
    await expect(card.locator('.today-badge')).toContainText(formatGap(gap.ratio, lang));
  });
}

test.describe('with less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('a truck is reloaded: boxes off, others on, undone, and a full floor ties', async ({ page }) => {
    const { truck, level, cells } = daily;
    const par = await parUnderNode(model, truck, level);
    // A first try that is right but for its last few boxes.
    const full = par.answer.loaded;
    let right: readonly Load[] = full;
    let first: Load[] = [...full];
    for (let k = 1; cellsIn(truck, first) === par.value; k++) {
      right = full.slice(0, -k);
      first = fillUp(truck, right);
    }
    const wrong = first.slice(right.length);
    const missing = full.slice(right.length);

    const shell = await openGame(page, 'en/load-up/');
    let hand = await handOn(page, truck);
    await hand.load(first);
    await expect(shell.mine).toHaveText(cells(first));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.lu-hole')).toHaveCount(par.value - cellsIn(truck, first));

    // The first box comes off with a drag, and back with undo; then with taps.
    hand = await handOn(page, truck);
    await hand.dragTo(hand.where(wrong[0]![0], first), hand.beside);
    const without = first.filter(([box]) => box !== wrong[0]![0]);
    await expect(shell.mine).toHaveText(cells(without));
    await shell.undo.click();
    await expect(shell.mine).toHaveText(cells(first));
    await shell.redo.click();
    await expect(shell.mine).toHaveText(cells(without));
    await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.mine).toHaveText(cells(first));
    // On a small phone the buttons are below the fold: pressing them has scrolled the page.
    hand = await handOn(page, truck);
    let loaded: Load[] = first;
    for (const [box] of wrong) {
      await press(page, hand.where(box, loaded));
      await press(page, hand.beside);
      loaded = loaded.filter(([other]) => other !== box);
      await expect(shell.mine).toHaveText(cells(loaded));
      await expect(shell.hint).toContainText('taken off');
    }

    // The right boxes: the floor is full, which nobody can beat, and the board ends by itself.
    await hand.load(missing, loaded);
    await expect(shell.headline).toHaveText('You tied optimaru.');
    await expect(shell.result).toHaveAttribute('data-outcome', 'tie');
    const gap = gapTo(cellsIn(truck, first), par.value, 'higher');
    expect(await line(shell, 'first try')).toContain(formatGap(gap.ratio, 'en'));
    // Every change counts, the one that was undone too.
    expect(await line(shell, `${1 + wrong.length + missing.length} fixes`)).toContain('tied optimaru');

    // The way on is there as soon as the site has that page, and not before.
    const open = catalog.some((game) => game.id === 'carry-on' && game.status === 'live');
    await expect(shell.next).toHaveCount(open ? 1 : 0);
  });

  test('what a hand can do: turn, move, take off, and nothing where there is no room', async ({ page }) => {
    const { truck, cells } = boardOf(freeBoard(model, '10x6', 'hands'));
    const shell = await openGame(page, 'en/load-up/?seed=hands&level=10x6');
    let hand = await handOn(page, truck);
    const [big, small] = fillUp(truck).map(([box]) => box) as [number, number];
    const long = truck.boxes.findIndex(([a, b]) => a > b && a <= 5 && b >= 2);
    const button = (box: number) => page.locator(`.lu-box[data-box="${box}"]`);
    const stands = async (box: number): Promise<boolean> => {
      const { width, height } = await restingBox(page, button(box));
      return height > width;
    };

    // A tap on the empty floor says what to do first.
    await press(page, hand.cell(4, 2));
    await expect(shell.hint).toContainText('Take a box first');

    // Tapped twice, the box stands in the hand, and on the floor.
    await press(page, hand.where(long));
    expect(await stands(long)).toBe(false);
    await press(page, hand.turned(long));
    expect(await stands(long)).toBe(true);
    await press(page, hand.cell(0, 0));
    await expect(shell.mine).toHaveText(cells([[long, 0, 0, 1]]));
    await expect(button(long)).toHaveAttribute('aria-label', /loaded at column 1, row 1/);
    expect(await stands(long)).toBe(true);

    // On the floor it is turned where it is, and a tap on another cell moves it. It is one box all the time.
    const at = await restingBox(page, button(long));
    const inside = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
    await press(page, inside);
    await press(page, inside);
    expect(await stands(long)).toBe(false);
    await press(page, hand.cell(9, 5));
    await expect(button(long)).toHaveAttribute('aria-label', /loaded at column [5-9], row [45]:/);
    await expect(shell.mine).toHaveText(cells([[long, 0, 0, 0]]));
    await expect(button(long)).toHaveAttribute('aria-pressed', 'false');
    for (let k = 0; k < 3; k++) await shell.undo.click();
    await expect(shell.mine).toHaveText(cells([]));
    await expect(shell.undo).toBeDisabled();
    hand = await handOn(page, truck);

    // A box dragged onto the middle of another one goes back to where it came from.
    const corner: Load = [big, 0, 0, 0];
    await hand.put([], corner);
    await expect(shell.mine).toHaveText(cells([corner]));
    const [width, height] = boxOf(truck, big);
    const [dx, dy] = boxOf(truck, small);
    const middle: Place = { x: Math.max(0, (width - dx) / 2), y: Math.max(0, (height - dy) / 2), turned: 0 };
    const covered = placesFor(truck, takenBy(truck, [corner]), boxOf(truck, small)).every(
      ({ x, y }) => Math.abs(x - middle.x) > 1.2 || Math.abs(y - middle.y) > 1.2
    );
    if (covered) {
      await hand.dragTo(hand.where(small), hand.dropAt(small, middle));
      await expect(shell.hint).toContainText('does not fit');
      await expect(shell.mine).toHaveText(cells([corner]));
      await expect(button(small)).toHaveAttribute('data-state', 'waiting');
    }
  });

  test('once the doors have closed, a box takes the place of those it is put on', async ({ page }) => {
    const { truck, obvious, cells } = daily;
    const shell = await openGame(page, 'en/load-up/');
    let hand = await handOn(page, truck);
    await hand.load(obvious);
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await expect(shell.hint).toContainText('Hatched cells are still empty');
    const waiting = leftOut(truck, obvious)[0]!;
    const button = page.locator(`.lu-box[data-box="${waiting}"]`);
    /** The load with the waiting box somewhere, without the boxes that were there. */
    const after = (place: Place): readonly Load[] =>
      putBox(truck, { loaded: obvious, closed: true }, waiting, place).loaded;

    // Dragged into the corner beside the cab, on whatever is there. One undo brings all of it back.
    const corner: Place = { x: 0, y: 0, turned: 0 };
    expect(after(corner).length).toBeLessThanOrEqual(obvious.length);
    await hand.dragTo(hand.where(waiting), hand.dropAt(waiting, corner));
    await expect(button).toHaveAttribute('aria-label', /loaded at column 1, row 1/);
    await expect(shell.mine).toHaveText(cells(after(corner)));
    await expect(shell.hint).toContainText('taken off');
    await shell.undo.click();
    await expect(shell.mine).toHaveText(cells(obvious));
    await expect(button).toHaveAttribute('data-state', 'waiting');

    // Tapped into a hatched cell: there it costs as little as it can.
    hand = await handOn(page, truck);
    const empty = emptyCells(truck, obvious);
    const hole = Array.from({ length: truck.cols * truck.rows }, (_, k) => k).find((k) =>
      has(empty, k % truck.cols, Math.floor(k / truck.cols))
    )!;
    const [col, row] = [hole % truck.cols, Math.floor(hole / truck.cols)];
    const place = swapOn(truck, obvious, waiting, 0, { x: col + 0.5, y: row + 0.5 })!;
    await press(page, hand.where(waiting));
    await expect(shell.hint).toContainText('The boxes in its way come off');
    await press(page, hand.cell(col, row));
    await expect(button).toHaveAttribute('data-state', 'loaded');
    await expect(shell.mine).toHaveText(cells(after(place)));
    // The first try stays what it was, and optimaru's number is still there to compare with.
    await expect(shell.par).toBeVisible();
    await expect(shell.reveal).toBeEnabled();
  });

  test('optimize from here: the boxes on the truck stay, and optimaru loads the rest', async ({ page }) => {
    const { truck, level, obvious, cells } = daily;
    const kept = obvious.slice(0, 2);
    const par = await parUnderNode(model, truck, level, undefined, { loaded: kept, closed: false });
    const shell = await openGame(page, 'en/load-up/');
    await (await handOn(page, truck)).load(kept);
    await page.getByTestId('ask').click();
    await expect(page.getByTestId('fill-said')).toContainText(cells(par.answer.loaded), { timeout: 30_000 });
    const boxesOf = (side: string) =>
      page
        .locator(`.lu-box[data-side="${side}"][data-state="loaded"]`)
        .evaluateAll((all) => all.map((box) => Number((box as HTMLElement).dataset.box)).sort((a, b) => a - b));
    const ids = (loads: readonly Load[]): number[] => loads.map(([box]) => box).sort((a, b) => a - b);
    expect(await boxesOf('mine')).toEqual(ids(kept));
    expect(await boxesOf('rival')).toEqual(ids(par.answer.loaded).filter((box) => !ids(kept).includes(box)));
    await page.getByTestId('fill-back').click();
    await expect(shell.mine).toHaveText(cells(kept));
  });

  test('a refresh in the middle restores the truck and its undo steps', async ({ page }) => {
    const { truck, obvious, cells } = daily;
    let shell = await openGame(page, 'en/load-up/');
    let hand = await handOn(page, truck);
    await hand.load(obvious.slice(0, 3));
    await expect(shell.mine).toHaveText(cells(obvious.slice(0, 3)));
    await page.reload();
    shell = await openGame(page, 'en/load-up/');
    await expect(shell.mine).toHaveText(cells(obvious.slice(0, 3)));
    await shell.undo.click();
    await expect(shell.mine).toHaveText(cells(obvious.slice(0, 2)));

    // It goes on from there, and a finished board stays finished.
    hand = await handOn(page, truck);
    await hand.load(obvious.slice(2), obvious.slice(0, 2));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await shell.reveal.click();
    await expect(shell.result).toBeVisible();
    await page.reload();
    await expect(shell.result).toBeVisible();
    await expect(page.getByTestId('result-mine')).toHaveText(cells(obvious));
  });

  test('a finger whose end nobody tells of does not block the board', async ({ page }) => {
    const { truck, obvious, cells } = daily;
    const shell = await openGame(page, 'en/load-up/');
    const hand = await handOn(page, truck);
    // What a system gesture can leave behind: a pointer that went down, and neither came up nor was taken away.
    await page.evaluate(({ x, y }) => {
      const lost = { bubbles: true, isPrimary: true, pointerId: 77, pointerType: 'touch', clientX: x, clientY: y };
      document.elementFromPoint(x, y)?.dispatchEvent(new PointerEvent('pointerdown', lost));
    }, hand.where(obvious[2]![0]));
    await hand.load(obvious.slice(0, 2));
    await expect(shell.mine).toHaveText(cells(obvious.slice(0, 2)));
  });

  test('free play: the address is the board', async ({ page }) => {
    const small = boardOf(freeBoard(model, '8x5', 'k3x9qf'));
    const shell = await openGame(page, 'en/load-up/?seed=k3x9qf&level=8x5');
    await expect(shell.name).toHaveText('8 \u00d7 5 cells');
    await (await handOn(page, small.truck)).load(small.obvious.slice(0, 2));
    await expect(shell.mine).toHaveText(small.cells(small.obvious.slice(0, 2)));

    // Another size is another board with an address of its own, and Back is the board before, as it was left.
    await page.getByRole('button', { name: '12 \u00d7 8 cells' }).click();
    await expect(page).toHaveURL(/\?seed=[a-z0-9]{6}&level=12x8$/);
    await expect(shell.name).toHaveText('12 \u00d7 8 cells');
    const seed = new URL(page.url()).searchParams.get('seed')!;
    const large = boardOf(freeBoard(model, '12x8', seed));
    await (await handOn(page, large.truck)).load(large.obvious);
    await expect(shell.mine).toHaveText(large.cells(large.obvious));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await page.goBack();
    await expect(shell.name).toHaveText('8 \u00d7 5 cells');
    await expect(shell.mine).toHaveText(small.cells(small.obvious.slice(0, 2)));
  });

  test('the keyboard alone loads a whole truck', async ({ page }) => {
    const { truck, cells } = boardOf(freeBoard(model, '8x5', 'keys'));
    const shell = await openGame(page, 'en/load-up/?seed=keys&level=8x5');
    const target = (box: number) => page.locator(`.lu-box[data-box="${box}"]`);
    // One stop of the Tab key for all boxes; the arrows go from box to box.
    await expect(page.locator('.lu-box[tabindex="0"]')).toHaveCount(1);
    await page.locator('.lu-box[tabindex="0"]').focus();
    const seen = new Set<string | null>();
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      await page.keyboard.press(key);
      seen.add(await page.evaluate(() => document.activeElement?.getAttribute('data-box') ?? null));
    }
    expect(seen.has(null)).toBe(false);
    expect(seen.size).toBeGreaterThan(1);

    // A box is picked up, moved with the arrows, turned with R, and put down where it says that it fits.
    const box = truck.boxes.findIndex(([a, b]) => a > b && a <= 4);
    const [long, short] = boxOf(truck, box);
    await target(box).focus();
    await page.keyboard.press('Enter');
    await expect(shell.hint).toContainText('Arrows move it');
    await page.keyboard.press('r');
    await expect(shell.hint).toContainText('Turned. Column 1, row 1: it fits.');
    for (let k = 0; k < truck.cols; k++) await page.keyboard.press('ArrowRight');
    await expect(shell.hint).toContainText(`Column ${truck.cols - short + 1}, row 1: it fits.`);
    await page.keyboard.press('Escape');
    await expect(shell.mine).toHaveText('0 cells');
    await page.keyboard.press('Enter');
    await page.keyboard.press('r');
    for (let k = 0; k < truck.cols; k++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    const own: Load = [box, truck.cols - short, 0, 1];
    await expect(shell.mine).toHaveText(cells([own]));
    expect(long).toBeLessThanOrEqual(truck.rows);

    // Enter twice puts a box at the first place there is for it.
    const loaded = fillUp(truck, [own]);
    for (const [next] of loaded.slice(1)) {
      await target(next).focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
    }
    expect(isPacked(truck, loaded)).toBe(true);
    await expect(shell.mine).toHaveText(cells(loaded));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    // Delete takes a box off again, and Ctrl+Z brings it back.
    await target(box).focus();
    await page.keyboard.press('Delete');
    await expect(shell.mine).toHaveText(cells(loaded.slice(1)));
    await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.mine).toHaveText(cells(loaded));
    // A box that is left can be put on others now; before it is, the line says how many have to go.
    const last = leftOut(truck, loaded)[0]!;
    const on = putBox(truck, { loaded, closed: true }, last, { x: 1, y: 0, turned: 0 }).loaded;
    await target(last).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await expect(shell.hint).toContainText(/Column 2, row 1: \d box(es)? would come off\./);
    await page.keyboard.press('Enter');
    await expect(shell.mine).toHaveText(cells(on));
    await expect(shell.hint).toContainText('taken off');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(shell.mine).toHaveText(cells(loaded));
    await shell.reveal.focus();
    await page.keyboard.press('Enter');
    // The button is gone: the focus goes on to the card.
    await expect(shell.headline).toBeFocused();
  });

  test('the board on the home page is the same board', async ({ page, context }) => {
    // The home page shows another game every day: a day of Load Up's.
    const live = catalog.filter((game) => game.status === 'live' && !game.download).map((game) => game.id);
    let day = TODAY;
    while (featuredGame(day, live) !== 'load-up') day = addDays(day, 1);
    await context.clock.setSystemTime(new Date(`${day}T10:00:00`));
    const { truck, obvious, cells } = boardOf(dailyBoard(model, day));

    const home = await openGame(page, 'en/');
    await (await handOn(page, truck)).load(obvious.slice(0, 3));
    await expect(home.mine).toHaveText(cells(obvious.slice(0, 3)));
    // What is begun here goes on there.
    await page.getByRole('link', { name: 'Open the game' }).click();
    const shell = await openGame(page, 'en/load-up/');
    await expect(shell.mine).toHaveText(cells(obvious.slice(0, 3)));
    await (await handOn(page, truck)).load(obvious.slice(3), obvious.slice(0, 3));
    await expect(shell.gap).toBeVisible({ timeout: 30_000 });
    await expect(shell.mine).toHaveText(cells(obvious));
  });
});

test.describe('when the engine cannot start', () => {
  test.use({ expected: /engine\/loading|ERR_FAILED/, contextOptions: { reducedMotion: 'reduce' } });

  test('the truck is loaded all the same, and nothing is compared', async ({ page }) => {
    await page.route('**/engine/loading.*', (route) => route.abort());
    const { truck, obvious, cells } = daily;
    const shell = await openGame(page, 'en/load-up/');
    await (await handOn(page, truck)).load(obvious);
    await expect(shell.mine).toHaveText(cells(obvious));
    await expect(page.getByTestId('engine-off')).toContainText('optimaru could not start on this device', {
      timeout: 30_000,
    });
    await expect(shell.gap).toHaveCount(0);
    await shell.reveal.click();
    await expect(shell.result).toHaveAttribute('data-outcome', 'solo');
    await expect(page.getByTestId('result-mine')).toHaveText(cells(obvious));
    await expect(page.locator('.lu-truck')).toHaveCount(1);
    expect(await shell.shareText.textContent()).not.toContain('%');
  });
});
