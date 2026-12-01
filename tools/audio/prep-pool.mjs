// Prepares the "wider pool" MIDI candidates for audition (NOT part of PIECES/ASSIGNMENT).
// Run: node tools/audio/prep-pool.mjs   (needs the raw sources in assets-src/music/midi_ready, see docs/MUSIC_POOL.md)
// For every candidate: read the MIDI, keep piano notes only, fold everything to the two hand channels the sampler
// expects (ch0 right hand "Right hand", ch1 left hand "Left hand", program 0), merge duplicate notes, rescale velocities
// so the note-weighted velocity RMS matches the shipped pieces, keep the tempo map, copy the pedal to both hands.
// Writes public/assets/music/midi/<id>.mid, public/assets/music/pool.json (for dev/music-preview.html) and prints
// a report (also used to fill docs/MUSIC_POOL.md).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pkg from '@tonejs/midi';
const { Midi } = pkg;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RAW = path.join(ROOT, 'assets-src/music/midi_ready');
const OUT = path.join(ROOT, 'public/assets/music/midi');
const SHIPPED = path.join(ROOT, 'public/assets/music/midi');
const STING = new Set(['chopin_funeral_march_sting.mid']);

/** split: how to assign hands. 'tracks' = by track name (down/lower/left/bass = left hand), 'pitch' = single track split at middle C. */
const POOL = [
  { id: 'mussorgsky_old_castle', title: 'Pictures at an Exhibition: The Old Castle', composer: 'Modest Mussorgsky', src: 'commons/Il_vecchio_castello.mid', licence: 'Public domain', credit: 'Wikimedia Commons, File:Il vecchio castello.mid (public domain)', slot: 'ruin', split: 'tracks' },
  { id: 'grieg_ase_death', title: 'The Death of Åse (Peer Gynt, Op. 23 No. 2)', composer: 'Edvard Grieg', src: 'mutopia/GriegE/02-lamortdase.mid', licence: 'Public Domain', credit: 'Mutopia Project piece 246', slot: 'crypt', split: 'tracks' },
  { id: 'grieg_troll_march', title: 'March of the Trolls, Op. 54 No. 3', composer: 'Edvard Grieg', src: 'mutopia/GriegE/Troldtog.mid', licence: 'Public Domain', credit: 'Mutopia Project piece 2014', slot: 'warrens, peaks', split: 'tracks' },
  { id: 'debussy_snow_dancing', title: "The Snow Is Dancing (Children's Corner No. 4)", composer: 'Claude Debussy', src: 'commons/Debussy_Children_s_Corner_No._4.mid', licence: 'CC0', credit: 'Michael Bednarek, Wikimedia Commons (CC0, no credit required; given anyway)', slot: 'ice', split: 'pitch' },
  { id: 'chopin_sonata35_finale', title: 'Piano Sonata No. 2, Op. 35: Finale (Presto)', composer: 'Frédéric Chopin', src: 'mutopia/ChopinFF/chp-op-35-4-scholz-fi.mid', licence: 'Public Domain', credit: 'Mutopia Project piece 1727', slot: 'hell', split: 'tracks' },
  { id: 'beethoven_tempest_1', title: 'Piano Sonata No. 17 "Tempest", Op. 31 No. 2: I', composer: 'Ludwig van Beethoven', src: 'mutopia/BeethovenLv/LVB_Sonate_31no2_1.mid', licence: 'Public Domain', credit: 'Mutopia Project piece 1509', slot: 'peaks, boss', split: 'tracks' },
  { id: 'brahms_op118_no3', title: 'Ballade, Op. 118 No. 3', composer: 'Johannes Brahms', src: 'commons/Brahms_Six_Pieces_for_Piano_Op._118_No._3.mid', licence: 'CC0', credit: 'Michael Bednarek, Wikimedia Commons (CC0, no credit required; given anyway)', slot: 'hold, boss', split: 'pitch' },
  { id: 'schubert_marche_militaire_1', title: 'Marche militaire No. 1, D. 733 (piano duet, folded to one piano)', composer: 'Franz Schubert', src: 'mutopia/SchubertF/SchubertF-D733-1-TroisMarches.mid', licence: 'Public Domain', credit: 'Mutopia Project piece 1545', slot: 'hold', split: 'tracks', dedupe: true },
  { id: 'liszt_consolation_3', title: 'Consolation No. 3, S. 172', composer: 'Franz Liszt', src: 'mutopia/LisztF/liszt-consolation-no3.mid', licence: 'CC BY 3.0', credit: 'Mutopia Project piece 1647, Creative Commons Attribution 3.0 (credit the typesetter named on https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=1647)', slot: 'hub', split: 'tracks' },
  { id: 'debussy_clair_de_lune', title: 'Suite bergamasque: Clair de lune', composer: 'Claude Debussy', src: 'mutopia/DebussyC/debussy_Ste_Bergamesq_Clair.mid', licence: 'Public Domain', credit: 'Mutopia Project piece 1778', slot: 'hub', split: 'tracks' },
  { id: 'debussy_arabesque_1', title: 'Première Arabesque', composer: 'Claude Debussy', src: 'mutopia/DebussyC/debussy_Arabesque_1.mid', licence: 'Public Domain', credit: 'Mutopia Project piece 1777', slot: 'hub', split: 'tracks' },
  { id: 'schubert_impromptu_d899_3', title: 'Impromptu in G-flat, D. 899 No. 3', composer: 'Franz Schubert', src: 'mutopia/SchubertF/SchubertF-D899-3-Impromptu.mid', licence: 'Public Domain', credit: 'Mutopia Project piece 1193', slot: 'hub', split: 'tracks' },
];

