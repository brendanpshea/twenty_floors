// Tiny dependency-free MIDI toolkit for hand-built scores.
//
// A piece is a JS module (assets-src/music/midi_built/src/<name>.mjs) that does:
//
//   import { Score } from '../../../../tools/music/midi.mjs';
//   const s = new Score({ title: 'Gymnopédie No. 1', composer: 'Erik Satie', bpm: 72, timeSig: [3, 4] });
//   const rh = s.track('Right hand'), lh = s.track('Left hand');
//   rh.at(0).notes('f#5:2 a5:1 | g5:1 f#5:1 c#5:1', 64);   // pitch:beats, '|' = bar check, 'r:1' = rest
//   lh.at(0).chord(['g2'], 1, 56).chord(['b3', 'd4', 'f#4'], 2, 48);
//   s.tempo(48, 112);           // change tempo at beat 48 (beats are quarter notes)
//   s.save(import.meta.url);    // writes <name>.mid next to ../ (assets-src/music/midi_built/<name>.mid)
//
// Pitch names: c d e f g a b, accidentals # or b (or x for double sharp, bb for double flat), octave number,
// middle C = c4 = MIDI 60. Durations are in quarter-note beats (0.5 = eighth, 1/3 = triplet eighth, 1.5 = dotted quarter).
// notes(): space-separated tokens "pitch:dur", chords as "c4+e4+g4:2", rests "r:1"; a token may end in
// "@vel" to set velocity for that token. '|' tokens are bar lines: if timeSig is set they are checked
// (the cursor must sit on a bar boundary measured from the track's start), and a mismatch throws.
// Every function returns the track, so calls chain. track.cursor is the current beat.
// node tools/music/midi.mjs <file.mid> prints a summary of a written MIDI file (for checking).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PPQ = 480;
const STEP = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

export function pitch(name) {
  if (typeof name === 'number') return name;
  const m = /^([a-gA-G])(#|x|bb|b|n)?(-?\d)$/.exec(name.trim());
  if (!m) throw new Error(`bad pitch "${name}"`);
  const acc = { '#': 1, x: 2, b: -1, bb: -2, n: 0 }[m[2] || 'n'];
  const p = 12 * (Number(m[3]) + 1) + STEP[m[1].toLowerCase()] + acc;
  if (p < 0 || p > 127) throw new Error(`pitch out of range "${name}"`);
  return p;
}

class Track {
  constructor(score, name, channel, program) {
    this.score = score; this.name = name; this.channel = channel; this.program = program;
    this.events = []; this.cursor = 0; this.origin = 0;
  }
  at(beat) { this.cursor = beat; this.origin = beat; return this; }
  rest(beats) { this.cursor += beats; return this; }
  note(p, dur, vel = 64, gate = 0.95) {
    this.events.push({ t: this.cursor, d: dur * gate, p: pitch(p), v: vel });
    this.cursor += dur; return this;
  }
  chord(ps, dur, vel = 64, gate = 0.95) {
    for (const p of ps) this.events.push({ t: this.cursor, d: dur * gate, p: pitch(p), v: vel });
    this.cursor += dur; return this;
  }
  /** Add a note at an absolute beat without moving the cursor (for held notes, pedal tones, inner voices). */
  put(beat, p, dur, vel = 64) { this.events.push({ t: beat, d: dur, p: pitch(p), v: vel }); return this; }
  notes(text, vel = 64, gate = 0.95) {
    const [num, den] = this.score.timeSig || [];
    const bar = num ? (num * 4) / den : 0;
    for (const tok of text.trim().split(/\s+/)) {
      if (tok === '|') {
        if (bar) {
          const off = (this.cursor - this.origin) % bar;
          if (Math.abs(off) > 1e-6 && Math.abs(off - bar) > 1e-6) throw new Error(`${this.name}: bar check failed at beat ${this.cursor} (offset ${off.toFixed(3)} in a ${bar}-beat bar) near "${text.slice(0, 60)}"`);
        }
        continue;
      }
      const [body, vtxt] = tok.split('@');
      const v = vtxt ? Number(vtxt) : vel;
      const i = body.lastIndexOf(':');
      if (i < 0) throw new Error(`token without duration "${tok}"`);
      const head = body.slice(0, i);
      const dur = evalDur(body.slice(i + 1));
      if (head === 'r') { this.cursor += dur; continue; }
      this.chord(head.split('+'), dur, v, gate);
    }
    return this;
  }
  /** Sustain pedal: down at beat `from`, up at beat `to`. */
  pedal(from, to) { this.events.push({ cc: 64, t: from, v: 127 }, { cc: 64, t: to, v: 0 }); return this; }
}

function evalDur(s) {
  if (/^[\d.]+$/.test(s)) return Number(s);
  const m = /^([\d.]+)\/([\d.]+)$/.exec(s);
  if (m) return Number(m[1]) / Number(m[2]);
  throw new Error(`bad duration "${s}"`);
}

export class Score {
  constructor({ title, composer, bpm = 100, timeSig, keySig, program = 0, notes = '' }) {
    this.title = title; this.composer = composer; this.timeSig = timeSig; this.keySig = keySig;
    this.program = program; this.info = notes;
    this.tracks = []; this.tempos = [{ t: 0, bpm }]; this.sigs = timeSig ? [{ t: 0, sig: timeSig }] : [];
  }
  track(name, { program = this.program, channel } = {}) {
    const t = new Track(this, name, channel ?? Math.min(this.tracks.length, 15) + (this.tracks.length >= 9 ? 1 : 0), program);
    this.tracks.push(t); return t;
  }
  tempo(beat, bpm) { this.tempos.push({ t: beat, bpm }); return this; }
  meter(beat, sig) { this.sigs.push({ t: beat, sig }); this.timeSig = sig; return this; }
  bytes() {
    const chunks = [];
    // Conductor track: title, tempo, time signatures.
    const meta = [];
    meta.push({ t: 0, b: metaText(0x03, this.title || '') });
    meta.push({ t: 0, b: metaText(0x01, `${this.composer || ''}. Hand-built for Twenty Floors from the public-domain score; see MIDI_BUILT.md.`) });
    for (const x of this.tempos) { const us = Math.round(60000000 / x.bpm); meta.push({ t: x.t, b: [0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255] }); }
    for (const x of this.sigs) meta.push({ t: x.t, b: [0xff, 0x58, 4, x.sig[0], Math.log2(x.sig[1]), 24, 8] });
    chunks.push(trackChunk(meta));
    for (const tr of this.tracks) {
      const ev = [{ t: 0, b: metaText(0x03, tr.name) }, { t: 0, b: [0xc0 | tr.channel, tr.program & 127] }];
      for (const e of tr.events) {
        if (e.cc !== undefined) { ev.push({ t: e.t, b: [0xb0 | tr.channel, e.cc, e.v], o: 0 }); continue; }
        ev.push({ t: e.t, b: [0x90 | tr.channel, e.p, clamp(e.v)], o: 1 });
        ev.push({ t: e.t + e.d, b: [0x80 | tr.channel, e.p, 0], o: 0 });
      }
      chunks.push(trackChunk(ev));
    }
    const head = [...str('MThd'), 0, 0, 0, 6, 0, 1, (chunks.length >> 8) & 255, chunks.length & 255, (PPQ >> 8) & 255, PPQ & 255];
    return Buffer.from([...head, ...chunks.flat()]);
  }
  /** Write <name>.mid into the folder above this source file's folder. Pass import.meta.url. */
  save(moduleUrl) {
    const src = fileURLToPath(moduleUrl);
    const out = path.join(path.dirname(path.dirname(src)), path.basename(src).replace(/\.mjs$/, '.mid'));
    fs.writeFileSync(out, this.bytes());
    console.log(summary(out));
    return out;
  }
}

const clamp = (v) => Math.max(1, Math.min(127, Math.round(v)));
const str = (s) => [...Buffer.from(s, 'latin1')];
function metaText(type, s) { const b = [...Buffer.from(s, 'utf8')]; return [0xff, type, ...vlq(b.length), ...b]; }
function vlq(n) { const out = [n & 0x7f]; while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80); return out; }
function trackChunk(events) {
  events.sort((a, b) => a.t - b.t || (a.o ?? 0) - (b.o ?? 0));
  const data = []; let last = 0;
  for (const e of events) { const tick = Math.max(0, Math.round(e.t * PPQ)); data.push(...vlq(tick - last), ...e.b); last = tick; }
  data.push(0, 0xff, 0x2f, 0);
  return [...str('MTrk'), (data.length >>> 24) & 255, (data.length >> 16) & 255, (data.length >> 8) & 255, data.length & 255, ...data];
}

