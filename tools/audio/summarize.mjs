// Summarises a measure.mjs run: music RMS, SFX peaks, overlap incidents.  usage: node tools/audio/summarize.mjs <timeline.csv> <events.json>
import fs from 'node:fs';
const [csv, evFile] = process.argv.slice(2);
const lines = fs.readFileSync(csv, 'utf8').trim().split('\n');
const keys = lines[0].split(',');
const rows = lines.slice(1).map((l) => {
  const c = l.split(',');
  const o = {};
  keys.forEach((k, i) => (o[k] = k === 'events' ? c[i] : c[i] === '' ? NaN : Number(c[i])));
  return o;
});
const events = JSON.parse(fs.readFileSync(evFile, 'utf8'));
const pow = (d) => 10 ** (d / 10);
const avg = (a) => (a.length ? 10 * Math.log10(a.reduce((s, d) => s + pow(d), 0) / a.length) : NaN);
const f = (v) => (Number.isFinite(v) ? v.toFixed(1) : 'n/a');

// combat windows from events
const comb = [];
let open = null;
for (const e of events) {
  if (e.type === 'combatOn') open = e.t;
  if (e.type === 'combatOff' && open !== null) { comb.push([open, e.t]); open = null; }
}
if (open !== null) comb.push([open, rows[rows.length - 1].t]);
const inCombat = (t) => comb.some(([a, b]) => t >= a && t <= b);
const layerAt = (kind) => events.filter((e) => e.type === 'layer' && e.kind === kind).map((e) => e.t);

const sel = (pred) => rows.filter(pred);
const musicRows = (r) => Number.isFinite(r.music_rms) && r.music_rms > -80;
const explore = sel((r) => !inCombat(r.t) && musicRows(r) && r.music_rms > -60);
const combat = sel((r) => inCombat(r.t) && musicRows(r));
const out = {};
out.music_rms_explore = avg(explore.map((r) => r.music_rms));
out.music_rms_combat = avg(combat.map((r) => r.music_rms));
out.amb_rms = avg(rows.filter((r) => Number.isFinite(r.amb_rms) && r.amb_rms > -80).map((r) => r.amb_rms));
const pct = (a, q) => (a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : NaN);
// SFX: per effect event, the peak of the SFX bus in [t-0.05, t+0.35]; the music RMS in the 1.4 s before (needs music playing)
const sfxEv = events.filter((e) => e.type === 'sfx' && e.prio >= 1);
const bucket = { explore: [], combat: [] };
let last = -1;
for (const e of sfxEv) {
  if (e.t - last < 0.15) continue; // simultaneous effects are one hit
  last = e.t;
  const win = rows.filter((r) => r.t >= e.t - 0.05 && r.t <= e.t + 0.35);
  const before = rows.filter((r) => r.t >= e.t - 1.5 && r.t < e.t - 0.1 && Number.isFinite(r.music_rms) && r.music_rms > -60);
  if (!win.length || before.length < 5) continue;
  const pk = Math.max(...win.map((r) => r.sfx_pk).filter(Number.isFinite));
  const rms = Math.max(...win.map((r) => r.sfx_rms).filter(Number.isFinite));
  bucket[inCombat(e.t) ? 'combat' : 'explore'].push({ pk, rms, music: avg(before.map((r) => r.music_rms)) });
}
for (const name of ['explore', 'combat']) {
  const b = bucket[name];
  const pk = b.map((x) => x.pk).sort((x, y) => x - y);
  const mg = b.map((x) => x.pk - x.music).sort((x, y) => x - y);
  const mr = b.map((x) => x.rms - x.music).sort((x, y) => x - y);
  out[`sfx_events_${name}`] = b.length;
  out[`sfx_peak_median_${name}`] = pct(pk, 0.5);
  out[`margin_peak_median_${name}`] = pct(mg, 0.5);
  out[`margin_rms100_median_${name}`] = pct(mr, 0.5);
}

// overlap incidents: windows (>=0.5 s) where two musical layers are each above -35 dBFS RMS and within 12 dB of each other
let incidents = 0, overlapSecs = 0, run = 0, fullBoth = 0;
const names = ['L_piece_rms', 'L_combat_rms', 'L_sting_rms'];
for (const r of rows) {
  const lv = names.map((n) => r[n]).filter((v) => Number.isFinite(v) && v > -45).sort((a, b) => b - a);
  const two = lv.length >= 2 && lv[0] - lv[1] < 9;
  if (two) { run += 0.1; overlapSecs += 0.1; } else { if (run >= 0.5) incidents++; run = 0; }
  if (Number.isFinite(r.L_piece_rms) && Number.isFinite(r.L_combat_rms) && r.L_piece_rms > -45 && r.L_combat_rms > -45 && Math.abs(r.L_piece_rms - r.L_combat_rms) < 3) fullBoth += 0.1;
}
if (run >= 0.5) incidents++;
out.overlap_incidents = incidents;
out.overlap_seconds = +overlapSecs.toFixed(1);
out.piece_vs_combat_within_3dB_seconds = +fullBoth.toFixed(1);
out.combat_seconds = +comb.reduce((s, [a, b]) => s + (b - a), 0).toFixed(1);
out.comp_reduction_mean_db = avg(rows.filter((r) => Number.isFinite(r.comp)).map((r) => Math.abs(r.comp)));
out.master_peak_max_db = Math.max(...rows.map((r) => r.master_pk).filter(Number.isFinite));
out.pieces = events.filter((e) => e.type === 'layer' && e.kind === 'piece').length;
out.combats = comb.length;
out.stings = events.filter((e) => e.type === 'layer' && e.kind === 'sting').length;
out.sfx_events = events.filter((e) => e.type === 'sfx').length;
const o2 = {};
for (const [k, v] of Object.entries(out)) o2[k] = typeof v === 'number' ? +v.toFixed(1) : v;
console.log(JSON.stringify(o2, null, 1));
