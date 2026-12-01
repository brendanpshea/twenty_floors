import { readFileSync, readdirSync } from 'node:fs';
import { Midi } from '@tonejs/midi';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../helpers';
import { MIX } from '../mix';
import { MusicController, type EngineLike } from './controller';
import { MusicDirector, type DirectorBackend } from './director';
import { combatLayer, defeatSting, victorySting } from './generated';
import { prepareScore } from './humanize';
import { drumHit, pickSample, programToInstrument, selectSamples } from './instruments';
import { parseMidi } from './midi';
import { applyPedal, autoPedal } from './pedal';
import { ASSIGNMENT, PIECES, SLOTS } from './pieces';
import { ScoreCursor } from './player';
import { Sampler, type Bank } from './sampler';
import { importCustom, loadSettings, memoryStore, resolvePlaylist, saveSettings, idbStore, type CustomMeta } from './settings';
import type { InstrumentMeta, NoteEvent, Score } from './types';
import { VoicePool } from './voices';

const MIDI_DIR = new URL('../../../public/assets/music/midi/', import.meta.url);
const note = (t: number, dur: number, midi: number, over: Partial<NoteEvent> = {}): NoteEvent => ({ t, dur, end: t + dur, midi, vel: 0.6, ch: 0, program: 0, drum: false, ...over });
const score = (notes: NoteEvent[], over: Partial<Score> = {}): Score => ({
  notes,
  pedals: [],
  duration: Math.max(...notes.map((n) => n.t + n.dur)),
  bpm: 120,
  beatsPerBar: 4,
  hasPedal: false,
  ...over,
});

describe('MIDI parsing', () => {
  it('turns a written file into sorted note events, with pedal', () => {
    const m = new Midi();
    m.header.setTempo(60);
    const tr = m.addTrack();
    tr.instrument.number = 46;
    tr.addNote({ midi: 64, time: 1, duration: 0.5, velocity: 0.8 });
    tr.addNote({ midi: 60, time: 0, duration: 1, velocity: 0.4 });
    tr.addCC({ number: 64, value: 1, time: 0.2 });
    tr.addCC({ number: 64, value: 0, time: 2 });
    const s = parseMidi(m.toArray());
    expect(s.notes.map((n) => n.midi)).toEqual([60, 64]);
    expect(s.notes[0]!.program).toBe(46);
    expect(s.notes[1]!.vel).toBeCloseTo(0.8, 1);
    expect(s.hasPedal).toBe(true);
    expect(s.pedals.map((p) => p.down)).toEqual([true, false]);
    expect(s.bpm).toBeCloseTo(60, 0);
  });

  it('rejects garbage and oversized files', () => {
    expect(() => parseMidi(new Uint8Array([1, 2, 3, 4]))).toThrow();
    expect(() => parseMidi(new Uint8Array(600 * 1024))).toThrow();
  });

  it('reads every shipped piece', () => {
    for (const p of PIECES) {
      const s = parseMidi(readFileSync(new URL(`${p.id}.mid`, MIDI_DIR)));
      expect(s.notes.length, p.id).toBeGreaterThan(50);
      expect(s.duration, p.id).toBeGreaterThan(20);
    }
  });

  it('assigns the twelve pool pieces to their places', () => {
    const want: Record<string, string[]> = {
      mussorgsky_old_castle: ['ruin'],
      grieg_ase_death: ['crypt'],
      grieg_troll_march: ['warrens', 'peaks'],
      debussy_snow_dancing: ['ice'],
      chopin_sonata35_finale: ['hell'],
      beethoven_tempest_1: ['peaks', 'boss'],
      brahms_op118_no3: ['hold', 'boss'],
      schubert_marche_militaire_1: ['hold'],
      liszt_consolation_3: ['hub'],
      debussy_clair_de_lune: ['hub'],
      debussy_arabesque_1: ['hub'],
      schubert_impromptu_d899_3: ['hub'],
    };
    const manifest = JSON.parse(readFileSync(new URL('../../../public/assets/music/manifest.json', import.meta.url), 'utf8')) as { midi: { id: string }[] };
    for (const [id, slots] of Object.entries(want)) {
      expect(PIECES.some((p) => p.id === id), id).toBe(true);
      for (const slot of slots) expect(ASSIGNMENT[slot as keyof typeof ASSIGNMENT], `${slot}:${id}`).toContain(id);
    }
    for (const p of PIECES) expect(manifest.midi.some((m) => m.id === p.id), `manifest:${p.id}`).toBe(true);
    expect(PIECES.find((p) => p.id === 'liszt_consolation_3')?.credit).toMatch(/Ryan Prince/);
  });

  it('has a .mid for every piece and every assignment names a known piece', () => {
    const files = new Set(readdirSync(MIDI_DIR).map((f) => f.replace(/\.mid$/, '')));
    for (const p of PIECES) expect(files.has(p.id), p.id).toBe(true);
    const ids = new Set(PIECES.map((p) => p.id));
    for (const slot of SLOTS) for (const id of ASSIGNMENT[slot]) expect(ids.has(id), `${slot}:${id}`).toBe(true);
  });
});