/** Parse a MIDI file and return a one-paragraph summary (tracks, notes, range, length). */
export function summary(file) {
  const b = fs.readFileSync(file);
  if (b.toString('latin1', 0, 4) !== 'MThd') throw new Error('not a MIDI file');
  const ntr = b.readUInt16BE(10), ppq = b.readUInt16BE(12);
  let pos = 14, notes = 0, lo = 127, hi = 0, maxTick = 0, names = [], tempos = [];
  for (let k = 0; k < ntr; k++) {
    const len = b.readUInt32BE(pos + 4); let p = pos + 8; const end = p + len; let tick = 0, run = 0;
    const rv = () => { let v = 0, c; do { c = b[p++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80); return v; };
    while (p < end) {
      tick += rv(); let st = b[p];
      if (st === 0xff) { const type = b[p + 1]; p += 2; const l = rv(); if (type === 3) names.push(b.toString('utf8', p, p + l)); if (type === 0x51) tempos.push(Math.round(60000000 / ((b[p] << 16) | (b[p + 1] << 8) | b[p + 2]))); p += l; continue; }
      if (st & 0x80) { run = st; p++; } else st = run;
      const hiN = st & 0xf0; const a = b[p], c = b[p + 1]; p += hiN === 0xc0 || hiN === 0xd0 ? 1 : 2;
      if (hiN === 0x90 && c > 0) { notes++; lo = Math.min(lo, a); hi = Math.max(hi, a); }
      maxTick = Math.max(maxTick, tick);
    }
    pos = end;
  }
  return `${path.basename(file)}: ${ntr} tracks [${names.join(', ')}], ${notes} notes, range ${lo}-${hi}, ${(maxTick / ppq).toFixed(1)} beats, tempos ${tempos.join('/')}`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) && process.argv[2]) {
  for (const f of process.argv.slice(2)) console.log(summary(f));
}