const rmsOf = (vs) => Math.sqrt(vs.reduce((a, b) => a + b * b, 0) / Math.max(1, vs.length));
const isLeft = (name) => /down|lower|left|lh|bass/i.test(name || '');

function shippedRms() {
  let sum = 0, n = 0;
  for (const f of fs.readdirSync(SHIPPED).filter((f) => f.endsWith('.mid') && !STING.has(f) && !POOL.some((p) => `${p.id}.mid` === f))) {
    const m = new Midi(fs.readFileSync(path.join(SHIPPED, f)));
    for (const t of m.tracks) for (const x of t.notes) { sum += x.velocity * x.velocity; n++; }
  }
  return Math.sqrt(sum / n);
}

/** Seconds-based stats on a list of {time, duration, midi}. */
function stats(notes, duration) {
  const ev = [];
  let maxSustain = 0, longCount = 0;
  for (const n of notes) {
    ev.push([n.time, 1], [n.time + n.duration, -1]);
    maxSustain = Math.max(maxSustain, n.duration);
    if (n.duration > 12) longCount++;
  }
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0, max = 0;
  for (const [, d] of ev) { cur += d; max = Math.max(max, cur); }
  // busiest one-second window
  const onsets = notes.map((n) => n.time).sort((a, b) => a - b);
  let best = 0;
  for (let i = 0, j = 0; i < onsets.length; i++) {
    while (onsets[i] - onsets[j] > 1) j++;
    best = Math.max(best, i - j + 1);
  }
  return { nps: +(notes.length / duration).toFixed(2), peakNps: best, maxPoly: max, maxSustain: +maxSustain.toFixed(1), over12s: longCount };
}

/** Looks for a bar-fingerprint run that appears again later (written-out repeat). Report only, never edits. */
function repeatReport(notes, bpm0, ppq, beatsPerBar) {
  const barTicks = ppq * beatsPerBar;
  const bars = new Map();
  for (const n of notes) {
    const b = Math.floor(n.ticks / barTicks);
    (bars.get(b) ?? bars.set(b, []).get(b)).push(`${n.midi}@${Math.round(((n.ticks % barTicks) / barTicks) * 24)}`);
  }
  const last = Math.max(...bars.keys());
  const fp = [];
  for (let b = 0; b <= last; b++) fp.push((bars.get(b) ?? []).sort().join(','));
  let best = { len: 0, a: 0, b: 0 };
  for (let a = 0; a < fp.length; a++) {
    if (!fp[a]) continue;
    for (let b = a + 4; b < fp.length; b++) {
      let l = 0;
      while (b + l < fp.length && fp[a + l] && fp[a + l] === fp[b + l] && a + l < b) l++;
      if (l > best.len) best = { len: l, a, b };
    }
  }
  return { totalBars: fp.length, ...best };
}