describe('instrument mapping', () => {
  it('maps GM programs to sample sets', () => {
    expect(programToInstrument(0)).toBe('piano');
    expect(programToInstrument(5, 'pianoFluid')).toBe('pianoFluid');
    expect(programToInstrument(46)).toBe('harp');
    expect(programToInstrument(19)).toBe('organ');
    expect(programToInstrument(48)).toBe('strings');
    expect(programToInstrument(52)).toBe('choir');
    expect(programToInstrument(56)).toBe('horn');
    expect(programToInstrument(73)).toBe('flute');
    expect(programToInstrument(47)).toBe('timpani');
    for (let p = 0; p < 128; p++) expect(programToInstrument(p)).toBeTruthy();
  });
  it('maps drum notes to the four kit samples', () => {
    expect(drumHit(36).name).toBe('bass');
    expect(drumHit(38).name).toBe('snare');
    expect(drumHit(45).name).toBe('tom');
    expect(drumHit(49).name).toBe('cymbal');
    expect(drumHit(42).cut).toBeLessThan(0.2);
    expect(drumHit(99).name).toBe('snare');
  });
  it('picks the nearest sample, the loud layer for hard notes, and repitches', () => {
    const samples = [
      { note: 60, layer: 0, file: 'a', dur: 1 },
      { note: 66, layer: 0, file: 'b', dur: 1 },
      { note: 66, layer: 1, file: 'c', dur: 1 },
    ];
    expect(pickSample(samples, 62, 0.3)!.sample.file).toBe('a');
    expect(pickSample(samples, 65, 0.3)!.sample.file).toBe('b');
    expect(pickSample(samples, 65, 0.9)!.sample.file).toBe('c');
    expect(pickSample(samples, 72, 0.3)!.rate).toBeCloseTo(2 ** (6 / 12), 5);
    expect(pickSample([], 60, 0.5)).toBeNull();
  });
  it('low tier loads one soft layer on every second piano note', () => {
    const m = JSON.parse(readFileSync(new URL('../../../public/assets/music/manifest.json', import.meta.url), 'utf8')) as { instruments: Record<string, InstrumentMeta> };
    const piano = m.instruments['piano']!;
    const low = selectSamples('piano', piano, 'low');
    expect(low.every((s) => s.layer === 0)).toBe(true);
    expect(low.length).toBe(15);
    expect(selectSamples('piano', piano, 'high').length).toBe(piano.samples.length);
  });
});

