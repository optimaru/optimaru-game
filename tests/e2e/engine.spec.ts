// The compiled engine in a real browser: /engine-check/ solves the sample of every module through getEngine(), as
// the games do. Its answers must be the ones the same modules give under Node, new best by new best: that is
// what makes a par the same for everyone.
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { checkModule } from '../../src/lib/engine/check.ts';
import { createNodeEngine } from '../../src/lib/engine/node.ts';
import type { EngineModuleId, EngineSample } from '../../src/lib/engine/types.ts';

const samples = new URL('../../src/lib/engine/samples/', import.meta.url);

/** Opens the page and waits until it is through. Returns what the page complained about on the way. */
async function open(page: Page): Promise<string[]> {
  const complaints: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') complaints.push(message.text());
  });
  page.on('pageerror', (error) => complaints.push(error.message));
  await page.goto('/engine-check/');
  await expect(page.locator('#verdict')).not.toHaveAttribute('data-state', 'running', { timeout: 45_000 });
  return complaints;
}

test('every engine module gives the answers in the browser that it gives under Node', async ({ page }) => {
  const complaints = await open(page);
  // The lines first: a failed one says why.
  await expect(page.locator('.line[data-state="failed"]')).toHaveText([]);
  await expect(page.locator('#verdict')).toHaveAttribute('data-state', 'passed');
  expect(complaints).toEqual([]);

  const modules = (await readdir(fileURLToPath(samples))).map((file) => file.replace(/\.ts$/, '') as EngineModuleId);
  await expect(page.locator('#modules .line')).toHaveCount(modules.length);
  const engine = createNodeEngine();
  for (const module of modules) {
    const { default: sample } = (await import(new URL(`${module}.ts`, samples).href)) as {
      default: EngineSample<typeof module>;
    };
    const { fingerprint, engineVersion } = await checkModule(engine, module, sample);
    const line = page.locator(`#modules .line[data-module="${module}"]`);
    await expect(line).toHaveAttribute('data-fingerprint', fingerprint);
    await expect(line).toHaveAttribute('data-engine', engineVersion);
  }
});

test('an old file out of a cache is replaced, and the visitor does not notice', async ({ page }) => {
  const again: string[] = [];
  await page.route('**/engine/routing.*', async (route) => {
    const url = route.request().url();
    if (url.includes('retry=')) again.push(new URL(url).pathname.replace(/^.*\./, ''));
    if (!url.includes('.mjs') || url.includes('retry=')) return route.continue();
    const response = await route.fetch();
    const text = (await response.text()).replace(/buildId = "[0-9a-f]+"/, 'buildId = "of another build"');
    return route.fulfill({ response, body: text });
  });
  expect(await open(page)).toEqual([]);
  await expect(page.locator('#verdict')).toHaveAttribute('data-state', 'passed');
  expect([...new Set(again)].sort()).toEqual(['mjs', 'wasm']);
});

test('a module that cannot be fetched is an error, and the next call fetches it again', async ({ page }) => {
  let refused = 0;
  await page.route('**/engine/routing.wasm*', (route) => (refused++ === 0 ? route.abort() : route.continue()));
  await open(page);
  // The page asks for the module once for its line, and again for the client's checks.
  const line = page.locator('#modules .line[data-module="routing"]');
  await expect(line).toHaveAttribute('data-state', 'failed');
  await expect(line).toContainText('The engine module "routing" could not be loaded');
  await expect(page.locator('#client .line[data-state="failed"]')).toHaveText([]);
  await expect(page.locator('#client .line[data-state="ok"]')).not.toHaveCount(0);
});
