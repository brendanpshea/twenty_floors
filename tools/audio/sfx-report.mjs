// Offline SFX quality report: renders every recipe through the real graph (OfflineAudioContext in Chromium) and prints
// peak / rms / clipping / DC / attack / tail / spectral stats plus the loudness spread. Dev server required.
// usage: node tools/audio/sfx-report.mjs [port] > report.txt
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const port = process.argv[2] || '5192';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(`http://localhost:${port}/dev/audio-preview.html`);
const rows = await page.evaluate(async () => {
  const { RECIPES } = await import('/src/audio/recipes.ts');
  const { CAL } = await import('/src/audio/calibration.ts');
  const { scheduleSfx } = await import('/src/audio/engine.ts');
  const { buildGraph, createNoiseBuffer } = await import('/src/audio/synth.ts');
  const { SFX_IDS } = await import('/src/audio/types.ts');
  const { mulberry32, recipeDuration } = await import('/src/audio/helpers.ts');
  const SR = 48000;
  const out = [];
  for (const id of SFX_IDS) {
    const r = RECIPES[id];
    const len = Math.ceil((recipeDuration(r) + 0.3 + (r.verb > 0 ? 2.6 : 0.2)) * SR);
    const ctx = new OfflineAudioContext(2, len, SR);
    const rng = mulberry32(7);
    const g = buildGraph(ctx, ctx.destination);
    g.master.gain.value = 1;
    const noise = createNoiseBuffer(ctx, 3, rng);
    scheduleSfx(ctx, g, noise, id, 0.01, rng);
    const b = await ctx.startRendering();
    const L = b.getChannelData(0), R = b.getChannelData(1);
    let pk = 0, dc = 0, n = L.length, clip = 0;
    for (let i = 0; i < n; i++) { const m = (L[i] + R[i]) / 2; dc += m; const a = Math.max(Math.abs(L[i]), Math.abs(R[i])); if (a > pk) pk = a; if (a >= 0.999) clip++; }
    dc /= n;
    // active-window rms: samples above peak-40 dB
    const thr = pk * 0.01; let first = -1, last = 0;
    for (let i = 0; i < n; i++) if (Math.abs(L[i]) > thr) { if (first < 0) first = i; last = i; }
    // time to reach 90% of peak
    let t90 = 0; for (let i = 0; i < n; i++) if (Math.abs(L[i]) >= pk * 0.9) { t90 = i; break; }
    // loudest 200 ms window rms (a loudness proxy that ignores long quiet tails)
    const W = Math.floor(0.2 * SR); let best = 0;
    for (let s = 0; s + W <= n; s += W / 4) { let ss = 0; for (let i = s; i < s + W; i++) ss += L[i] * L[i]; if (ss > best) best = ss; }
    // first-sample jump (click) and last-sample level (truncation)
    const startJump = Math.abs(L[Math.max(first, 0)] || 0) / (pk || 1);
    out.push({ id, peakDb: 20 * Math.log10(pk + 1e-9), loud200Db: 10 * Math.log10(best / W + 1e-12), dc, clip, audible: (last - first) / SR, attackMs: ((t90 - Math.max(first, 0)) / SR) * 1000, startJump, cal: CAL[id] ?? 1, prio: r.prio, targetPk: r.peakDb });
  }
  return out;
});
await browser.close();
const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-inf');
console.log('id | peak dBFS | loudest-200ms rms dBFS | crest dB | attack ms | audible s | dc | clip | flags');
for (const r of rows) {
  const crest = r.peakDb - r.loud200Db;
  const flags = [];
  if (r.clip) flags.push('CLIP');
  if (Math.abs(r.dc) > 0.002) flags.push('DC');
  if (r.attackMs < 1.5) flags.push('CLICKY-ATTACK');
  if (r.audible < 0.06) flags.push('VERY-SHORT');
  if (crest > 22) flags.push('PEAKY');
  console.log([r.id.padEnd(18), f(r.peakDb), f(r.loud200Db), f(crest), f(r.attackMs), f(r.audible, 2), f(r.dc, 4), r.clip, flags.join(',') || 'ok'].join(' | '));
}
const a = rows.filter((r) => r.prio > 0).map((r) => r.loud200Db);
console.log(`\nloudness spread (prio>=1, loudest-200ms rms): min ${f(Math.min(...a))} max ${f(Math.max(...a))} dB`);
console.log('JSON ' + JSON.stringify(rows));
