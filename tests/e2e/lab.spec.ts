// The Lab on the built site, as its two visitors use it: somebody who presses Run and watches, and somebody who brings a
// program, a solution or an instance. Whatever the page shows is held against the Lab's own checker under Node.
//
// No published instance file is part of the repository, so what is dropped here was written for the test. Loading a
// real one from the mirror is only tested as far as the address it asks for and the way it fails.
import { readFileSync } from 'node:fs';
import type { Download, Page, Locator } from '@playwright/test';
import engine from '../../engine/engine.json' with { type: 'json' };
import { locales } from '../../src/i18n';
import {
  buildProblem,
  check,
  findInstance,
  formatSolution,
  instanceLinks,
  parseInstance,
  parseSolution,
  xtwRules,
} from '../../src/lab';
import { practiceFile, practiceInstance } from '../../src/lab/ui/practice';
import { words } from '../../src/lab/ui/words';
import { expect, test as base } from '../../src/lib/testing/e2e';

/** A run has a second; the rest is a busy machine. */
const SOON = { timeout: 30_000 };

/** The Lab asks no other site for anything unless a test says so: a test fails on every request that leaves the site. */
const test = base.extend<{ mirror: boolean; alone: void }>({
  mirror: [false, { option: true }],
  alone: [
    async ({ page, baseURL, mirror }, use) => {
      const strangers: string[] = [];
      page.on('request', (request) => {
        const { origin, protocol } = new URL(request.url());
        if (protocol.startsWith('http') && origin !== new URL(baseURL ?? '').origin) strangers.push(request.url());
      });
      await use();
      if (!mirror) expect(strangers).toEqual([]);
    },
    { auto: true },
  ],
});

async function openLab(page: Page, address = 'en/lab/'): Promise<void> {
  await page.goto(address);
  // The island has taken the place of what the page says while it loads.
  await expect(page.getByTestId('instance')).toBeVisible(SOON);
}

const status = (page: Page) => page.getByTestId('status');
const answers = (page: Page) => page.getByTestId('answer');
const tab = (page: Page, name: 'optimaru' | 'Your code' | 'A solution file') => page.getByRole('tab', { name });
/** The fields of a run are in two tabs; the open one counts. */
const panel = (page: Page) => page.getByRole('tabpanel');

async function forOneSecond(page: Page): Promise<void> {
  await panel(page).getByRole('button', { name: '1 s', exact: true }).click();
}

/** Drops files the way a browser hands them over. */
async function drop(page: Page, ...files: { name: string; text: string }[]): Promise<void> {
  const transfer = await page.evaluateHandle((given) => {
    const made = new DataTransfer();
    for (const { name, text } of given) made.items.add(new File([text], name));
    return made;
  }, files);
  await page.dispatchEvent('main', 'drop', { dataTransfer: transfer });
}

/** Replaces the program as a hand does it. fill() selects and types in one go, before the editor has seen the selection. */
async function write(code: Locator, program: string): Promise<void> {
  await code.press('ControlOrMeta+a');
  await expect.poll(() => code.evaluate(() => getSelection()?.isCollapsed)).toBe(false);
  await code.page().waitForTimeout(100);
  await code.page().keyboard.insertText(program);
  const letters = (text: string): string => text.replace(/\s+/g, '');
  await expect.poll(async () => letters(await code.innerText())).toBe(letters(program));
}

async function textOf(download: Download): Promise<string> {
  return readFileSync(await download.path(), 'utf8');
}

const practice = practiceInstance({ size: 100, seed: 1 });

/** Five doors and what they ask for, small enough to know the best plan by hand: 3 routes, 140. */
const street = `NAME : my-street
COMMENT : written for this test
TYPE : VRPTW
DIMENSION : 6
EDGE_WEIGHT_TYPE : EUC_2D
CAPACITY : 10
NODE_COORD_SECTION
1 0 0
2 10 0
3 20 0
4 30 0
5 40 0
6 0 10
DEMAND_SECTION
1 0
2 4
3 4
4 4
5 4
6 4
SERVICE_TIME_SECTION
1 0
2 5
3 5
4 5
5 5
6 5
TIME_WINDOW_SECTION
1 0 200
2 0 150
3 0 150
4 0 150
5 0 45
6 0 150
DEPOT_SECTION
1
-1
EOF
`;