fs.mkdirSync(OUT, { recursive: true });
const target = shippedRms();
console.log(`shipped velocity RMS (note-weighted, excl. sting): ${target.toFixed(3)}`);
const manifest = [];
const rows = [];

for (const p of POOL) {
  const m = new Midi(fs.readFileSync(path.join(RAW, p.src)));
  const flags = [];
  const ppq = m.header.ppq;
  const raw = [];
  const pedalsRaw = [];
  for (const t of m.tracks) {
    if (t.instrument.percussion || t.channel === 9) { flags.push(`dropped percussion track ${t.name}`); continue; }
    if (t.notes.length === 0) continue;
    for (const n of t.notes) raw.push({ midi: n.midi, ticks: n.ticks, dticks: n.durationTicks, vel: n.velocity, left: p.split === 'tracks' ? isLeft(t.name) : null, tname: t.name });
    for (const c of t.controlChanges[64] ?? []) pedalsRaw.push({ ticks: c.ticks, value: c.value });
  }
  const progs = new Set(m.tracks.filter((t) => t.notes.length).map((t) => t.instrument.number));
  const rawVs = raw.map((n) => n.vel);
  if (Math.min(...rawVs) <= 0.03) flags.push(`near-zero velocities (min ${Math.min(...rawVs).toFixed(2)}), floored`);
  if (m.header.tempos.some((t) => !(t.bpm > 10 && t.bpm < 400))) flags.push('odd tempo in map');
  const flat = Math.max(...rawVs) - Math.min(...rawVs) < 0.02;

  // hand assignment
  if (p.split === 'pitch') {
    for (const n of raw) n.left = n.midi < 60;
  } else if (p.id === 'grieg_ase_death') {
    // third (unnamed) track: assign by pitch below
    for (const n of raw) if (n.tname === '') n.left = n.midi < 60;
  }
  // dedupe: identical pitch+onset (duet doublings, unisons across tracks)
  raw.sort((a, b) => a.ticks - b.ticks || a.midi - b.midi);
  const kept = [];
  const seen = new Map();
  let dups = 0;
  for (const n of raw) {
    const k = `${n.midi}@${n.ticks}`;
    const prev = seen.get(k);
    if (prev) { dups++; prev.dticks = Math.max(prev.dticks, n.dticks); prev.vel = Math.max(prev.vel, n.vel); continue; }
    seen.set(k, n);
    kept.push(n);
  }
  // overlapping same-pitch notes (retrigger without release) are clipped so no stuck/doubled voice
  const byPitch = new Map();
  for (const n of kept) (byPitch.get(n.midi) ?? byPitch.set(n.midi, []).get(n.midi)).push(n);
  let clipped = 0;
  for (const l of byPitch.values()) for (let i = 0; i + 1 < l.length; i++) if (l[i].ticks + l[i].dticks > l[i + 1].ticks) { l[i].dticks = Math.max(1, l[i + 1].ticks - l[i].ticks); clipped++; }

  // velocity: flat sources get a gentle shape (downbeat +, left hand -) so the melody sits above the accompaniment
  const ts = m.header.timeSignatures[0]?.timeSignature ?? [4, 4];
  const beatsPerBar = ts[0] * (4 / ts[1]);
  const barTicks = ppq * beatsPerBar;
  for (const n of kept) {
    let v = n.vel;
    if (flat) v *= (n.ticks % barTicks === 0 ? 1.06 : 1) * (n.left ? 0.9 : 1);
    n.v = v;
  }
  // iterative gain so RMS == target with clamp [0.12, 1]
  let g = target / rmsOf(kept.map((n) => n.v));
  for (let i = 0; i < 12; i++) {
    const r = rmsOf(kept.map((n) => Math.min(1, Math.max(0.12, n.v * g))));
    g *= target / r;
  }
  for (const n of kept) n.v = Math.min(1, Math.max(0.12, n.v * g));

  // build output on the source header (tempo map, time signatures, ppq retained)
  const out = m; // keep the source header (ppq, tempo map, time signatures); replace the tracks
  out.tracks.length = 0;
  out.header.name = p.title;
  const rh = out.addTrack(); rh.name = 'Right hand'; rh.channel = 0; rh.instrument.number = 0;
  const lh = out.addTrack(); lh.name = 'Left hand'; lh.channel = 1; lh.instrument.number = 0;
  for (const n of kept) (n.left ? lh : rh).addNote({ midi: n.midi, ticks: n.ticks, durationTicks: Math.max(1, n.dticks), velocity: n.v });
  pedalsRaw.sort((a, b) => a.ticks - b.ticks);
  // collapse identical consecutive pedal states and copy to both hands
  let lastDown = null;
  for (const c of pedalsRaw) {
    const down = c.value >= 0.5;
    if (down === lastDown) continue;
    lastDown = down;
    for (const tr of [rh, lh]) tr.addCC({ number: 64, ticks: c.ticks, value: down ? 1 : 0 });
  }
  const buf = Buffer.from(out.toArray());
  fs.writeFileSync(path.join(OUT, `${p.id}.mid`), buf);

  // re-read the written file for the audit numbers
  const chk = new Midi(buf);
  const cn = chk.tracks.flatMap((t) => t.notes);
  const dur = Math.max(...cn.map((n) => n.time + n.duration));
  const st = stats(cn, dur);
  const rep = repeatReport(kept, 0, ppq, beatsPerBar);
  if (dur > 480) flags.push(`longer than 8 min (${(dur / 60).toFixed(1)} min)`);
  if (dur > 330) flags.push(`long (${(dur / 60).toFixed(1)} min), consider a cut`);
  if (st.maxPoly > 18) flags.push(`max polyphony ${st.maxPoly}`);
  if (st.maxSustain > 20) flags.push(`stuck-looking note ${st.maxSustain}s`);
  if (rep.len >= 8) flags.push(`written-out repeat? bars ${rep.a + 1}-${rep.a + rep.len} reappear at bar ${rep.b + 1} (of ${rep.totalBars}); NOT removed`);
  if ([...progs].some((x) => x > 7)) flags.push(`non-piano programs ${[...progs].join(',')}`);
  const tmp = m.header.tempos.map((t) => t.bpm);
  const info = {
    id: p.id, title: p.title, composer: p.composer, slot: p.slot, licence: p.licence, credit: p.credit, src: p.src,
    durationSec: +dur.toFixed(1), notes: cn.length, bytes: buf.length,
    tempoRange: [Math.round(Math.min(...tmp)), Math.round(Math.max(...tmp))], tempoChanges: tmp.length,
    velRaw: [+Math.min(...rawVs).toFixed(2), +Math.max(...rawVs).toFixed(2)], velOut: [+Math.min(...kept.map((n) => n.v)).toFixed(2), +Math.max(...kept.map((n) => n.v)).toFixed(2)],
    rmsOut: +rmsOf(kept.map((n) => n.v)).toFixed(3), pedal: pedalsRaw.length > 0, dups, clipped, ...st, flags,
    cleanup: [`2-hand fold (${p.split === 'pitch' ? 'split at middle C' : 'by track'})`, flat ? 'flat velocities reshaped (downbeat +6%, LH -10%)' : 'velocities rescaled', dups ? `${dups} duplicate notes merged` : '', clipped ? `${clipped} overlapping retriggers clipped` : ''].filter(Boolean),
  };
  rows.push(info);
  manifest.push({ id: p.id, title: p.title, composer: p.composer, slot: p.slot, licence: p.licence, credit: p.credit, durationSec: info.durationSec });
}

fs.writeFileSync(path.join(ROOT, 'public/assets/music/pool.json'), JSON.stringify({ version: 1, pieces: manifest }, null, 1) + '\n');
for (const r of rows) console.log(JSON.stringify(r));