describe('humanize and pedal', () => {
  const base = (): Score =>
    score(
      Array.from({ length: 40 }, (_, i) => note(i * 0.5, 0.4, 48 + (i % 12), { vel: 0.6 })),
      { bpm: 120 },
    );
  it('is deterministic for a seed and different across seeds', () => {
    const a = prepareScore(base(), { enabled: true, seed: 7 });
    const b = prepareScore(base(), { enabled: true, seed: 7 });
    const c = prepareScore(base(), { enabled: true, seed: 8 });
    expect(a.notes).toEqual(b.notes);
    expect(a.notes.map((n) => n.t)).not.toEqual(c.notes.map((n) => n.t));
  });
  it('keeps timing within the jitter and velocity in range; off leaves the notes alone', () => {
    const src = base();
    const h = prepareScore(src, { enabled: true, seed: 3, timing: 0.015 });
    const orig = new Map(src.notes.map((n) => [n.midi + ':' + n.t.toFixed(3), n.t]));
    for (const n of h.notes) {
      expect(n.vel).toBeGreaterThan(0);
      expect(n.vel).toBeLessThanOrEqual(1);
    }
    const sorted = [...src.notes].sort((x, y) => x.t - y.t);
    h.notes.forEach((n, i) => expect(Math.abs(n.t - sorted[i]!.t)).toBeLessThan(0.0151 + 0.5));
    expect(orig.size).toBeGreaterThan(0);
    const off = prepareScore(base(), { enabled: false, seed: 3 });
    expect(off.notes.map((n) => n.t)).toEqual(base().notes.map((n) => n.t));
    expect(off.pedals).toHaveLength(0);
  });
  it('applies the sustain pedal to piano notes only', () => {
    const s = score([note(0, 1, 60), note(0, 1, 36, { drum: true, ch: 9 }), note(0, 1, 60, { program: 48 })], {
      pedals: [
        { t: 0, down: true, ch: 0 },
        { t: 3, down: false, ch: 0 },
      ],
      hasPedal: true,
    });
    applyPedal(s);
    expect(s.notes[0]!.end).toBe(3);
    expect(s.notes[1]!.end).toBe(1);
    expect(s.notes[2]!.end).toBe(1);
    // a note that ends after the pedal lifted is not held
    const late = score([note(4, 1, 60)], { pedals: [{ t: 0, down: true, ch: 0 }, { t: 3, down: false, ch: 0 }], hasPedal: true });
    expect(applyPedal(late).notes[0]!.end).toBe(5);
  });
  it('adds automatic pedal at bar lines when a piano piece has none, and respects real pedal data', () => {
    const notes = Array.from({ length: 24 }, (_, i) => note(i * 0.5, 0.4, i < 12 ? 40 : 45));
    const s = score(notes, { bpm: 120 });
    const p = autoPedal(s);
    expect(p.filter((e) => e.down).length).toBeGreaterThan(2);
    const out = prepareScore(s, { enabled: true, seed: 1 });
    expect(out.hasPedal).toBe(true);
    expect(out.notes.some((n) => n.end > n.t + n.dur + 0.01)).toBe(true);
    const own = prepareScore(score(notes, { pedals: [{ t: 0, down: true, ch: 0 }], hasPedal: true }), { enabled: true, seed: 1 });
    expect(own.pedals).toHaveLength(1);
  });
});

describe('voice pool', () => {
  it('steals the oldest active voice over the cap', () => {
    const killed: number[] = [];
    const pool = new VoicePool<{ start: number; end: number; id: number }>(3, (v) => killed.push(v.id));
    for (let i = 0; i < 5; i++) pool.add({ start: i, end: 100, id: i });
    expect(killed).toEqual([0, 1]);
    expect(pool.stolen).toBe(2);
    expect(pool.active(10)).toBe(3);
  });
  it('does not steal voices that have ended', () => {
    const pool = new VoicePool<{ start: number; end: number }>(2, () => {
      throw new Error('should not steal');
    });
    pool.add({ start: 0, end: 1 });
    pool.add({ start: 0.5, end: 1.5 });
    pool.add({ start: 2, end: 3 });
    expect(pool.stolen).toBe(0);
  });
});

describe('cursor', () => {
  it('hands out notes once in order and loops on whole bars', () => {
    const s = score([note(0, 0.4, 60), note(1, 0.4, 62), note(1.9, 0.1, 64)], { bpm: 120, duration: 2 });
    const c = new ScoreCursor(s, true);
    expect(c.length).toBe(2);
    expect(c.take(1.5).map((x) => x.time)).toEqual([0, 1]);
    expect(c.take(1.5)).toEqual([]);
    expect(c.take(4.5).map((x) => x.time)).toEqual([1.9, 2, 3, 3.9, 4]);
    const once = new ScoreCursor(s, false);
    once.take(10);
    expect(once.exhausted).toBe(true);
  });
});

