// Headless loudness harness for the real game (dev server must be running: `npx vite --port 5192`).
// usage: node tools/audio/measure.mjs <tag> [port] [botSeconds]
// Writes <OUT>/au2_<tag>_{timeline,sfxpass}.csv and au2_<tag>_events.json  (OUT defaults to $AU_OUT or the cwd).
// Mode A: the autoplay bot plays a floor (stress: a piece is forced to be playing whenever possible).
// Mode B: controlled pass: a piece plays, then ~16 effects are fired 1.6 s apart, then again with the combat layer on.
// Needs playwright (require('playwright')), Chromium preinstalled; no browsers are installed by this script.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node-tools/node_modules/playwright')); }

const [tag = 'run', port = '5192', botSecs = '150'] = process.argv.slice(2);
const OUT = process.env.AU_OUT || process.cwd();
const base = `http://localhost:${port}/`;
const MODE = process.env.AU_MODE || 'AB';

const INIT = () => {
  const W = window;
  const OrigConnect = AudioNode.prototype.connect;
  let mainCtx = null;
  const now = () => (mainCtx ? mainCtx.currentTime : 0);
  // Taps are AudioWorklets: they run on the audio thread and see every sample (ScriptProcessor / polled analysers drop
  // blocks while the page is busy). Levels are binned on the audio clock: 100 ms bins, mean-square and peak per tap.
  const bins = new Map(); // bin -> { "name#id" -> {ss, n, pk, name} }
  W.__au = { events: [], comps: [], bins };
  const ev = (type, data = {}) => W.__au.events.push({ t: +now().toFixed(3), type, ...data });
  const origGain = BaseAudioContext.prototype.createGain;
  const code = `
    class Tap extends AudioWorkletProcessor {
      constructor(o) { super(); this.name = o.processorOptions.name; this.id = o.processorOptions.id; this.bin = -1; this.ss = 0; this.n = 0; this.pk = 0; }
      process(inputs) {
        const bin = Math.floor(currentTime * 10 + 1e-6);
        if (bin !== this.bin) {
          if (this.bin >= 0 && this.n) this.port.postMessage({ bin: this.bin, ss: this.ss, n: this.n, pk: this.pk, name: this.name, id: this.id });
          this.bin = bin; this.ss = 0; this.n = 0; this.pk = 0;
        }
        const inp = inputs[0];
        const a = inp && inp[0], b = (inp && inp[1]) || a;
        const len = 128;
        for (let i = 0; i < len; i++) {
          const x = a ? a[i] : 0, y = b ? b[i] : 0;
          this.ss += (x * x + y * y) / 2;
          const m = Math.max(Math.abs(x), Math.abs(y));
          if (m > this.pk) this.pk = m;
        }
        this.n += len;
        return true;
      }
    }
    registerProcessor('au-tap', Tap);`;
  let ready = false;
  const queue = [];
  let uid = 0;
  const attach = (node, name) => {
    try {
      const ctx = node.context;
      const id = ++uid;
      const w = new AudioWorkletNode(ctx, 'au-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 2, channelCountMode: 'explicit', processorOptions: { name, id } });
      OrigConnect.call(node, w);
      const mute = origGain.call(ctx);
      mute.gain.value = 0;
      OrigConnect.call(w, mute);
      OrigConnect.call(mute, ctx.destination);
      w.port.onmessage = (e) => {
        const m = e.data;
        let row = bins.get(m.bin);
        if (!row) bins.set(m.bin, (row = {}));
        row[m.name + '#' + m.id] = { ss: m.ss, n: m.n, pk: m.pk, name: m.name };
        if (m.name === 'master') {
          let red = 0;
          for (const c of W.__au.comps) red = Math.min(red, c.reduction);
          row.comp = { s: red, c: 1, name: 'comp' };
        }
      };
    } catch (err) { console.log('tap failed', name, String(err)); }
  };
  const mk = (node, name) => {
    if (ready) attach(node, name);
    else queue.push([node, name]);
  };
  const boot = (ctx) => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    ctx.audioWorklet.addModule(url).then(() => { ready = true; for (const [n, name] of queue.splice(0)) attach(n, name); }, (e) => console.log('worklet failed', String(e)));
  };
  let gainCount = 0;
  BaseAudioContext.prototype.createGain = function () {
    const g = origGain.call(this);
    if (this instanceof AudioContext) {
      if (!mainCtx) { mainCtx = this; boot(this); }
      if (this === mainCtx) {
        gainCount++;
        if (gainCount === 1) mk(g, 'sfx');
        if (gainCount === 2) mk(g, 'amb');
        if (gainCount === 3) mk(g, 'music');
      }
    }
    return g;
  };
  const origComp = BaseAudioContext.prototype.createDynamicsCompressor;
  BaseAudioContext.prototype.createDynamicsCompressor = function () {
    const c = origComp.call(this);
    if (this instanceof AudioContext) W.__au.comps.push(c);
    return c;
  };
  let masterDone = false;
  AudioNode.prototype.connect = function (dest, ...a) {
    const r = OrigConnect.call(this, dest, ...a);
    try {
      if (mainCtx && dest === mainCtx.destination && !masterDone && this.constructor.name === 'GainNode') { masterDone = true; mk(this, 'master'); }
    } catch {}
    return r;
  };
  W.__tfAudioProbe = (e, d) => {
    if (e === 'layer') {
      mk(d.node, 'L_' + d.kind);
      ev('layer', { kind: d.kind, name: d.name, bpm: d.bpm });
    } else if (e === 'sfx') ev('sfx', { id: d.id, gain: +d.gain.toFixed(3), prio: d.prio });
    else ev(e, d);
  };
  W.__au.dump = () => {
    const keys = [...bins.keys()].sort((a, b) => a - b);
    const rows = [];
    for (const k of keys) {
      const row = { t: +(k / 10).toFixed(1) };
      const byName = {};
      for (const o of Object.values(bins.get(k))) {
        if (o.name === 'comp') { row.comp = +(o.s / o.c).toFixed(1); continue; }
        const g = byName[o.name] || (byName[o.name] = { ms: 0, pk: 0 });
        g.ms += o.ss / o.n; if (o.pk > g.pk) g.pk = o.pk;
      }
      for (const [name, g] of Object.entries(byName)) {
        row[name + '_rms'] = +(10 * Math.log10(Math.max(g.ms, 1e-12))).toFixed(1);
        row[name + '_pk'] = +(20 * Math.log10(Math.max(g.pk, 1e-6))).toFixed(1);
      }
      rows.push(row);
    }
    return rows;
  };
  W.__auNow = now;
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(query) {
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 700 } });
  const page = await ctx.newPage();
  await page.addInitScript(INIT);
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(base + '?' + query);
  await sleep(4000);
  await page.mouse.click(300, 300);
  await page.evaluate(() => window.__tf.audio.unlock());
  return page;
}