for (const lang of locales) {
  test(`one press of Run, and the routes are there (${lang})`, async ({ page }) => {
    const t = words[lang];
    await openLab(page, `${lang}/lab/`);
    await expect(page.getByTestId('instance')).toHaveText('practice-100-1');
    await expect(status(page)).toHaveText(t.waiting('100'));
    // Nothing runs by itself: the board has the simple answer to beat.
    await expect(answers(page)).toHaveCount(1);

    const second = lang === 'en' ? '1 s' : '1초';
    await panel(page).getByRole('button', { name: second, exact: true }).click();
    await page.getByTestId('engine-run').click();
    await expect(page.getByTestId('numbers')).toBeVisible(SOON);
    await expect(page.getByTestId('engine-run')).toBeVisible(SOON);
    await expect(answers(page)).toHaveCount(2);
    await expect(answers(page).first()).toContainText('#1 optimaru');

    // The file it hands out keeps every rule and is worth what the page says.
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: t.saveLabel('#1 optimaru') }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('practice-100-1.sol');
    const { routes, cost } = parseSolution(await textOf(download));
    const report = check(practice, xtwRules, routes);
    expect(report.violations).toEqual([]);
    expect(cost).toBe(String(report.distance));
    const distance = report.distance.toLocaleString('en');
    const numbers = lang === 'en' ? `${report.routes} routes, ${distance}` : `경로 ${report.routes}개, ${distance}`;
    await expect(page.getByTestId('numbers')).toHaveText(numbers);
    // Better than the simple answer by the rules of the page: that one takes 16 routes.
    expect(report.routes).toBeLessThan(16);
    // A screen reader hears how it ended.
    await expect(page.getByTestId('announcer')).toContainText(numbers);
  });
}

test('a starter program runs, and its answer is checked like the engine’s', async ({ page }) => {
  await openLab(page);
  await tab(page, 'Your code').click();
  await forOneSecond(page);
  await page.getByTestId('code-run').click();
  await expect(page.getByTestId('code-run')).toBeVisible(SOON);
  await expect(page.getByTestId('code-error')).toHaveCount(0);
  const row = answers(page).filter({ hasText: '#1 Your code' });
  await expect(row).toContainText('Local search, 1 s');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    row.getByRole('button', { name: 'Download #1 Your code as a .sol file' }).click(),
  ]);
  expect(check(practice, xtwRules, parseSolution(await textOf(download)).routes).violations).toEqual([]);
});