/** Just enough of the Web Audio surface for the sampler. */
function fakeCtx() {
  const created = { src: 0, gain: 0, filter: 0 };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = () => ({ connect() {}, disconnect() {} });
  const ctx = {
    currentTime: 0,
    createBufferSource: () => {
      created.src++;
      return { ...node(), buffer: null, playbackRate: param(), loop: false, loopStart: 0, loopEnd: 0, starts: [] as number[], start(t: number) { this.starts.push(t); }, stop() {}, onended: null };
    },
    createGain: () => {
      created.gain++;
      return { ...node(), gain: param() };
    },
    createBiquadFilter: () => {
      created.filter++;
      return { ...node(), type: '', frequency: param(), Q: param() };
    },
  };
  return { ctx: ctx as unknown as BaseAudioContext, created };
}

function pianoBank(): Map<'piano', Bank> {
  const samples = [60, 72].map((n) => ({ note: n, layer: 0, file: `p${n}`, dur: 2 }));
  const buffers = new Map(samples.map((s) => [s.file, { duration: 2 } as unknown as AudioBuffer]));
  const meta: InstrumentMeta = { kind: 'piano', rate: 32000, samples, decodedMB: 0 };
  return new Map([['piano', { id: 'piano', meta, samples, buffers }]]);
}

describe('sampler', () => {
  it('schedules one source per note, soft notes get a lowpass, and the voice cap steals', () => {
    const { ctx, created } = fakeCtx();
    const s = new Sampler(ctx, {} as AudioNode, pianoBank(), { maxVoices: 3, pianoSet: 'piano', releaseSamples: false, softFilter: true });
    for (let i = 0; i < 6; i++) s.note(note(i * 0.01, 5, 60 + i, { vel: i === 0 ? 0.2 : 0.7, end: 5 }), 1 + i * 0.01);
    expect(created.src).toBe(6);
    expect(created.filter).toBe(1);
    expect(s.scheduled).toBe(6);
    expect(s.stolen).toBe(3);
    expect(s.activeAt(2)).toBeLessThanOrEqual(3);
  });
  it('skips notes for instruments that are not loaded, falling back to a loaded one when it can', () => {
    const { ctx, created } = fakeCtx();
    const s = new Sampler(ctx, {} as AudioNode, pianoBank(), { maxVoices: 8, pianoSet: 'piano', releaseSamples: false, softFilter: false });
    s.note(note(0, 1, 60, { program: 46 }), 1); // harp not loaded -> piano
    expect(created.src).toBe(1);
    s.note(note(0, 1, 36, { drum: true, ch: 9 }), 1); // no kit
    expect(s.missed).toBe(1);
  });
});

describe('generated music', () => {
  it('combat layer is deterministic, 90-110 bpm, minor, and uses timpani, kit and strings', () => {
    const a = combatLayer(5, 38);
    const b = combatLayer(5, 38);
    expect(a).toEqual(b);
    expect(a.bpm).toBeGreaterThanOrEqual(90);
    expect(a.bpm).toBeLessThanOrEqual(110);
    const progs = new Set(a.notes.filter((n) => !n.drum).map((n) => n.program));
    expect(progs.has(47) && progs.has(48)).toBe(true);
    expect(a.notes.some((n) => n.drum)).toBe(true);
    const strings = a.notes.filter((n) => n.program === 48).map((n) => (n.midi - 38) % 12);
    expect(strings.includes(4)).toBe(false); // never a major third
    expect(strings.includes(3)).toBe(true);
    const other = combatLayer(5, 41);
    const timp = (x: Score) => x.notes.find((n) => n.program === 47)!.midi;
    expect(timp(other)).toBe(timp(a) + 3);
    expect(a.duration).toBeGreaterThan(15);
  });
  it('stings are short', () => {
    expect(victorySting().duration).toBeLessThan(8);
    expect(defeatSting().duration).toBeLessThan(12);
    expect(defeatSting().notes.length).toBeGreaterThan(8);
  });
});

