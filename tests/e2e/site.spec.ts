// The site shell on the built site: the home page, how "/" finds a visitor's language, the bar, the language menu,
// the footer with the license texts, and what every page has to have. The pages come from the catalog (and the Lab's
// from its page file), so a game that opens is covered without a change here.
//
// Addresses are relative to the base URL, so the same tests run against a build under a sub-path.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';
import { LANG_STORAGE_KEY, LICENSE_FILES, SITE_NAME } from '../../src/components/site';
import { catalog, lab } from '../../src/games/catalog';
import { htmlLang, locales, type Lang } from '../../src/i18n';

const live = catalog.filter((game) => game.status === 'live');
// The rule of src/components/shell.ts, which only Astro can load: the Lab is open once its page exists.
const labIsOpen = ['lab.astro', 'lab/index.astro'].some((file) =>
  existsSync(new URL(`../../src/pages/[lang]/${file}`, import.meta.url))
);

/** Every page of a language, by its path below the language. */
const paths = ['', 'about', 'notices', ...live.map((game) => game.id), ...(labIsOpen ? ['lab'] : [])];
const at = (lang: Lang, path = '') => (path === '' ? `${lang}/` : `${lang}/${path}/`);
const other = (lang: Lang): Lang => (lang === 'en' ? 'ko' : 'en');