test('a program that fails says where, and one that never ends is stopped', async ({ page }) => {
  await openLab(page);
  // A program can be dropped, and lands in the editor.
  const broken = 'function solve(problem, lab) {\n  const routes = [];\n  routes.push(nobody);\n  return routes;\n}\n';
  await drop(page, { name: 'mine.js', text: broken });
  await expect(tab(page, 'Your code')).toHaveAttribute('aria-selected', 'true');
  const editor = page.getByTestId('editor');
  const code = editor.locator('.cm-content');
  await expect(code).toContainText('routes.push(nobody)', SOON);
  await forOneSecond(page);
  await page.getByTestId('code-run').click();
  const error = page.getByTestId('code-error');
  // Every browser has its own words for it.
  await expect(error).toContainText(/nobody is not defined|Can't find variable: nobody/, SOON);
  // The line is a way back into the editor.
  await error.getByRole('button', { name: 'Go to line 3' }).click();
  await expect(code).toBeFocused();
  await expect(editor.locator('.cm-activeLine')).toHaveText('  routes.push(nobody);');

  await write(code, 'function solve() {\n  for (;;) {}\n}');
  await page.getByTestId('code-run').click();
  await expect(page.getByTestId('code-state')).toContainText('Stopped at the time limit', SOON);
  await expect(status(page)).toHaveText('The run ended without an answer.');
  // The text is there on the next visit.
  await page.reload();
  await expect(page.getByTestId('instance')).toBeVisible(SOON);
  await tab(page, 'Your code').click();
  await expect(code).toContainText('for (;;) {}', SOON);
});

test('an answer of a program that breaks a rule is taken apart, and does not count', async ({ page }) => {
  await openLab(page);
  await drop(page, { name: 'street.vrp', text: street });
  await expect(page.getByTestId('instance')).toHaveText('my-street');
  await tab(page, 'Your code').click();
  const code = page.getByTestId('editor').locator('.cm-content');
  await expect(code).toBeVisible(SOON);
  await write(code, 'function solve() {\n  return [[1, 2, 3], [5, 4]];\n}');
  await forOneSecond(page);
  await page.getByTestId('code-run').click();
  const flaws = page.getByTestId('flaws');
  await expect(flaws).toContainText('Route 1 carries 12, which is 2 more than a vehicle holds (10).', SOON);
  await expect(flaws).toContainText('Route 2 is 11 late at customer 4');
  await expect(page.getByTestId('code-state')).toContainText('1 broke a rule');
  await expect(answers(page).filter({ hasText: '#1 Your code' })).toContainText('not feasible');

  // One that keeps the rules, handed over before, is the answer of the run.
  await write(
    code,
    'function solve(problem, lab) {\n  lab.report([[1], [2], [3], [4], [5]]);\n  return [[1, 2, 3], [5, 4]];\n}'
  );
  await page.getByTestId('code-run').click();
  await expect(page.getByTestId('numbers')).toHaveText('5 routes, 220', SOON);
  await expect(flaws.getByText('The last answer that broke a rule')).toBeVisible();
});

test('the engine against a program: both run at once and end on the scoreboard', async ({ page }) => {
  await openLab(page);
  await forOneSecond(page);
  await page.getByTestId('race-yours').click();
  await expect(page.getByTestId('map')).toHaveCount(2);
  await expect(page.getByTestId('stop-all')).toHaveCount(0, SOON);
  await expect(page.getByTestId('engine-run')).toBeVisible(SOON);
  await expect(answers(page).filter({ hasText: 'optimaru' })).toHaveCount(1);
  await expect(answers(page).filter({ hasText: 'Your code' })).toHaveCount(1);
  await expect(status(page)).toHaveText(/leads by|Neck and neck/);
  // The race as numbers.
  await page.getByRole('button', { name: 'Show as a table' }).click();
  await expect(page.getByRole('columnheader', { name: 'Your code' })).toBeVisible();
});

test('a run goes on behind another tab, and ends with its instance', async ({ page }) => {
  await openLab(page);
  await panel(page).getByRole('button', { name: '60 s', exact: true }).click();
  await page.getByTestId('engine-run').click();
  await expect(page.getByTestId('numbers')).toBeVisible(SOON);
  await tab(page, 'A solution file').click();
  await tab(page, 'optimaru').click();
  await expect(page.getByTestId('engine-stop')).toBeVisible();

  // Another instance, and back: what was found is kept, and nothing runs any more.
  await page.getByRole('button', { name: '25', exact: true }).click();
  await expect(page.getByTestId('instance')).toHaveText('practice-25-1');
  await expect(page).toHaveURL(/\?instance=practice-25-1$/);
  await expect(page.getByTestId('engine-run')).toBeVisible();
  await expect(answers(page)).toHaveCount(1);
  await page.goBack();
  await expect(page.getByTestId('instance')).toHaveText('practice-100-1');
  await expect(answers(page).filter({ hasText: '#1 optimaru' })).toContainText('Stopped');
  await expect(page.getByTestId('engine-run')).toBeVisible();
});

test('an instance and a solution of the visitor’s own', async ({ page }) => {
  await openLab(page);
  await drop(page, { name: 'street.vrp', text: street });
  await expect(page.getByTestId('instance')).toHaveText('my-street');
  await expect(page).toHaveURL(/\?file=my-street$/);

  // Too much on board, and too late at the last door.
  await drop(page, { name: 'my-street.sol', text: 'Route #1: 1 2 3\nRoute #2: 5 4\nCost 100\n' });
  await expect(tab(page, 'A solution file')).toHaveAttribute('aria-selected', 'true');
  const verdict = page.getByTestId('verdict');
  await expect(verdict).toContainText('Not feasible');
  await expect(verdict.locator('[data-code="capacity-exceeded"]')).toContainText(
    'Route 1 carries 12, which is 2 more than a vehicle holds (10).'
  );
  await expect(verdict.locator('[data-code="late-start"]')).toContainText('Route 2 is 11 late at customer 4');
  await expect(panel(page)).toContainText('The Cost line says 100, but the routes add up to 151. The sum counts.');
  await expect(answers(page).filter({ hasText: 'my-street.sol' })).toContainText('not feasible');
  // A sentence leads to its route.
  await verdict.getByRole('button', { name: /Route 2 is 11 late/ }).click();
  await expect(page.getByRole('combobox', { name: 'Route' })).toHaveValue('1');

  // The engine finds the plan one can find by hand.
  await tab(page, 'optimaru').click();
  await forOneSecond(page);
  await page.getByTestId('engine-run').click();
  await expect(page.getByTestId('numbers')).toHaveText('3 routes, 140', SOON);
  await expect(page.getByTestId('engine-run')).toBeVisible(SOON);

  // The file is there on the next visit, with nothing dropped.
  await page.reload();
  await expect(page.getByTestId('instance')).toHaveText('my-street', SOON);
  await page.getByRole('button', { name: 'Your files' }).click();
  const remove = page.getByRole('button', { name: 'Remove my-street from this browser' });
  await remove.click();
  await expect(remove).toHaveCount(0);
});

test('a pasted solution can be improved', async ({ page }) => {
  await openLab(page);
  await tab(page, 'A solution file').click();
  // Everybody alone: it keeps every rule, and it is bad.
  const alone = Array.from({ length: practice.n }, (_, i) => [i + 1]);
  const { distance } = check(practice, xtwRules, alone);
  await page.getByTestId('paste').fill(formatSolution(alone, xtwRules, distance));
  await page.getByTestId('check').click();
  await expect(page.getByTestId('verdict')).toContainText('Feasible');
  await expect(page.getByTestId('checked-numbers')).toHaveText(`100 routes, ${distance.toLocaleString('en')}`);
  await page.getByRole('button', { name: 'Try to improve it' }).click();
  await expect(tab(page, 'optimaru')).toHaveAttribute('aria-selected', 'true');
  await expect(panel(page).getByLabel('Start from')).toHaveValue(/.+/);
  await forOneSecond(page);
  await page.getByTestId('engine-run').click();
  await expect(page.getByTestId('engine-run')).toBeVisible(SOON);
  await expect(answers(page).filter({ hasText: '#2 optimaru' })).toContainText('from #1');

  // What is no solution is refused with a reason.
  await tab(page, 'A solution file').click();
  await page.getByTestId('paste').fill('hello');
  await page.getByTestId('check').click();
  await expect(panel(page).getByRole('alert')).toBeVisible();
});

test('an address with a published instance offers it, and loads nothing', async ({ page }) => {
  await openLab(page, 'en/lab/?instance=XTW-n101');
  await expect(status(page)).toHaveText('XTW-n101 is not in this browser yet.');
  await expect(page.getByRole('link', { name: /Download XTW-n101 from CVRPLIB/ })).toHaveAttribute(
    'href',
    instanceLinks(findInstance('XTW-n101')!).download
  );
  await openLab(page, 'en/lab/?instance=R101');
  await expect(page.getByTestId('load')).toBeVisible();
  // The best known value is there before the file is.
  await expect(page.locator('.lab-open')).toContainText('1,637.7');
  await openLab(page, 'en/lab/?instance=R999');
  await expect(page.getByTestId('notice')).toContainText('R999');
  await expect(page.getByTestId('instance')).toHaveText('practice-100-1');
});

test.describe('without the mirror', () => {
  // The last one is Firefox's way of saying it.
  test.use({ mirror: true, expected: /Failed to load resource|^request: https:|Cross-Origin Request Blocked/ });
  test('it says so, and offers the way by hand', async ({ page, baseURL }) => {
    const asked: string[] = [];
    const site = new URL(baseURL ?? '').origin;
    await page.route(
      (url) => url.origin !== site,
      (route) => {
        asked.push(route.request().url());
        return asked.length > 1 ? route.abort('internetdisconnected') : route.fulfill({ status: 503, body: '' });
      }
    );
    await openLab(page);
    await page.getByRole('button', { name: 'Solomon' }).click();
    await page.getByRole('button', { name: /^R101/ }).click();
    const place = page.locator('.lab-place');
    await expect(place).toContainText('Or take the file from its publisher', SOON);
    await expect(place.getByRole('alert')).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => asked.length).toBeGreaterThan(1);
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible(SOON);
    // Only the mirror was asked, and only for this file.
    for (const url of asked) expect(url).toMatch(/^https:\/\/.+R101\.\w+$/);
  });
});

