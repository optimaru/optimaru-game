#!/usr/bin/env node
// Draws the pictures that stand for the site elsewhere:
//   public/og-<lang>.png          the link preview (og:image, twitter:image) of each language, 1200 by 630
//   public/apple-touch-icon.png   the icon of a phone's home screen, 180 by 180
//
//   node scripts/og-image.mjs
//
// The preview follows optimaru.com's (paper, a green band at the foot, the mark, the name, the line under it), with
// this site's tag after the name and, as on the home page, a route being drawn by hand. Nothing in it is typed twice:
// the colours are src/styles/tokens.css, the words src/components/site.ts, the mark public/favicon.svg, the fonts the
// ones the pages use. Run it again when one of them changes and commit the pictures. It draws with Playwright's
// Chromium: `npx playwright install chromium` once, if it is not there.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { SITE_NAME, tagline } from '../src/components/site.ts';
import { htmlLang, locales } from '../src/i18n.ts';

const file = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const read = (path) => readFileSync(file(path), 'utf8');
const font = (path) => `url(data:font/woff2;base64,${readFileSync(file(`node_modules/${path}`), 'base64')})`;

const [name, tag] = SITE_NAME.split(' ');
// A margin of 4 units around the mark, so the halo of its lamp is not cut off.
const mark = read('public/favicon.svg').replace('viewBox="0 0 64 64"', 'viewBox="-4 -4 72 72"');

const css = `
  ${read('src/styles/tokens.css')}
  @font-face {
    font-family: 'Wanted Sans Variable';
    font-weight: 400 1000;
    src: ${font('wanted-sans/fonts/webfonts/variable/complete/woff2/WantedSansVariable.woff2')} format('woff2');
  }
  @font-face {
    font-family: 'IBM Plex Mono';
    font-weight: 500;
    src: ${font('@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2')} format('woff2');
  }
  * { box-sizing: border-box; margin: 0; }
  body { font-family: var(--font-sans); -webkit-font-smoothing: antialiased; }
  svg { display: block; }
`;

// The route on the preview: the start, the stops already visited, in order, and the ones still to come.
const start = [118, 536];
const visited = [
  [238, 478],
  [372, 552],
  [508, 486],
  [652, 546],
];
const waiting = [
  [782, 474],
  [894, 556],
  [1004, 492],
  [1092, 548],
];

const route = `
  <svg class="route" viewBox="0 0 1200 630" width="1200" height="630" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <polyline points="${[start, ...visited].join(' ')}" stroke="var(--series-1)" stroke-width="6" />
    <path d="M${visited.at(-1)}L${waiting[0]}" stroke="var(--series-1)" stroke-width="5" stroke-dasharray="1 14" />
    ${waiting.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="13" fill="var(--idle)" />`).join('')}
    ${visited
      .map(
        ([x, y], i) => `
          <circle cx="${x}" cy="${y}" r="19" fill="var(--series-1)" stroke="var(--paper)" stroke-width="5" />
          <text x="${x}" y="${y}" fill="var(--surface)" font-size="20" font-weight="700" text-anchor="middle"
            dominant-baseline="central">${i + 1}</text>`
      )
      .join('')}
    <rect x="${start[0] - 18}" y="${start[1] - 18}" width="36" height="36" rx="6" fill="var(--ink)" />
  </svg>`;

const preview = (lang) => `
  <!doctype html>
  <html lang="${htmlLang[lang]}">
    <style>
      ${css}
      body { position: relative; width: 1200px; height: 630px; background: var(--paper); border-bottom: 16px solid var(--go); }
      body > * { position: absolute; }
      .mark { left: 96px; top: 96px; width: 150px; }
      .name { left: 280px; top: 96px; display: flex; align-items: center; height: 150px; color: var(--ink); }
      .word { font-size: 132px; font-weight: 700; letter-spacing: -0.03em; line-height: 1; }
      .tag {
        margin-left: 40px; padding-left: 40px; border-left: 3px solid var(--line-strong); color: var(--ink-2);
        font: 500 60px/1.5 var(--font-mono); letter-spacing: 0.06em; text-transform: uppercase;
      }
      .line { left: 100px; top: 306px; color: var(--ink-2); font-size: 44px; font-weight: 500; line-height: 1.3; white-space: nowrap; }
      .route { left: 0; top: 0; }
    </style>
    <body>
      <div class="mark">${mark}</div>
      <div class="name"><span class="word">${name}</span><span class="tag">${tag}</span></div>
      <div class="line">${tagline[lang][0].toUpperCase()}${tagline[lang].slice(1)}</div>
      ${route}
    </body>
  </html>`;

// Opaque and square: the phone rounds the corners itself.
const icon = `
  <!doctype html>
  <style>
    ${css}
    body { display: grid; place-items: center; width: 180px; height: 180px; background: var(--surface); }
    svg { width: 124px; }
  </style>
  ${mark}`;

const pictures = [
  ...locales.map((lang) => ({ path: `public/og-${lang}.png`, html: preview(lang), width: 1200, height: 630 })),
  { path: 'public/apple-touch-icon.png', html: icon, width: 180, height: 180 },
];

const browser = await chromium.launch();
try {
  for (const { path, html, width, height } of pictures) {
    const page = await browser.newPage({ viewport: { width, height }, colorScheme: 'light' });
    await page.setContent(html, { waitUntil: 'load' });
    // A picture in a fallback font, or with a line that runs out of it, is worse than none: stop instead.
    /* global document, innerWidth -- this function runs in the page */
    const problems = await page.evaluate(async () => {
      await document.fonts.ready;
      const found = [...document.fonts].filter((face) => face.status === 'error').map((face) => `font ${face.family}`);
      for (const element of document.querySelectorAll('.name, .line')) {
        if (element.getBoundingClientRect().right > innerWidth - 96) found.push(`"${element.textContent}" is too wide`);
      }
      return found;
    });
    if (problems.length > 0) throw new Error(`${path}: ${problems.join(', ')}`);
    await page.screenshot({ path: file(path) });
    await page.close();
    console.log(path);
  }
} finally {
  await browser.close();
}