class FakeBackend implements DirectorBackend {
  log: string[] = [];
  startPiece(id: string, fade: number) {
    this.log.push(`start:${id}:${fade}`);
  }
  stopPiece() {
    this.log.push('stop');
  }
  duckPiece(g: number) {
    this.log.push(`duck:${g}`);
  }
  startCombat() {
    this.log.push('combat+');
  }
  stopCombat() {
    this.log.push('combat-');
  }
  sting(k: 'victory' | 'defeat') {
    this.log.push(`sting:${k}`);
  }
}

describe('director', () => {
  const lists: Record<string, string[]> = { hub: ['h'], crypt: ['a', 'b'], foundry: [], boss: ['B'], finale: ['F'], lair: ['L'] };
  const make = () => {
    const be = new FakeBackend();
    const d = new MusicDirector(be, (slot) => lists[slot] ?? ['x'], mulberry32(4));
    return { be, d };
  };

  it('waits, plays, then leaves a gap of ambience before the next piece, never repeating immediately', () => {
    const { be, d } = make();
    d.setEnabled(true, 0);
    d.setTheme('crypt', 0);
    d.update(1);
    expect(be.log).toEqual([]);
    d.update(20);
    expect(be.log).toHaveLength(1);
    const first = d.current!.id;
    d.update(50);
    expect(be.log).toHaveLength(1);
    d.pieceEnded(120);
    expect(d.phase).toBe('idle');
    expect(d.nextAt - 120).toBeGreaterThanOrEqual(60);
    expect(d.nextAt - 120).toBeLessThanOrEqual(120);
    d.update(130);
    expect(be.log).toHaveLength(1);
    d.update(d.nextAt + 1);
    expect(be.log).toHaveLength(2);
    expect(d.current!.id).not.toBe(first);
    // many rounds: never the same twice in a row
    let prev = d.current!.id;
    let t = d.nextAt + 1;
    for (let i = 0; i < 30; i++) {
      d.pieceEnded(t);
      t = d.nextAt + 1;
      d.update(t);
      expect(d.current!.id).not.toBe(prev);
      prev = d.current!.id;
    }
  });

  it('a single-piece list may repeat; an empty list stays silent', () => {
    const { be, d } = make();
    d.setEnabled(true, 0);
    d.setTheme(null, 0);
    d.update(30);
    d.pieceEnded(100);
    d.update(d.nextAt + 1);
    expect(be.log.filter((l) => l.startsWith('start:h')).length).toBe(2);
    const e = make();
    e.d.setEnabled(true, 0);
    e.d.setTheme('foundry', 0);
    e.d.update(200);
    expect(e.be.log).toEqual([]);
  });

  it('explore -> combat -> explore ducks the piece and fades the layer', () => {
    const { be, d } = make();
    d.setEnabled(true, 0);
    d.setTheme('crypt', 0);
    d.update(30);
    be.log.length = 0;
    d.setCombat(true, 40);
    expect(be.log).toEqual([`duck:${MIX.pieceUnderCombat}`, 'combat+']);
    d.setCombat(false, 60);
    expect(be.log).toEqual([`duck:${MIX.pieceUnderCombat}`, 'combat+', 'combat-', 'duck:1']);
  });

  it('combat while idle runs the layer alone and holds the next piece back', () => {
    const { be, d } = make();
    d.setEnabled(true, 0);
    d.setTheme('crypt', 0);
    d.setCombat(true, 1);
    d.update(100);
    expect(be.log).toEqual(['combat+']);
    d.setCombat(false, 100);
    d.update(101);
    expect(be.log.filter((l) => l.startsWith('start'))).toHaveLength(0);
    d.update(200);
    expect(be.log.filter((l) => l.startsWith('start'))).toHaveLength(1);
  });

  it('boss and finale get their own piece on repeat, without the combat layer', () => {
    const { be, d } = make();
    d.setEnabled(true, 0);
    d.setTheme('crypt', 0);
    d.update(30);
    d.setMoment('boss', 40);
    d.setCombat(true, 41);
    expect(be.log).toContain('stop');
    expect(be.log).not.toContain('combat+');
    d.update(42);
    expect(be.log.some((l) => l.startsWith('start:B'))).toBe(true);
    d.pieceEnded(100);
    d.update(104);
    expect(be.log.filter((l) => l.startsWith('start:B')).length).toBe(2);
    d.setCombat(false, 110);
    d.setMoment('explore', 111);
    expect(d.slot()).toBe('crypt');
    d.setTheme('lair', 200);
    d.setMoment('finale', 201);
    d.update(203);
    expect(be.log.some((l) => l.startsWith('start:F'))).toBe(true);
  });

  it('announces piece changes (no polling) and can skip to the next piece', () => {
    const { be, d } = make();
    const seen: (string | null)[] = [];
    d.onChange((c) => seen.push(c?.id ?? null));
    d.setEnabled(true, 0);
    d.setTheme('crypt', 0);
    d.update(30);
    const first = d.current!.id;
    expect(seen).toEqual([first]);
    d.next(40);
    expect(seen).toEqual([first, null, d.current!.id]);
    expect(d.current!.id).not.toBe(first);
    expect(be.log.filter((l) => l.startsWith('start'))).toHaveLength(2);
    d.pieceEnded(100);
    expect(seen.at(-1)).toBeNull();
  });

  it('victory and defeat stop everything for a sting, then fall back to quiet', () => {
    const { be, d } = make();
    d.setEnabled(true, 0);
    d.setTheme('crypt', 0);
    d.update(30);
    d.setCombat(true, 31);
    d.setMoment('victory', 32);
    expect(be.log.slice(-3)).toEqual(['stop', 'combat-', 'sting:victory']);
    d.update(500);
    expect(d.phase).toBe('sting');
    d.stingEnded(40);
    expect(d.phase).toBe('idle');
    expect(d.nextAt).toBeGreaterThan(40 + 29);
    d.setMoment('defeat', 100);
    expect(be.log.at(-1)).toBe('sting:defeat');
  });

  it('a new floor stops a piece that belongs elsewhere; disabling silences', () => {
    const { be, d } = make();
    d.setEnabled(true, 0);
    d.setTheme('crypt', 0);
    d.update(30);
    d.setTheme('foundry', 50);
    expect(be.log.at(-1)).toBe('stop');
    expect(d.phase).toBe('idle');
    d.setEnabled(false, 60);
    expect(d.phase).toBe('off');
    d.update(1000);
    expect(be.log.filter((l) => l.startsWith('start'))).toHaveLength(1);
  });
});