test.describe('without the engine', () => {
  test.use({ expected: /engine\/|Failed to load|ERR_FAILED|MIME/ });
  test('a run says what is wrong, and a program still runs', async ({ page }) => {
    await page.route('**/engine/routing*', (route) => route.abort());
    await openLab(page);
    await forOneSecond(page);
    await page.getByTestId('engine-run').click();
    await expect(panel(page).getByRole('alert')).toBeVisible(SOON);
    await expect(panel(page).getByRole('alert')).not.toContainText(/undefined|\[object/);
    await tab(page, 'Your code').click();
    await page.getByTestId('code-run').click();
    await expect(answers(page).filter({ hasText: 'Your code' })).toHaveCount(1, SOON);
  });
});

test('the board of a finished game opens as an instance', async ({ page }) => {
  await openLab(page, 'en/lab/?board=12:dispatch:2026-12-24');
  await expect(page.getByTestId('instance')).toHaveText('A board of Dispatch');
  await forOneSecond(page);
  await page.getByTestId('engine-run').click();
  await expect(page.getByTestId('numbers')).toHaveText(/^3 routes, \d{3}$/, SOON);
});

test('the keyboard reaches everything, and gets out of the editor', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has no Tab key');
  await openLab(page);
  await tab(page, 'optimaru').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab(page, 'Your code')).toBeFocused();
  await expect(tab(page, 'Your code')).toHaveAttribute('aria-selected', 'true');
  const code = page.getByTestId('editor').locator('.cm-content');
  await expect(code).toBeVisible(SOON);
  await code.focus();
  await page.keyboard.press('Tab');
  await expect(code).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  await expect(code).not.toBeFocused();
});

test('the text under the Lab is there without JavaScript', async ({ request }) => {
  for (const [address, last] of [
    ['en/lab/', 'Whose instances these are'],
    ['ko/lab/', '인스턴스는 누구의 것인가요'],
  ] as const) {
    const html = await (await request.get(address)).text();
    for (const text of ['function solve(problem, lab)', `uv run --with optimaru==${engine.optimaru.version} `, last])
      expect(html).toContain(text);
  }
});

test('the file of a practice instance is the instance', async ({ page }) => {
  await openLab(page);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download file' }).click(),
  ]);
  const text = await textOf(download);
  expect(text).toBe(practiceFile({ size: 100, seed: 1 }));
  expect(buildProblem(parseInstance(text), xtwRules).n).toBe(100);
});
