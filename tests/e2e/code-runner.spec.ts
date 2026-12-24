// The Lab's code runner in a real browser. /code-check/ runs its list of programs in the real sandbox (good ones, wrong
// ones, hostile ones) and says how each of them went. Whether anything leaves the sandbox is watched from here as
// well: that is more than a page can say about itself.
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import type { buildProblem, defaultRules, parseInstance } from '../../src/lab/index.ts';
import type { CodeLanguage, CodeOutcome, createCodeRunner } from '../../src/lab/run/index.ts';

// Dozens of programs one after another, and some of them have to run into their time limit.
test.describe.configure({ timeout: 240_000 });

/** What the page offers to scripts. */
interface LabWindow {
  lab: {
    buildProblem: typeof buildProblem;
    createCodeRunner: typeof createCodeRunner;
    defaultRules: typeof defaultRules;
    parseInstance: typeof parseInstance;
  };
}

const INSTANCE = `SMALL

VEHICLE
NUMBER CAPACITY
3 10

CUSTOMER
CUST NO. XCOORD. YCOORD. DEMAND READY TIME DUE DATE SERVICE TIME
0 0 0 0 0 1000 0
1 10 0 4 0 900 10
2 0 10 4 0 900 10
`;

interface Watch {
  /** The names of the attempts that reached the site: from the sandbox, and the same ones made outside it. */
  escaped: string[];
  outside: string[];
  complaints: string[];
}

/** Opens the page and waits until it is through. */
async function open(page: Page, query = ''): Promise<Watch> {
  const watch: Watch = { escaped: [], outside: [], complaints: [] };
  page.context().on('response', (response) => {
    const { searchParams } = new URL(response.url());
    if (searchParams.has('escape')) watch.escaped.push(searchParams.get('escape') ?? '');
    if (searchParams.has('control')) watch.outside.push(searchParams.get('control') ?? '');
  });
  page.on('console', (message) => {
    const text = message.text();
    // What a browser says about the attempts is the point of the exercise: that it stopped them, or, outside the
    // sandbox, that the site's answer is no event stream and no classic script (the last two are WebKit's words).
    const expected = /escape=|control=|sandboxed|EventSource's response|import\.meta is only valid inside modules/;
    if (message.type() === 'error' && !expected.test(text)) watch.complaints.push(text);
  });
  page.on('pageerror', (error) => watch.complaints.push(error.message));
  // Relative, so that this also works where the site lies under a path.
  await page.goto(`code-check/${query}`);
  await expect(page.locator('#verdict')).not.toHaveAttribute('data-state', 'running', { timeout: 200_000 });
  return watch;
}

/** Runs a program that answers with one route, on a new runner, and returns the outcome. */
function runSmall(page: Page, language: CodeLanguage): Promise<CodeOutcome> {
  return page.evaluate(
    async ([language, text]) => {
      const { buildProblem, createCodeRunner, defaultRules, parseInstance } = (window as unknown as LabWindow).lab;
      const instance = parseInstance(text);
      const problem = buildProblem(instance, defaultRules(instance));
      const source =
        language === 'python'
          ? 'def solve(problem, lab):\n    return [[1, 2]]\n'
          : 'function solve() {\n  return [[1, 2]];\n}\n';
      const runner = createCodeRunner();
      const outcome = await runner.run({ language, source, problem, timeLimitMs: 10_000 }).result;
      runner.dispose();
      return outcome;
    },
    [language, INSTANCE] as const
  );
}

test('programs are run, stopped or refused as they should be, and nothing leaves the sandbox', async ({
  page,
  isMobile,
}) => {
  // The phone has the same browser engine as the desktop: there the programs that a visitor starts from are enough.
  const { escaped, outside, complaints } = await open(page, isMobile ? '?only=programs' : '');
  // The lines first: a failed one says why.
  await expect(page.locator('.line[data-state="failed"]')).toHaveText([]);
  await expect(page.locator('#verdict')).toHaveAttribute('data-state', 'passed');
  await expect(page.locator('.line[data-state="ok"]')).not.toHaveCount(0);
  expect(escaped).toEqual([]);
  expect(complaints).toEqual([]);
  // The same attempts from outside the sandbox do arrive, or this test would watch the wrong door.
  if (!isMobile) expect(outside).toContain('fetch');
});

test('Python is downloaded when a program needs it, and once', async ({ page }) => {
  const fetched: string[] = [];
  page.on('request', (request) => {
    const [, name] = /\/pyodide\/[^/]+\/(.+)$/.exec(request.url()) ?? [];
    if (name) fetched.push(name);
  });
  await open(page, '?only=none');
  expect(await runSmall(page, 'javascript')).toMatchObject({ status: 'finished', routes: [[1, 2]] });
  expect(fetched).toEqual([]);
  for (let k = 0; k < 2; k++) {
    expect(await runSmall(page, 'python')).toMatchObject({ status: 'finished', routes: [[1, 2]] });
  }
  expect(fetched.sort()).toEqual(['pyodide.asm.mjs', 'pyodide.asm.wasm', 'pyodide.mjs', 'python_stdlib.zip']);
});

test('Python that cannot be fetched is an error that says so, and the next run fetches it again', async ({ page }) => {
  let asked = 0;
  await page.route('**/pyodide/*/python_stdlib.zip', (route) => (asked++ === 0 ? route.abort() : route.continue()));
  await open(page, '?only=none');
  const { status, routes, error } = await runSmall(page, 'python');
  expect([status, routes]).toEqual(['error', null]);
  expect(error?.message).toContain('Python could not be loaded');
  expect(error?.hint?.en).toContain('Check the connection');
  expect(await runSmall(page, 'python')).toMatchObject({ status: 'finished', routes: [[1, 2]] });
  expect(asked).toBe(2);
});