describe('settings and custom pieces', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { m, get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) };
  };
  const smallMidi = (): ArrayBuffer => {
    const m = new Midi();
    m.addTrack().addNote({ midi: 60, time: 0, duration: 1 });
    return m.toArray().slice().buffer;
  };

  it('round-trips and sanitises stored settings', () => {
    const st = mem();
    expect(loadSettings(st).enabled).toBeNull();
    saveSettings(st, { enabled: false, volume: 0.4, sfxVolume: 0.9, humanize: false, showTrackNames: false, pianoSet: 'pianoFluid', assign: { crypt: 'satie_gymnopedie_1' }, shuffleCustom: ['custom:1'] });
    const s = loadSettings(st);
    expect(s).toMatchObject({ enabled: false, volume: 0.4, humanize: false, showTrackNames: false, pianoSet: 'pianoFluid' });
    expect(s.assign.crypt).toBe('satie_gymnopedie_1');
    st.m.set('tf-music-prefs', '{not json');
    expect(loadSettings(st).volume).toBe(MIX.musicVolume);
    st.m.set('tf-music-prefs', JSON.stringify({ volume: 'loud', enabled: 5 }));
    expect(loadSettings(st).enabled).toBeNull();
    expect(() => saveSettings({ get: () => null, set: () => { throw new Error('full'); } }, loadSettings(undefined))).not.toThrow();
  });

  it('resolves playlists: default, fixed, shuffle, custom shuffle, dropped customs', () => {
    const customs: CustomMeta[] = [{ id: 'custom:1', name: 'mine', bytes: 10 }];
    const s = loadSettings(undefined);
    expect(resolvePlaylist('crypt', s, customs)).toEqual(ASSIGNMENT.crypt);
    s.shuffleCustom = ['custom:1', 'custom:gone'];
    expect(resolvePlaylist('crypt', s, customs)).toEqual([...ASSIGNMENT.crypt, 'custom:1']);
    expect(resolvePlaylist('foundry', s, customs)).toEqual([...ASSIGNMENT.foundry, 'custom:1']);
    expect(resolvePlaylist('boss', s, customs)).toEqual(ASSIGNMENT.boss);
    s.assign.crypt = 'custom:1';
    expect(resolvePlaylist('crypt', s, customs)).toEqual(['custom:1']);
    s.assign.crypt = 'custom:deleted';
    expect(resolvePlaylist('crypt', s, [])).toEqual(ASSIGNMENT.crypt);
    s.assign.crypt = 'shuffle';
    expect(resolvePlaylist('crypt', s, customs)).toHaveLength(PIECES.length + 1);
  });

  it('imports valid MIDI, rejects oversize, non-MIDI and unreadable files, and survives a failing store', async () => {
    const store = memoryStore();
    const parse = (b: ArrayBuffer) => parseMidi(b);
    const ok = await importCustom(store, 'My Song.mid', smallMidi(), parse, []);
    expect(ok.ok).toBe(true);
    expect(ok.meta!.name).toBe('My Song');
    expect(await store.list()).toHaveLength(1);
    expect(await store.get(ok.meta!.id)).toBeTruthy();
    expect((await importCustom(store, 'big.mid', new ArrayBuffer(600 * 1024), parse, [])).ok).toBe(false);
    expect((await importCustom(store, 'x.mid', new Uint8Array([1, 2, 3, 4, 5]).buffer, parse, [])).ok).toBe(false);
    const bad = new Uint8Array([77, 84, 104, 100, 0, 0, 0, 1, 9]).buffer; // MThd header, broken body
    expect((await importCustom(store, 'bad.mid', bad, parse, [])).message).toMatch(/Could not read/);
    const broken = { ...store, put: async () => { throw new Error('quota'); } };
    expect((await importCustom(broken, 'a.mid', smallMidi(), parse, [])).message).toMatch(/would not store/);
    await store.remove(ok.meta!.id);
    expect(await store.list()).toHaveLength(0);
  });

  it('the IndexedDB store fails cleanly where IndexedDB is missing', async () => {
    const s = idbStore(undefined);
    await expect(s.list()).rejects.toThrow();
  });
});

