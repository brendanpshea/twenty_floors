import { describe, expect, it } from 'vitest';
import { CAL } from './calibration';
import { combatRoot, duckEnvelope, duckSpec, estimateKey, MIX, musicLevels, PROMINENT, prominentCount, SFX_DUCK, STING_CUT_FADE } from './mix';
import { RECIPES } from './recipes';
import { SFX_IDS, type SfxId } from './types';
import { MusicDirector, type DirectorBackend } from './music/director';
import { mulberry32 } from './helpers';

describe('music levels: one prominent source at a time', () => {
  const bools = [false, true];
  it('never two sources above the prominence line, for every combination', () => {
    for (const piece of bools)
      for (const combat of bools)
        for (const sting of bools) {
          const l = musicLevels({ piece, combat, sting });
          expect(prominentCount(l), JSON.stringify({ piece, combat, sting })).toBeLessThanOrEqual(1);
        }
  });
  it('a fight turns the floor piece into a quiet underlay and brings the combat layer up', () => {
    const l = musicLevels({ piece: true, combat: true, sting: false });
    expect(l.piece).toBeLessThan(0.2);
    expect(l.piece).toBeGreaterThan(0);
    expect(l.combat).toBeGreaterThan(PROMINENT);
    expect(MIX.pieceUnderCombat).toBeLessThanOrEqual(0.2);
  });
  it('after the fight the piece is back at full level and the layer is gone', () => {
    expect(musicLevels({ piece: true, combat: false, sting: false })).toEqual({ piece: 1, combat: 0, sting: 0 });
  });
  it('a sting silences everything else', () => {
    expect(musicLevels({ piece: true, combat: true, sting: true })).toEqual({ piece: 0, combat: 0, sting: 1 });
  });
});

describe('director overlap rules', () => {
  class Rec implements DirectorBackend {
    log: string[] = [];
    startPiece(id: string, fade: number) { this.log.push(`start:${id}:${fade}`); }
    stopPiece(fade: number) { this.log.push(`stopPiece:${fade}`); }
    duckPiece(g: number) { this.log.push(`duck:${g}`); }
    startCombat() { this.log.push('combat+'); }
    stopCombat(fade: number) { this.log.push(`combat-:${fade}`); }
    sting(k: 'victory' | 'defeat') { this.log.push(`sting:${k}`); }
  }
  it('a sting takes the old music out quickly, so the two do not overlap audibly', () => {
    const be = new Rec();
    const d = new MusicDirector(be, () => ['a'], mulberry32(1));
    d.setEnabled(true, 0);
    d.update(100);
    d.setCombat(true, 101);
    be.log.length = 0;
    d.setMoment('victory', 110);
    expect(be.log).toEqual([`stopPiece:${STING_CUT_FADE}`, `combat-:${STING_CUT_FADE}`, 'sting:victory']);
    expect(STING_CUT_FADE).toBeLessThanOrEqual(0.5);
  });
  it('no new floor piece starts while a fight is on', () => {
    const be = new Rec();
    const d = new MusicDirector(be, () => ['a', 'b'], mulberry32(2));
    d.setEnabled(true, 0);
    d.setCombat(true, 1);
    be.log.length = 0;
    d.update(500);
    expect(be.log.filter((l) => l.startsWith('start:'))).toEqual([]);
  });
});

describe('sfx ducking of the music', () => {
  it('heavy hits duck 4-6 dB, lighter ones less, nothing ducks harder than 6 dB', () => {
    for (const [id, d] of Object.entries(SFX_DUCK)) {
      const db = -20 * Math.log10(d!.gain);
      expect(db, id).toBeGreaterThanOrEqual(3 - 1e-9);
      expect(db, id).toBeLessThanOrEqual(6 + 1e-9);
      expect(d!.hold + d!.release, id).toBeGreaterThanOrEqual(0.3);
      expect(d!.hold + d!.release, id).toBeLessThanOrEqual(1.1);
    }
    expect(-20 * Math.log10(duckSpec('crit')!.gain)).toBeGreaterThanOrEqual(4);
    expect(-20 * Math.log10(duckSpec('deathMonster')!.gain)).toBeGreaterThanOrEqual(4);
  });
  it('ui, steps and ambient cues never duck the music', () => {
    for (const id of ['uiClick', 'uiHover', 'step', 'stepWater', 'swing', 'miss', 'diceRoll', 'turnStart', 'coins'] as SfxId[]) expect(duckSpec(id), id).toBeNull();
  });
  it('every important (prio 2) effect ducks', () => {
    for (const id of SFX_IDS) if (RECIPES[id].prio >= 2 && id !== 'victory' && id !== 'defeat') expect(duckSpec(id), id).not.toBeNull();
  });
  it('the envelope is a fast attack and a slower release', () => {
    const e = duckEnvelope(duckSpec('crit')!);
    expect(e.attack).toBeLessThan(0.03);
    expect(e.release).toBeGreaterThan(e.attack);
  });
});

