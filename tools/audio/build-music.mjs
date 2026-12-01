// Offline music asset builder. Run: node tools/audio/build-music.mjs  (needs ffmpeg with libmp3lame on PATH)
// Reads assets-src/music (git-ignored raw packs), writes public/assets/music/{piano,harp,organ,...}/*.mp3,
// public/assets/music/midi/*.mid and public/assets/music/manifest.json (lazy-loaded by src/audio/music/).
// Adding a piece is data only: drop the .mid into assets-src/music/midi, rerun, add one row to src/audio/music/pieces.ts.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from '@tonejs/midi';
const { Midi } = pkg;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(ROOT, 'assets-src/music');
const OUT = path.join(ROOT, 'public/assets/music');
const NAMES = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const noteNum = (s) => {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(s);
  return NAMES[m[1]] + 12 * (Number(m[2]) + 1);
};

function decode(file, rate) {
  const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  const copy = new Uint8Array(buf.length);
  copy.set(buf);
  return new Float32Array(copy.buffer);
}
function encode(pcm, rate, outFile, kbps) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, outFile], {
    input: Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength),
  });
}
/** Autocorrelation pitch (Hz) of the segment 0.1..1.1 s, 40..400 Hz. */
function pitchOf(pcm, rate) {
  const a = Math.floor(0.1 * rate);
  const n = Math.floor(rate);
  const best = { lag: 1, v: -1 };
  for (let lag = Math.floor(rate / 400); lag < Math.floor(rate / 40); lag++) {
    let s = 0, e1 = 0, e2 = 0;
    for (let i = 0; i < n; i += 2) {
      const x = pcm[a + i] ?? 0, y = pcm[a + i + lag] ?? 0;
      s += x * y; e1 += x * x; e2 += y * y;
    }
    const v = s / Math.sqrt(e1 * e2 + 1e-12);
    if (v > best.v) { best.v = v; best.lag = lag; }
  }
  return rate / best.lag;
}
const hzToMidi = (f) => 69 + 12 * Math.log2(f / 440);

let totalBytes = 0;
const manifest = { version: 1, instruments: {}, midi: [] };

/** spec: {src, out, dur, fade, peak, rate, kbps, loop?:{a, x}} */
function processSample(spec) {
  let pcm = decode(spec.src, spec.rate);
  pcm = pcm.slice(0, Math.min(pcm.length, Math.floor(spec.dur * spec.rate)));
  let pk = 0;
  for (let i = 0; i < Math.min(pcm.length, 0.6 * spec.rate); i++) pk = Math.max(pk, Math.abs(pcm[i]));
  const g = pk > 0 ? spec.peak / pk : 1;
  for (let i = 0; i < pcm.length; i++) pcm[i] *= g;
  let loopStart, loopEnd;
  if (spec.loop) {
    const a = Math.floor(spec.loop.a * spec.rate), b = pcm.length, X = Math.floor(spec.loop.x * spec.rate);
    for (let i = 0; i < X; i++) {
      const t = (i + 0.5) / X;
      pcm[b - X + i] = pcm[b - X + i] * Math.cos((t * Math.PI) / 2) + pcm[a - X + i] * Math.sin((t * Math.PI) / 2);
    }
    loopStart = a / spec.rate;
    loopEnd = b / spec.rate;
  } else {
    const f = Math.min(Math.floor(spec.fade * spec.rate), pcm.length);
    for (let i = 0; i < f; i++) pcm[pcm.length - f + i] *= Math.cos(((i + 0.5) / f) * Math.PI / 2) ** 2;
  }
  encode(pcm, spec.rate, path.join(OUT, spec.out), spec.kbps);
  totalBytes += fs.statSync(path.join(OUT, spec.out)).size;
  return { dur: +(pcm.length / spec.rate).toFixed(3), ...(loopStart !== undefined ? { loopStart: +loopStart.toFixed(3), loopEnd: +loopEnd.toFixed(3) } : {}) };
}

function instrument(id, rate, kind, samples, extra = {}) {
  manifest.instruments[id] = { kind, rate, samples, ...extra, decodedMB: +(samples.reduce((s, x) => s + x.dur * rate * 4, 0) / 1048576).toFixed(2) };
}