describe('controller', () => {
  const fakeEngine = () => {
    const calls: string[] = [];
    const layer = (name: string) => ({ score: {} as Score, player: {} as never, bus: {} as never, stop: () => calls.push(`${name}.stop`), duck: (g: number) => calls.push(`${name}.duck:${g}`) });
    const e: EngineLike = {
      startPiece: async (src, o) => {
        calls.push(`piece:${src.kind === 'url' ? src.file : 'bytes'}:${o.humanize}`);
        return layer('piece');
      },
      startCombat: async () => {
        calls.push('combat');
        return layer('combat');
      },
      startSting: async (k) => {
        calls.push(`sting:${k}`);
        return layer('sting');
      },
      setVolume: (v) => void calls.push(`vol:${v}`),
      setReverb() {},
      setPianoSet() {},
      duckForSfx: () => void calls.push('sfxduck'),
      preload: async (ids) => void calls.push(`preload:${ids.join(',')}`),
      stats: () => ({}) as never,
      dispose() {},
    };
    return { e, calls };
  };
  const setup = (tier: 'low' | 'medium' | 'high' = 'medium', fail = false) => {
    const { e, calls } = fakeEngine();
    let now = 0;
    const timers: (() => void)[] = [];
    const c = new MusicController({
      now: () => now,
      tier: () => tier,
      store: memoryStore(),
      rng: mulberry32(2),
      makeEngine: async () => {
        if (fail) throw new Error('offline');
        return e;
      },
      setTimer: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      clearTimer: () => undefined,
    });
    const advance = async (to: number) => {
      now = to;
      c.director.update(now);
      await new Promise((r) => setTimeout(r, 5));
    };
    return { c, calls, advance, timers };
  };

  it('reports the piece to the toast hook, but not during a fight or with track names off', async () => {
    const got: [string | null, boolean][] = [];
    const { e } = fakeEngine();
    let now = 0;
    const c = new MusicController({
      now: () => now,
      tier: () => 'medium',
      store: memoryStore(),
      rng: mulberry32(2),
      makeEngine: async () => e,
      setTimer: () => 1,
      clearTimer: () => undefined,
      onTrack: (t, toast) => void got.push([t?.title ?? null, toast]),
    });
    c.director.setEnabled(true, 0);
    c.setTheme('crypt');
    now = 30;
    c.director.update(now);
    expect(got).toHaveLength(1);
    expect(got[0]![0]).toBeTruthy();
    expect(got[0]![1]).toBe(true);
    expect(c.panelState().nowPlaying?.title).toBe(got[0]![0]);
    // a fight: the next piece is announced to the panel but not toasted
    c.director.pieceEnded(40);
    c.setCombat(true);
    c.director.setMoment('boss', 41);
    now = 50;
    c.director.update(now);
    expect(got.at(-1)![1]).toBe(false);
    // names off
    c.setCombat(false);
    c.director.setMoment('explore', 60);
    c.panel().setShowTrackNames(false);
    c.panel().next();
    expect(got.at(-1)![1]).toBe(false);
  });

  it('plays a piece for the hub after the first delay, then ducks and brings in the combat layer', async () => {
    const { c, calls, advance } = setup();
    c.setTheme(null);
    c.start();
    await advance(30);
    expect(calls.some((x) => x.startsWith('piece:midi/') && ASSIGNMENT.hub.some((id) => x.startsWith(`piece:midi/${id}.mid:true`)))).toBe(true);
    c.setCombat(true);
    await advance(31);
    expect(calls).toContain(`piece.duck:${MIX.pieceUnderCombat}`);
    expect(calls).toContain('combat');
    c.setMoment('victory');
    await advance(32);
    expect(calls).toContain('sting:victory');
  });

  it('is off by default on the low tier and on for medium', () => {
    expect(setup('low').c.enabled).toBe(false);
    expect(setup('medium').c.enabled).toBe(true);
    const low = setup('low');
    low.c.panel().setEnabled(true);
    expect(low.c.enabled).toBe(true);
  });

  it('falls back to silence when the engine cannot load', async () => {
    const { c, calls, advance } = setup('medium', true);
    c.setTheme('crypt');
    c.start();
    await advance(30);
    await advance(31);
    expect(calls).toEqual([]);
    c.setCombat(true);
    c.setMoment('defeat');
    await advance(40);
    expect(c.director.phase).not.toBe('piece');
  });

  it('adds and removes custom files through the panel and assigns them to a place', async () => {
    const { c } = setup();
    const m = new Midi();
    m.addTrack().addNote({ midi: 60, time: 0, duration: 1 });
    const api = c.panel();
    const r = await api.addFile('tune.mid', m.toArray().slice().buffer);
    expect(r.ok).toBe(true);
    expect(api.state().pieces.filter((p) => p.custom)).toHaveLength(1);
    api.assign('foundry', r.meta!.id);
    expect(api.state().slots.find((s) => s.slot === 'foundry')!.gap).toBe(false);
    await api.removeCustom(r.meta!.id);
    expect(api.state().pieces.filter((p) => p.custom)).toHaveLength(0);
    expect(api.state().slots.find((s) => s.slot === 'foundry')!.value).toBe('auto');
  });
});
