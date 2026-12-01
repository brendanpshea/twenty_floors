/** Audition page for the music engine (dev/music-preview.html). Not part of the game bundle. */
import { createNoiseBuffer, buildGraph } from '../synth';
import { MusicEngine, type Layer } from './engine';
import { PIECES, ASSIGNMENT, SLOTS } from './pieces';
import type { QualityTier } from './types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
void createNoiseBuffer;

const base = `${import.meta.env.BASE_URL}assets/music/`;
let ctx: AudioContext | null = null;
let engine: MusicEngine | null = null;
let master: GainNode | null = null;
const layers = new Map<string, Layer>();
let events = 0;

const err = (e: unknown) => {
  $('err').textContent = `Error: ${e instanceof Error ? e.message : String(e)}`;
  console.error(e);
};

function ensure(): MusicEngine {
  if (!ctx) {
    ctx = new AudioContext();
    const g = buildGraph(ctx, ctx.destination);
    master = g.master;
    master.gain.value = Number($<HTMLInputElement>('vol').value) ** 2;
    (window as unknown as { __graph: unknown }).__graph = g;
    const music = g.music;
    engine = makeEngine(music);
  }
  if (ctx.state !== 'running') void ctx.resume();
  return engine!;
}

function makeEngine(out: AudioNode): MusicEngine {
  return new MusicEngine({
    ctx: ctx!,
    out,
    tier: $<HTMLSelectElement>('tier').value as QualityTier,
    baseUrl: base,
    pianoSet: $<HTMLSelectElement>('piano').value as 'piano' | 'pianoFluid',
    reverb: $<HTMLInputElement>('reverb').checked,
  });
}

function rebuild(): void {
  if (!ctx) return;
  stopAll();
  const g = (window as unknown as { __graph: { music: GainNode } }).__graph;
  engine?.dispose();
  engine = makeEngine(g.music);
}

function stopAll(): void {
  for (const [k, l] of layers) {
    l.stop(0.4);
    layers.delete(k);
  }
  for (const b of document.querySelectorAll('button.on')) b.classList.remove('on');
}

async function toggle(key: string, btn: HTMLElement, start: (e: MusicEngine) => Promise<Layer | null>): Promise<void> {
  const existing = layers.get(key);
  if (existing) {
    existing.stop(0.6);
    layers.delete(key);
    btn.classList.remove('on');
    return;
  }
  btn.classList.add('on');
  try {
    const l = await start(ensure());
    if (!l) throw new Error('could not start (loading failed?)');
    layers.set(key, l);
    events++;
  } catch (e) {
    btn.classList.remove('on');
    err(e);
  }
}

const table = $('pieces');
for (const p of PIECES) {
  const slots = SLOTS.filter((s) => ASSIGNMENT[s].includes(p.id));
  const tr = document.createElement('tr');
  const name = document.createElement('td');
  name.textContent = `${p.composer}: ${p.title}`;
  const where = document.createElement('td');
  where.className = 'small';
  where.textContent = slots.join(', ') || 'unassigned';
  const play = document.createElement('td');
  const b = document.createElement('button');
  b.textContent = 'Play / stop';
  b.dataset['piece'] = p.id;
  b.onclick = () =>
    void toggle(p.id, b, (e) =>
      e.startPiece({ kind: 'url', file: `midi/${p.id}.mid` }, {
        humanize: $<HTMLInputElement>('humanize').checked,
        seed: 1,
        fade: 1,
        gain: p.gain ?? 1,
        onEnd: () => {
          layers.delete(p.id);
          b.classList.remove('on');
        },
      }),
    );
  play.append(b);
  tr.append(name, where, play);
  table.append(tr);
}

interface PoolRow { id: string; title: string; composer: string; slot: string; licence: string; durationSec: number }
/** Candidate pieces from tools/audio/prep-pool.mjs (public/assets/music/pool.json, files in midi/pool/). Not in PIECES/ASSIGNMENT. */
async function loadPool(): Promise<void> {
  const pool = $('pool');
  try {
    const res = await fetch(`${base}pool.json`);
    if (!res.ok) throw new Error(`pool.json ${res.status}`);
    const rows = ((await res.json()) as { pieces: PoolRow[] }).pieces;
    pool.textContent = '';
    for (const p of rows) {
      const tr = document.createElement('tr');
      const name = document.createElement('td');
      name.textContent = `${p.composer}: ${p.title}`;
      const where = document.createElement('td');
      where.className = 'small';
      where.textContent = `${p.slot}, ${Math.floor(p.durationSec / 60)}:${String(Math.round(p.durationSec % 60)).padStart(2, '0')}, ${p.licence}`;
      const play = document.createElement('td');
      const b = document.createElement('button');
      b.textContent = 'Play / stop';
      b.dataset['piece'] = p.id;
      const key = `pool:${p.id}`;
      b.onclick = () =>
        void toggle(key, b, (e) =>
          e.startPiece({ kind: 'url', file: `midi/pool/${p.id}.mid` }, {
            humanize: $<HTMLInputElement>('humanize').checked,
            seed: 1,
            fade: 1,
            gain: 1,
            onEnd: () => {
              layers.delete(key);
              b.classList.remove('on');
            },
          }),
        );
      play.append(b);
      tr.append(name, where, play);
      pool.append(tr);
    }
  } catch (e) {
    pool.textContent = '';
    err(e);
  }
}
void loadPool();

$('combat').onclick = () => void toggle('combat', $('combat'), (e) => e.startCombat(7, 1.2));
$('victory').onclick = () => void toggle('victory', $('victory'), (e) => e.startSting('victory', () => $('victory').classList.remove('on')));
$('defeat').onclick = () => void toggle('defeat', $('defeat'), (e) => e.startSting('defeat', () => $('defeat').classList.remove('on')));
$('stop').onclick = stopAll;
$<HTMLInputElement>('file').onchange = async (ev) => {
  const f = (ev.target as HTMLInputElement).files?.[0];
  if (!f) return;
  const bytes = await f.arrayBuffer();
  void toggle('file', $('file'), (e) => e.startPiece({ kind: 'bytes', bytes }, { humanize: $<HTMLInputElement>('humanize').checked, seed: 1, fade: 1, gain: 1, onEnd: () => layers.delete('file') }));
};
$<HTMLInputElement>('vol').oninput = () => {
  if (master) master.gain.value = Number($<HTMLInputElement>('vol').value) ** 2;
};
$<HTMLInputElement>('reverb').onchange = () => engine?.setReverb($<HTMLInputElement>('reverb').checked);
$<HTMLSelectElement>('tier').onchange = rebuild;
$<HTMLSelectElement>('piano').onchange = rebuild;

setInterval(() => {
  if (!engine) return;
  const s = engine.stats();
  $('stats').textContent =
    `tier ${s.tier}   reverb ${s.reverb ? 'on' : 'off'}   audio clock ${ctx!.currentTime.toFixed(1)} s\n` +
    `voices now ${s.voices}   notes scheduled ${s.scheduled}   stolen ${s.stolen}   no-sample ${s.missed}\n` +
    `scheduler tick avg ${s.tickMsAvg.toFixed(3)} ms   worst ${s.tickMsWorst.toFixed(2)} ms\n` +
    `decoded ${s.loadedMB} MB of ${s.budgetMB} MB   ${JSON.stringify(s.loaded)}`;
  (window as unknown as { __music: unknown }).__music = { stats: s, events };
}, 250);