describe('key estimate and combat root', () => {
  const chord = (pcs: number[], base = 60) => pcs.map((pc) => ({ midi: base + pc, dur: 1 }));
  it('finds A minor and C major', () => {
    const aMinor = [...chord([9, 0, 4], 48), ...chord([9], 36), ...chord([9, 0, 4], 72), ...chord([2, 5, 9]), ...chord([4, 8, 11]), ...chord([9, 0, 4])];
    expect(estimateKey(aMinor)).toEqual({ tonic: 9, minor: true });
    const cMajor = [...chord([0, 4, 7]), ...chord([0], 36), ...chord([5, 9, 0]), ...chord([7, 11, 2]), ...chord([0, 4, 7])];
    expect(estimateKey(cMajor)).toEqual({ tonic: 0, minor: false });
  });
  it('ignores drums and handles empty input', () => {
    expect(estimateKey([{ midi: 36, dur: 1, drum: true }])).toBeNull();
    expect(estimateKey([])).toBeNull();
  });
  it('the combat root is the tonic (minor) or the relative minor (major), in C2..B2', () => {
    expect(combatRoot({ tonic: 9, minor: true })).toBe(45);
    expect(combatRoot({ tonic: 0, minor: false })).toBe(45); // C major -> A minor
    expect(combatRoot({ tonic: 2, minor: true })).toBe(38);
    expect(combatRoot(null)).toBe(38);
    for (let t = 0; t < 12; t++) for (const minor of [true, false]) {
      const r = combatRoot({ tonic: t, minor });
      expect(r).toBeGreaterThanOrEqual(36);
      expect(r).toBeLessThanOrEqual(47);
    }
  });
});

describe('sfx normalisation table', () => {
  const group = (ids: SfxId[]) => ids.map((id) => RECIPES[id].peakDb);
  it('has a calibration entry for every effect, all finite and in a sane range', () => {
    for (const id of SFX_IDS) {
      const c = CAL[id];
      expect(c, id).toBeDefined();
      expect(Number.isFinite(c!), id).toBe(true);
      expect(c!, id).toBeGreaterThan(0.05);
      expect(c!, id).toBeLessThan(4);
    }
    expect(Object.keys(CAL).sort()).toEqual([...SFX_IDS].sort());
  });
  it('peak targets are ordered by role: UI and movement under combat feedback under fanfares', () => {
    const ui = Math.max(...group(['uiClick', 'uiHover', 'uiConfirm', 'uiCancel', 'uiError']));
    const move = Math.max(...group(['step', 'stepWater']));
    const hits = group(['hitBlade', 'hitBlunt', 'hitPierce', 'hurtHero', 'hurtMonster', 'bite', 'claw', 'arrowHit']);
    const big = group(['crit', 'deathMonster', 'deathHero', 'victory', 'levelUp']);
    expect(ui).toBeLessThanOrEqual(-19);
    expect(move).toBeLessThanOrEqual(-24);
    for (const h of hits) expect(h).toBeGreaterThan(ui + 3);
    for (const b of big) expect(b).toBeGreaterThanOrEqual(Math.max(...hits));
    for (const id of SFX_IDS) expect(RECIPES[id].peakDb, id).toBeLessThanOrEqual(-6);
  });
  it('combat feedback (prio 2) is at least 6 dB hotter than ambient footsteps and swings', () => {
    const quiet = Math.max(RECIPES.step.peakDb, RECIPES.swing.peakDb, RECIPES.miss.peakDb);
    for (const id of SFX_IDS) if (RECIPES[id].prio >= 2) expect(RECIPES[id].peakDb, id).toBeGreaterThanOrEqual(quiet + 6);
  });
});