// ---------------------------------------------------------------- mode A
if (MODE.includes('A')) {
  const page = await open('autoplay=1&depth=2&seed=11&quality=medium');
  const t0 = Date.now();
  while (Date.now() - t0 < Number(botSecs) * 1000) {
    await sleep(4000);
    // stress: keep a piece going (the real director waits 60-120 s between pieces)
    await page.evaluate(() => {
      const a = window.__au;
      const last = [...a.events].reverse().find((e) => e.type === 'piece' || e.type === 'stopPiece' || e.type === 'sting');
      const playing = last && last.type === 'piece';
      if (!playing) window.__tf.audio.musicPanel()?.next();
    });
  }
  const data = await page.evaluate(() => ({ rows: window.__au.dump(), events: window.__au.events }));
  fs.writeFileSync(path.join(OUT, `au2_${tag}_events.json`), JSON.stringify(data.events));
  writeCsv(path.join(OUT, `au2_${tag}_timeline.csv`), data.rows, data.events);
  await page.context().close();
}

// ---------------------------------------------------------------- mode B
if (MODE.includes('B')) {
  const page = await open('depth=1&seed=5&peace=1&quality=medium');
  await page.evaluate(() => { window.__tf.audio.setVolume(1); });
  const IDS = ['hitBlade', 'hitBlunt', 'hitPierce', 'crit', 'bowShot', 'arrowHit', 'bite', 'hurtHero', 'hurtMonster', 'deathMonster', 'deathHero', 'spellCast', 'fireHit', 'heal', 'uiClick', 'step', 'swing', 'chestOpen', 'levelUp', 'combatStart'];
  const out = [];
  for (const phase of ['explore', 'combat']) {
    await page.evaluate(() => window.__tf.audio.musicPanel()?.next());
    await sleep(phase === 'combat' ? 12000 : 14000);
    if (phase === 'combat') {
      await page.evaluate(() => window.__tf.audio.setCombat(true));
      await sleep(7000);
    }
    for (const id of IDS) {
      const t = await page.evaluate((id) => { window.__tf.audio.play(id); return window.__auNow(); }, id);
      await sleep(1700);
      out.push({ phase, id, t });
    }
    await page.evaluate(() => window.__tf.audio.setCombat(false));
    await sleep(6000);
  }
  const data = await page.evaluate(() => ({ rows: window.__au.dump(), events: window.__au.events }));
  fs.writeFileSync(path.join(OUT, `au2_${tag}_passrows.json`), JSON.stringify({ rows: data.rows, events: data.events, out }));
  const lines = ['phase,id,sfx_peak_db,sfx_rms100_db,music_rms_db,peak_margin_db,rms_margin_db,amb_rms_db'];
  for (const o of out) {
    const win = data.rows.filter((r) => r.t >= o.t - 0.02 && r.t <= o.t + 0.6);
    const before = data.rows.filter((r) => r.t >= o.t - 1.2 && r.t < o.t - 0.1);
    const pk = Math.max(...win.map((r) => r.sfx_pk ?? -120));
    const sr = Math.max(...win.map((r) => r.sfx_rms ?? -120));
    const mr = avgDb(before.map((r) => r.music_rms ?? -120));
    const ar = avgDb(before.map((r) => r.amb_rms ?? -120));
    lines.push([o.phase, o.id, pk.toFixed(1), sr.toFixed(1), mr.toFixed(1), (pk - mr).toFixed(1), (sr - mr).toFixed(1), ar.toFixed(1)].join(','));
  }
  fs.writeFileSync(path.join(OUT, `au2_${tag}_sfxpass.csv`), lines.join('\n'));
  await page.context().close();
}
await browser.close();

function avgDb(a) {
  if (!a.length) return -120;
  return 10 * Math.log10(a.reduce((s, d) => s + 10 ** (d / 10), 0) / a.length);
}
function writeCsv(file, rows, events) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const ev = [...events];
  const lines = [keys.concat(['events']).join(',')];
  for (const r of rows) {
    const mine = [];
    while (ev.length && ev[0].t <= r.t) {
      const e = ev.shift();
      mine.push(e.type + (e.id ? ':' + e.id : '') + (e.kind ? ':' + e.kind : ''));
    }
    lines.push(keys.map((k) => r[k] ?? '').concat([mine.join('|')]).join(','));
  }
  fs.writeFileSync(file, lines.join('\n'));
}