// ---- Salamander piano. Duration by pitch: low notes ring longer. Layer 0 = v6 (soft, all 30), layer 1 = v13 (loud, every second note).
const pianoDur = (n) => (n < 45 ? 3.2 : n < 69 ? 2.8 : n < 93 ? 2.0 : 1.2);
{
  const dir = path.join(SRC, 'piano_salamander/Samples');
  const names = ['A0', 'C1', 'D#1', 'F#1', 'A1', 'C2', 'D#2', 'F#2', 'A2', 'C3', 'D#3', 'F#3', 'A3', 'C4', 'D#4', 'F#4', 'A4', 'C5', 'D#5', 'F#5', 'A5', 'C6', 'D#6', 'F#6', 'A6', 'C7', 'D#7', 'F#7', 'A7', 'C8'];
  const samples = [];
  names.forEach((nm, i) => {
    const n = noteNum(nm);
    for (const [layer, v, peak] of [[0, 'v6', 0.5], [1, 'v13', 0.85]]) {
      if (layer === 1 && i % 2 === 1) continue;
      const out = `piano/${nm.replace('#', 's')}${v}.mp3`;
      const r = processSample({ src: path.join(dir, `${nm}${v}.flac`), out, dur: pianoDur(n), fade: 0.9, peak, rate: 32000, kbps: 56 });
      samples.push({ note: n, layer, file: out, ...r });
    }
  });
  const release = [];
  for (const f of fs.readdirSync(dir).filter((x) => /^rel\d+\.flac$/.test(x))) {
    const k = Number(/\d+/.exec(f)[0]);
    if ((k - 1) % 9 !== 0) continue; // thinned: every 9th key
    const out = `piano/rel${k}.mp3`;
    const r = processSample({ src: path.join(dir, f), out, dur: 0.45, fade: 0.1, peak: 0.5, rate: 32000, kbps: 40 });
    release.push({ note: k + 20, file: out, ...r });
  }
  instrument('piano', 32000, 'piano', samples, { release });
}

// ---- FluidR3 (gleitz MP3). Subsets, mono, small.
function fluid(id, dir, lo, hi, step, rate, dur, kbps, opts) {
  const samples = [];
  const names = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  for (let n = lo; n <= hi; n += step) {
    const nm = `${names[n % 12]}${Math.floor(n / 12) - 1}`;
    const out = `${id}/${nm}.mp3`;
    const r = processSample({ src: path.join(SRC, 'fluidr3', dir, `${nm}.mp3`), out, dur, fade: opts.fade ?? 0.6, peak: 0.7, rate, kbps, ...(opts.loop ? { loop: opts.loop } : {}) });
    samples.push({ note: n, layer: 0, file: out, ...r });
  }
  instrument(id, rate, opts.kind ?? 'sustain', samples, { source: 'FluidR3_GM' });
}
fluid('pianoFluid', 'acoustic_grand_piano-mp3', 24, 100, 4, 24000, 2.6, 40, { kind: 'piano', fade: 0.8 });
fluid('strings', 'string_ensemble_1-mp3', 36, 96, 4, 22050, 2.4, 40, { loop: { a: 0.9, x: 0.3 } });
fluid('horn', 'french_horn-mp3', 36, 84, 4, 22050, 2.2, 40, { loop: { a: 0.7, x: 0.3 } });
fluid('flute', 'flute-mp3', 60, 96, 4, 22050, 2.0, 40, { loop: { a: 0.6, x: 0.3 } });
fluid('choir', 'choir_aahs-mp3', 48, 84, 4, 22050, 2.4, 40, { loop: { a: 0.8, x: 0.3 } });

// ---- VCSL
{
  const dir = path.join(SRC, 'vcsl/harp');
  const samples = ['D2', 'A2', 'E3', 'B3', 'F4', 'C5', 'G5', 'D6'].map((nm) => {
    const out = `harp/${nm}.mp3`;
    return { note: noteNum(nm), layer: 0, file: out, ...processSample({ src: path.join(dir, `KSHarp_${nm}_mf1.wav`), out, dur: 3.0, fade: 1.0, peak: 0.8, rate: 32000, kbps: 48 }) };
  });
  instrument('harp', 32000, 'pluck', samples);
}
{
  const dir = path.join(SRC, 'vcsl/pipe_organ');
  const samples = ['C2', 'F#2', 'C3', 'F#3', 'C4', 'F#4', 'C5', 'F#5'].map((nm) => {
    const out = `organ/${nm.replace('#', 's')}.mp3`;
    return { note: noteNum(nm), layer: 0, file: out, ...processSample({ src: path.join(dir, `NT5_Man3Quiet_${nm}_rr1.wav`), out, dur: 2.6, fade: 0.3, peak: 0.6, rate: 24000, kbps: 40, loop: { a: 1.0, x: 0.4 } }) };
  });
  instrument('organ', 24000, 'sustain', samples);
}
{
  const dir = path.join(SRC, 'vcsl/timpani');
  const samples = ['Timpani1_Hit_v3_rr3_Sum', 'Timpani3_Hit_v3_rr1_Sum', 'Timpani5_Hit_v3_rr1_Sum'].map((f, i) => {
    const out = `timpani/hit${i + 1}.mp3`;
    const src = path.join(dir, `${f}.wav`);
    const note = +hzToMidi(pitchOf(decode(src, 16000), 16000)).toFixed(2);
    return { note, layer: 0, file: out, ...processSample({ src, out, dur: 2.2, fade: 0.8, peak: 0.9, rate: 24000, kbps: 40 }) };
  });
  instrument('timpani', 24000, 'perc', samples);
}
{
  const dir = path.join(SRC, 'vcsl/drums');
  const kit = { bass: ['BDrumNew_hit_v5_rr1_Sum', 1.2], snare: ['Snare2_HitSN_v6_rr1_Mid', 0.7], tom: ['TomH_HitS_v3_rr1_Mid', 0.9], cymbal: ['susCymb1_hit_f1', 1.6] };
  const samples = Object.entries(kit).map(([name, [f, d]]) => {
    const out = `drums/${name}.mp3`;
    return { note: 0, name, layer: 0, file: out, ...processSample({ src: path.join(dir, `${f}.wav`), out, dur: d, fade: 0.4, peak: 0.85, rate: 24000, kbps: 40 }) };
  });
  instrument('drums', 24000, 'drums', samples);
}

