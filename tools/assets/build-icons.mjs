/**
 * The Twenty Floors emblem: a gilded doorway with a stair descending through it, on near-black.
 * Writes public/favicon.svg (flat, crisp at 16 px) and rasterises the app icons with Playwright (no sharp needed):
 *   public/icons/icon-192.png, icon-512.png   rounded tile, "any" purpose
 *   public/icons/icon-maskable-512.png        full bleed, art inside the 80 % safe circle
 *   public/apple-touch-icon.png               180 px, full bleed (iOS rounds it)
 * Run: node tools/assets/build-icons.mjs   (needs the `playwright` package and its preinstalled Chromium)
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pub = join(root, 'public');
const BG = '#0b0a10';

// The art lives in a 64 x 64 box: a door arch (outer, inner) and the stair in the opening, stepping down to the right.
const OUTER = 'M12 56V29a20 20 0 0 1 40 0v27z';
const INNER = 'M19 56V29.5a13 13 0 0 1 26 0V56z';
const STAIR = 'M21.5 32h7.5v8h8v8h6.5v6H21.5z';

/** `scale` shrinks the art about the box centre (the maskable safe zone). `rich` adds gradients (the big icons); the favicon is flat. */
function art({ rich, scale = 1 }) {
  const tx = 32 - 32 * scale;
  const ty = 32 - 33 * scale;
  const gold = rich ? 'url(#g)' : '#e0b85a';
  const stair = rich ? 'url(#s)' : '#f6dc9a';
  const dark = rich ? 'url(#d)' : BG;
  const defs = rich
    ? `<defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbe6b0"/><stop offset="0.55" stop-color="#d9b25a"/><stop offset="1" stop-color="#8d6d30"/></linearGradient>
    <linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff1c4"/><stop offset="1" stop-color="#e0b85a"/></linearGradient>
    <linearGradient id="d" x1="0" y1="0" x2="0" y2="1"><stop offset="0.3" stop-color="${BG}"/><stop offset="1" stop-color="#4f240c"/></linearGradient>
  </defs>`
    : '';
  return `${defs}<g transform="translate(${tx} ${ty}) scale(${scale})">
    <path d="${OUTER}" fill="${gold}"/>
    <path d="${INNER}" fill="${dark}"/>
    <path d="${STAIR}" fill="${stair}"/>
  </g>`;
}

function svg({ rich, rounded, scale = 1, size = 64 }) {
  const bg = rounded ? `<rect width="64" height="64" rx="13" fill="${BG}"/>` : `<rect width="64" height="64" fill="${BG}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}">${bg}${art({ rich, scale })}</svg>\n`;
}

writeFileSync(join(pub, 'favicon.svg'), svg({ rich: false, rounded: true }));
mkdirSync(join(pub, 'icons'), { recursive: true });

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const jobs = [
  ['icons/icon-192.png', 192, { rich: true, rounded: true }],
  ['icons/icon-512.png', 512, { rich: true, rounded: true }],
  ['icons/icon-maskable-512.png', 512, { rich: true, rounded: false, scale: 0.8 }],
  ['apple-touch-icon.png', 180, { rich: true, rounded: false, scale: 0.92 }],
];
const browser = await chromium.launch();
for (const [file, size, opts] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  const body = svg({ ...opts, size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${body}</body></html>`);
  await page.screenshot({ path: join(pub, file), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
  console.log('wrote', file);
}
await browser.close();
