#!/usr/bin/env node
// Prints the biggest model-vs-portrait colour mismatches of the face-capable humanoid monsters (skin, hair, cloth).
// Needs the dev server running (npx vite --port 5199) and Playwright:  node tools/assets/portrait-mismatch.mjs [url]
// Colours come from src/render/faceRig.ts (the model's own palette) and src/data/portraitColors.ts (build-portrait-colors.py).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const base = process.argv[2] ?? 'http://localhost:5199';
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage();
await p.goto(`${base}/dev/face-report.html`);
await p.waitForFunction(() => document.title === 'ready', null, { timeout: 120000 });
const rows = await p.evaluate(() => window.__rows);
await b.close();
const hex = (c) => (c < 0 ? '------' : c.toString(16).padStart(6, '0'));
const show = (key) => {
  console.log(`\nBiggest ${key} mismatches (model -> portrait, clash score):`);
  for (const r of [...rows].sort((a, c) => c.clash[key] - a.clash[key]).slice(0, 10)) console.log(`  ${r.id.padEnd(22)} ${r.model.padEnd(16)} ${hex(r[key][0])} -> ${hex(r[key][1])}  ${r.clash[key].toFixed(2)}`);
};
console.log(`${rows.length} face-capable monsters compared`);
for (const k of ['cloth', 'hair', 'skin']) show(k);