// ---- MIDI: every .mid in the source folder, plus the finished hand-built pieces listed in BUILT.
// assets-src/music/midi_built also holds PARTIAL transcriptions (see its MIDI_BUILT.md): only the ids named here ship.
const BUILT = ['satie_gnossienne_1', 'satie_gnossienne_2', 'satie_gnossienne_3', 'grieg_elegie_op47_no7', 'bach_goldberg_aria', 'mussorgsky_pictures_gnomus', 'mussorgsky_pictures_bydlo', 'mussorgsky_pictures_baba_yaga', 'chopin_prelude_op28_no2', 'chopin_prelude_op28_no22'];
// The wider pool (tools/audio/prep-pool.mjs writes these straight into public/assets/music/midi): keep them in the manifest.
const POOL = ['mussorgsky_old_castle', 'grieg_ase_death', 'grieg_troll_march', 'debussy_snow_dancing', 'chopin_sonata35_finale', 'beethoven_tempest_1', 'brahms_op118_no3', 'schubert_marche_militaire_1', 'liszt_consolation_3', 'debussy_clair_de_lune', 'debussy_arabesque_1', 'schubert_impromptu_d899_3'];
fs.mkdirSync(path.join(OUT, 'midi'), { recursive: true });
const midiDir = path.join(SRC, 'midi');
const builtDir = path.join(SRC, 'midi_built');
const midiSources = [
  ...(fs.existsSync(midiDir) ? fs.readdirSync(midiDir).sort().map((f) => path.join(midiDir, f)) : []),
  ...BUILT.map((id) => path.join(builtDir, `${id}.mid`)).filter((f) => fs.existsSync(f)),
];
for (const src of midiSources) {
  const f = path.basename(src);
  if (!/\.mid$/i.test(f)) continue;
  fs.copyFileSync(src, path.join(OUT, 'midi', f));
  manifest.midi.push({ id: f.replace(/\.mid$/i, ''), file: `midi/${f}`, bytes: fs.statSync(src).size });
}

for (const id of POOL) {
  const f = path.join(OUT, 'midi', `${id}.mid`);
  if (fs.existsSync(f) && !manifest.midi.some((m) => m.id === id)) manifest.midi.push({ id, file: `midi/${id}.mid`, bytes: fs.statSync(f).size });
}

// ---- Defeat sting: the opening of Chopin's Funeral March (Op. 35, III), bars 1-2 of our own transcription (the file is
// partial, bars 13-30 are missing, so only the opening is used), ended with one held B-flat minor chord.
{
  const src = path.join(builtDir, 'chopin_funeral_march_op35.mid');
  if (fs.existsSync(src)) {
    const BARS = 2; // about 14 s at the piece's tempo with the closing chord (8 bars ran 43 s: too long for a sting)
    const midi = new Midi(fs.readFileSync(src));
    const barTicks = midi.header.ppq * 4;
    const end = BARS * barTicks;
    for (const tr of midi.tracks) {
      tr.notes = tr.notes.filter((n) => n.ticks < end);
      for (const n of tr.notes) n.durationTicks = Math.min(n.durationTicks, end - n.ticks);
      tr.controlChanges = {};
      // closing chord, held one bar: left hand Bb1 F2 Bb2 F3, right hand Bb3 Db4 F4
      for (const m of tr.channel === 1 ? [34, 41, 46, 53] : [58, 61, 65]) tr.addNote({ midi: m, ticks: end, durationTicks: barTicks, velocity: 0.34 });
    }
    const bytes = Buffer.from(midi.toArray());
    fs.writeFileSync(path.join(OUT, 'midi', 'chopin_funeral_march_sting.mid'), bytes);
    manifest.midi.push({ id: 'chopin_funeral_march_sting', file: 'midi/chopin_funeral_march_sting.mid', bytes: bytes.length });
  }
}

fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest));
console.log(`mp3 total ${(totalBytes / 1024).toFixed(0)} KB`);
for (const [id, i] of Object.entries(manifest.instruments)) console.log(id.padEnd(10), String(i.samples.length).padStart(3), 'samples', String(i.decodedMB).padStart(6), 'MB decoded');
console.log('midi files', manifest.midi.length);
