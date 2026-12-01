// Draws per-bus loudness over time with event markers.  usage: node tools/audio/chart.mjs <timeline.csv> <events.json> <out.png> [title]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }
const [csv, evFile, out, title = 'Loudness per bus'] = process.argv.slice(2);
const lines = fs.readFileSync(csv, 'utf8').trim().split('\n');
const keys = lines[0].split(',');
const rows = lines.slice(1).map((l) => { const c = l.split(','); const o = {}; keys.forEach((k, i) => (o[k] = c[i] === '' || k === 'events' ? c[i] : Number(c[i]))); return o; });
const events = JSON.parse(fs.readFileSync(evFile, 'utf8'));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 760 } });
await page.setContent('<body style="margin:0;background:#12141a"><canvas id=c width=1500 height=760></canvas></body>');
await page.evaluate(({ rows, events, title }) => {
  const cv = document.getElementById('c'), g = cv.getContext('2d');
  const L = 70, R = 20, T = 50, H1 = 430, B1 = T + H1, gap = 30, T2 = B1 + gap, H2 = 760 - T2 - 50;
  const t0 = rows[0].t, t1 = rows[rows.length - 1].t;
  const X = (t) => L + ((t - t0) / (t1 - t0)) * (1500 - L - R);
  const Y = (db) => T + ((0 - Math.max(-60, Math.min(0, db))) / 60) * H1;
  g.fillStyle = '#e8eaf0'; g.font = '16px sans-serif'; g.fillText(title, L, 28);
  g.font = '11px sans-serif'; g.strokeStyle = '#2a2f3a';
  for (let d = 0; d >= -60; d -= 10) { g.beginPath(); g.moveTo(L, Y(d)); g.lineTo(1500 - R, Y(d)); g.stroke(); g.fillStyle = '#8a90a0'; g.fillText(d + ' dB', 24, Y(d) + 4); }
  for (let t = Math.ceil(t0 / 10) * 10; t < t1; t += 10) { g.fillStyle = '#8a90a0'; g.fillText(t + 's', X(t) - 8, B1 + 14); }
  // combat shading
  let cs = null;
  for (const e of events) {
    if (e.type === 'combatOn') cs = e.t;
    if (e.type === 'combatOff' && cs !== null) { g.fillStyle = 'rgba(214,80,60,0.10)'; g.fillRect(X(cs), T, X(e.t) - X(cs), H1); cs = null; }
  }
  if (cs !== null) { g.fillStyle = 'rgba(214,80,60,0.10)'; g.fillRect(X(cs), T, X(t1) - X(cs), H1); }
  const smooth = (k, n) => rows.map((_, i) => { let ss = 0, c = 0; for (let j = Math.max(0, i - n); j <= Math.min(rows.length - 1, i + n); j++) { const v = rows[j][k]; if (Number.isFinite(v) && v > -119) { ss += 10 ** (v / 10); c++; } } return c ? 10 * Math.log10(ss / c) : NaN; });
  const series = [
    ['music_rms', '#4fa3ff', 'music bus RMS', 2],
    ['L_piece_rms', '#9bd3ff', 'floor piece layer RMS (pre-volume)', 1],
    ['L_combat_rms', '#ff8a3d', 'combat layer RMS (pre-volume)', 1],
    ['amb_rms', '#7ad39a', 'ambience RMS', 1.4],
    ['sfx_pk', '#ffd23d', 'SFX peak per hit (dots)', 1.2],
    ['master_rms', '#c6a0ff', 'master out RMS', 1.2],
  ];
  series.forEach(([k, col, name, w], i) => {
    g.strokeStyle = col; g.lineWidth = w; g.beginPath(); let started = false;
    if (k === 'sfx_pk') { g.strokeStyle = col; g.globalAlpha = 0.9; for (const e of events) if (e.type === 'sfx' && e.prio >= 1) { const win = rows.filter((r) => r.t >= e.t - 0.05 && r.t <= e.t + 0.35); const pk = Math.max(...win.map((r) => r.sfx_pk).filter(Number.isFinite), -120); if (pk > -60) { g.beginPath(); g.arc(X(e.t), Y(pk), 2, 0, 7); g.fillStyle = col; g.fill(); } } g.globalAlpha = 1; }
    else { const sm = smooth(k, 5); rows.forEach((r, i) => { const v = sm[i]; if (!Number.isFinite(v)) { started = false; return; } const x = X(r.t), y = Y(v); if (!started) { g.moveTo(x, y); started = true; } else g.lineTo(x, y); }); }
    g.stroke(); g.fillStyle = col; g.fillRect(L + i * 220, 36, 12, 4); g.fillStyle = '#c8ccd8'; g.fillText(name, L + 16 + i * 220, 42);
  });
  g.lineWidth = 1;
  // event lanes
  g.fillStyle = '#1a1d26'; g.fillRect(L, T2, 1500 - L - R, H2);
  const lane = (type, y, col, label, len = 12) => { g.fillStyle = '#8a90a0'; g.fillText(label, 6, y + 9); g.strokeStyle = col; for (const e of events) if (e.type === type || (e.type === 'layer' && type === 'layer:' + e.kind)) { g.beginPath(); g.moveTo(X(e.t), y); g.lineTo(X(e.t), y + len); g.stroke(); } };
  lane('sfx', T2 + 6, '#ffd23d', 'sfx');
  lane('layer:piece', T2 + 24, '#9bd3ff', 'piece', 16);
  lane('layer:combat', T2 + 44, '#ff8a3d', 'combat', 16);
  lane('layer:sting', T2 + 64, '#ff5da2', 'sting', 16);
  lane('combatOn', T2 + 84, '#ff5040', 'fight+', 16);
  lane('combatOff', T2 + 104, '#40c060', 'fight-', 16);
  lane('duckPiece', T2 + 124, '#aaaaaa', 'duck', 16);
  lane('stopPiece', T2 + 144, '#aa88ff', 'stop', 16);
  g.fillStyle = '#8a90a0'; g.fillText('red shading = combat; lines = 1 s mean power', 1500 - R - 260, 28);
}, { rows, events, title });
await page.screenshot({ path: out });
await browser.close();