/** Every test fails on a console error, an uncaught error or a request that fails. */
const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(`console: ${message.text()} (${page.url()})`);
      });
      page.on('pageerror', (error) => problems.push(`uncaught: ${error.message} (${page.url()})`));
      page.on('requestfailed', (request) => {
        // A request that is cancelled because the visitor leaves the page did not fail (each browser's own words).
        const reason = request.failure()?.errorText ?? '';
        if (/ERR_ABORTED|BINDING_ABORTED|cancelled/i.test(reason)) return;
        problems.push(`request: ${request.url()} ${reason} (${page.url()})`);
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

/** The bar's links: on the bar, or in the folded menu of a narrow window, which this opens. */
async function openBar(page: Page) {
  // After a click the address changes before the new page is there, and isVisible() below does not wait.
  await page.waitForLoadState();
  const menu = page.locator('header [data-site-menu] > summary');
  if (await menu.isVisible()) await menu.click();
  return page.getByRole('banner');
}

/** Chooses a language as a visitor does: in the bar's language menu, or in the folded menu. */
async function chooseLanguage(page: Page, lang: Lang) {
  const bar = await openBar(page);
  const button = bar.locator('[data-language-menu] > summary');
  if (await button.isVisible()) await button.click();
  await bar.locator(`a[data-lang="${lang}"]:visible`).click();
}

const storedLanguage = (page: Page) => page.evaluate((key) => localStorage.getItem(key), LANG_STORAGE_KEY);

// ── the home page ────────────────────────────────────────────────────────────────────────────────────────────

for (const lang of locales) {
  test(`the home page in ${lang}`, async ({ page }) => {
    await page.goto(at(lang));
    await expect(page.locator('html')).toHaveAttribute('lang', htmlLang[lang]);
    const headline = page.getByRole('heading', { level: 1 });
    await expect(headline).toHaveText(lang === 'en' ? 'Can you beat the AI?' : 'AI를 이길 수 있을까요?');
    // The board is in the first screen, at the height the page keeps for it.
    const box = await page.locator('.board-box').boundingBox();
    expect(box!.y).toBeLessThan(page.viewportSize()!.height / 2);
    expect(box!.height).toBeGreaterThanOrEqual(420);

    // A card for every game, in the catalog's order, and the Lab's last.
    const cards = page.locator('#games .card');
    await expect(cards.getByRole('heading')).toHaveText([...catalog.map((game) => game.title[lang]), lab.title[lang]]);
    for (const [index, game] of [...catalog, { id: 'lab', status: labIsOpen ? 'live' : 'soon' }].entries()) {
      const card = cards.nth(index);
      if (game.status === 'live') {
        await expect(card).toHaveAttribute('href', new RegExp(`/${lang}/${game.id}/$`));
      } else {
        // Closed: no link, and it says so in words.
        expect(await card.evaluate((element) => element.tagName)).toBe('DIV');
        await expect(card.locator('a')).toHaveCount(0);
        await expect(card.locator('.tag')).toBeVisible();
      }
    }
  });
}

test('an open card leads to its game', async ({ page }) => {
  test.skip(live.length === 0, 'no game is open yet');
  await page.goto(at('en'));
  await page.locator('#games').getByRole('link', { name: live[0].title.en, exact: true }).click();
  await expect(page).toHaveURL(at('en', live[0].id));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(live[0].title.en);
});

// ── "/" ──────────────────────────────────────────────────────────────────────────────────────────────────────

for (const [locale, lang] of [
  ['ko-KR', 'ko'],
  ['en-GB', 'en'],
  // A language the site does not have gets the English pages.
  ['fr-FR', 'en'],
] as const) {
  test.describe(`a browser in ${locale}`, () => {
    test.use({ locale });

    test(`"/" leads to the ${lang} home page`, async ({ page }) => {
      await page.goto(at('en', 'notices'));
      await page.goto('./');
      await expect(page).toHaveURL(at(lang));
      // It replaces itself: Back goes to where the visitor came from, not to "/" and forward again.
      await page.goBack();
      await expect(page).toHaveURL(at('en', 'notices'));
    });
  });
}

test.describe('a browser in Korean', () => {
  test.use({ locale: 'ko-KR' });

  test('"/" prefers the language chosen in the menu', async ({ page }) => {
    await page.goto(at('ko'));
    expect(await storedLanguage(page)).toBeNull();
    await chooseLanguage(page, 'en');
    await expect(page).toHaveURL(at('en'));
    expect(await storedLanguage(page)).toBe('en');
    // A shared address keeps its query and its fragment on the way.
    await page.goto('./?from=link#games');
    await expect(page).toHaveURL(`${at('en')}?from=link#games`);
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('"/" is two links, and the pages stay usable', async ({ page }) => {
    for (const lang of locales) {
      await page.goto('./');
      await page.locator(`a[lang="${htmlLang[lang]}"]`).click();
      await expect(page).toHaveURL(at(lang));
      const bar = await openBar(page);
      await bar.locator('a[href$="/about/"]:visible').click();
      await expect(page).toHaveURL(at(lang, 'about'));
      await chooseLanguage(page, other(lang));
      await expect(page).toHaveURL(at(other(lang), 'about'));
    }
  });
});

// ── the bar and the language menu ────────────────────────────────────────────────────────────────────────────

for (const lang of locales) {
  test(`the bar leads to the site's places in ${lang}`, async ({ page }) => {
    await page.goto(at(lang, 'notices'));
    let bar = await openBar(page);
    await bar.locator('a[href$="#games"]:visible').click();
    await expect(page).toHaveURL(`${at(lang)}#games`);
    await expect(page.locator('#games')).toBeInViewport();

    const places = ['about', ...(labIsOpen ? ['lab'] : [])];
    for (const path of places) {
      bar = await openBar(page);
      await bar.locator(`a[href$="/${lang}/${path}/"]:visible`).click();
      await expect(page).toHaveURL(at(lang, path));
      // The bar marks where the visitor is, and nothing else.
      bar = await openBar(page);
      const current = bar.locator('nav a[aria-current]:visible');
      await expect(current).toHaveCount(1);
      await expect(current).toHaveAttribute('href', new RegExp(`/${lang}/${path}/$`));
      await page.keyboard.press('Escape');
    }

    // The logo leads home.
    await page.getByRole('banner').locator('a').first().click();
    await expect(page).toHaveURL(at(lang));
  });
}

test('the language menu keeps the page, its query and its fragment', async ({ page }) => {
  await page.goto(`${at('en', 'about')}?puzzle=12#about-stored`);
  await chooseLanguage(page, 'ko');
  await expect(page).toHaveURL(`${at('ko', 'about')}?puzzle=12#about-stored`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
  expect(await storedLanguage(page)).toBe('ko');
  await chooseLanguage(page, 'en');
  await expect(page).toHaveURL(`${at('en', 'about')}?puzzle=12#about-stored`);
  expect(await storedLanguage(page)).toBe('en');
});

test('the language menu in the footer keeps its list until the click has landed', async ({ page }) => {
  await page.goto(at('en', 'about'));
  const menu = page.getByRole('contentinfo').locator('[data-language-menu]');
  await menu.locator('> summary').click();
  // Safari does not focus a link that is pressed: between the press and the click, nothing has the focus.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await expect(menu).toHaveAttribute('open');
  await menu.locator('a[data-lang="ko"]').click();
  await expect(page).toHaveURL(at('ko', 'about'));
});

test('the menus answer to the keyboard', async ({ page, isMobile }) => {
  await page.goto(at('en', 'about'));
  // The first Tab on a page reaches the way past the bar.
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await expect(page.locator('.skip-link')).toBeInViewport();

  const menu = page.locator(isMobile ? 'header [data-site-menu]' : 'header [data-language-menu]');
  await menu.locator('> summary').focus();
  await page.keyboard.press('Enter');
  await expect(menu).toHaveAttribute('open');
  await page.keyboard.press('Escape');
  await expect(menu).not.toHaveAttribute('open');
  await expect(menu.locator('> summary')).toBeFocused();
});

// ── every page ───────────────────────────────────────────────────────────────────────────────────────────────

for (const lang of locales) {
  for (const path of paths) {
    test(`the page ${at(lang, path)}`, async ({ page, request }) => {
      const response = await page.goto(at(lang, path));
      expect(response!.status()).toBe(200);
      const here = new URL(page.url()).pathname;

      // The head: language, title, description, addresses in both languages, a picture for link previews.
      await expect(page.locator('html')).toHaveAttribute('lang', htmlLang[lang]);
      await expect(page).toHaveTitle(new RegExp(SITE_NAME));
      const meta = (name: string) => page.locator(`head meta[name="${name}"], head meta[property="${name}"]`);
      expect((await meta('description').getAttribute('content'))!.length).toBeGreaterThan(10);
      const pathOf = async (selector: string) => new URL((await page.locator(selector).getAttribute('href'))!).pathname;
      expect(await pathOf('link[rel="canonical"]')).toBe(here);
      for (const to of locales) {
        expect(await pathOf(`link[hreflang="${htmlLang[to]}"][rel="alternate"]`)).toBe(
          here.replace(`/${lang}/`, `/${to}/`)
        );
      }
      await expect(page.locator('link[hreflang="x-default"]')).toHaveCount(1);
      await expect(meta('robots'), 'every page may be indexed').toHaveCount(0);
      const picture = await request.get(new URL((await meta('og:image').getAttribute('content'))!).pathname);
      expect(picture.status()).toBe(200);
      expect(picture.headers()['content-type']).toBe('image/png');

      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

      // Nothing sticks out on a phone, down to the narrowest.
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow, `sideways scrolling at ${width}px`).toBe(0);
      }

      // The notices are one click away, in the footer, and from there each license text.
      await page.getByRole('contentinfo').locator(`a[href$="/${lang}/notices/"]:not([data-lang])`).click();
      await expect(page).toHaveURL(at(lang, 'notices'));
      for (const file of LICENSE_FILES) {
        await expect(page.locator(`main .files a[href$="/licenses/${file}.txt"]`)).toBeVisible();
      }
    });
  }
}

test('the license texts are served as text', async ({ request }) => {
  const start: Record<(typeof LICENSE_FILES)[number], RegExp> = {
    LICENSE: /^\s*Apache License\s+Version 2\.0, January 2004/,
    NOTICE: /^optimaru play\nCopyright \d{4} The optimaru Authors/,
    'THIRD-PARTY-LICENSES': /Wanted Sans[\s\S]+SIL OPEN FONT LICENSE[\s\S]+React[\s\S]+MIT License/,
  };
  for (const file of LICENSE_FILES) {
    const response = await request.get(`licenses/${file}.txt`);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toMatch(/^text\/plain/);
    expect(await response.text()).toMatch(start[file]);
  }
});

test('THIRD-PARTY-LICENSES covers what the site ships', async ({ request }) => {
  const text = await (await request.get('licenses/THIRD-PARTY-LICENSES.txt')).text();
  const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

  // The runtime libraries inside the engine's modules: every entry of engine/licenses/, whole.
  const entries = readdirSync(new URL('../../engine/licenses/', import.meta.url)).filter((name) => /\.txt$/.test(name));
  expect(entries.length).toBeGreaterThan(0);
  expect(entries.filter((file) => !text.includes(source(`engine/licenses/${file}`).trim()))).toEqual([]);

  // The npm packages, by name: the dependencies in package.json and what these bring along. What Astro and Pyodide
  // bring along runs in Node (apart from Astro's own packages), and the sitemap is written by the build.
  const { dependencies } = JSON.parse(source('package.json'));
  const { packages } = JSON.parse(source('package-lock.json'));
  const shipped = new Set(Object.keys(dependencies).filter((name) => name !== '@astrojs/sitemap'));
  for (const name of shipped) {
    if (/^(@?astro|pyodide)/.test(name)) continue;
    for (const needed of Object.keys(packages[`node_modules/${name}`].dependencies ?? {})) shipped.add(needed);
  }
  const isNamed = (name: string) => new RegExp(`(^|[\\s(])${name}(?=[\\s,)])`, 'm').test(text);
  expect([...shipped].filter((name) => !isNamed(name))).toEqual([]);
});

test('no link of the site is dead', async ({ page, request }) => {
  const seen = new Set<string>();
  for (const lang of locales) {
    for (const path of paths) {
      await page.goto(at(lang, path));
      const links = await page.locator('a[href]').evaluateAll((elements) =>
        elements.map((element) => {
          const link = element as HTMLAnchorElement;
          return { href: link.href, sameSite: link.origin === location.origin, target: link.target, rel: link.rel };
        })
      );
      for (const link of links) {
        // A link to another site opens in a new tab and gives that tab no handle on this one.
        if (link.sameSite) seen.add(link.href);
        else expect(link, `on ${at(lang, path)}`).toMatchObject({ target: '_blank', rel: 'noopener' });
      }
    }
  }
  for (const href of seen) {
    const url = new URL(href);
    const response = await request.get(url.pathname);
    expect(response.status(), href).toBe(200);
    // A link to a part of a page: the part is there.
    if (url.hash) expect(await response.text(), href).toContain(`id="${decodeURIComponent(url.hash.slice(1))}"`);
  }
});

test('the sitemap lists every page, and only pages that are open', async ({ request, baseURL }) => {
  const index = await (await request.get('sitemap-index.xml')).text();
  const addresses = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => new URL(match[1]));
  const files = await Promise.all(addresses(index).map(async (url) => (await request.get(url.pathname)).text()));
  const listed = files.flatMap(addresses).map((url) => url.pathname);
  const expected = locales.flatMap((lang) => paths.map((path) => new URL(at(lang, path), baseURL).pathname));
  expect(listed.sort()).toEqual(expected.sort());
});

// ── an address that does not exist ───────────────────────────────────────────────────────────────────────────

// Its own test function: the browser reports the 404 of the page itself as a console error.
base('an unknown address says so in both languages and leads back', async ({ page }) => {
  for (const lang of locales) {
    const response = await page.goto(`${at(lang)}no-such-page/`);
    expect(response!.status()).toBe(404);
    const section = page.locator(`main section[lang="${htmlLang[lang]}"]`);
    await expect(section.getByRole('heading')).toBeVisible();
    await section.getByRole('link').click();
    await expect(page).toHaveURL(at(lang));
  }
});

// ── fingers ──────────────────────────────────────────────────────────────────────────────────────────────────

test('every link and button of the shell is at least 44px on a touch screen', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a mouse gets the compact sizes');
  for (const path of ['', 'about', 'notices']) {
    await page.goto(at('ko', path));
    await page.locator('details').evaluateAll((menus) => menus.forEach((menu) => menu.setAttribute('open', '')));
    const small = await page.locator('a:visible, button:visible, summary:visible').evaluateAll((elements) =>
      elements
        .filter((element) => !element.closest('astro-island, .skip-link'))
        .map((element) => ({ text: element.textContent!.trim(), box: element.getBoundingClientRect() }))
        .filter(({ box }) => box.width < 44 || box.height < 44)
        .map(({ text, box }) => `${text}: ${box.width} by ${box.height}`)
    );
    expect(small, at('ko', path)).toEqual([]);
  }
});
