import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AssetManifest, MonsterDef } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { PORTRAIT_COLORS } from '../data/portraitColors';
import { MONSTER_CELLS } from '../ui/monsterPortraitManifest';
import { EXPRESSIONS, FACE_CELL, FACE_TUNING, SKIN_TONES, drawFace, expressionFor, faceEligibility, faceSpecFor, isPlainHuman, skinToneFor } from './faces';
import type { Paint } from './faces';
import { HAIR_MAX_TRIANGLES, buildFacialHair, facialHairFor } from './facialHair';
import type { BeardKind, FacialHairSpec, MoustacheKind, TieKind } from './facialHair';

const manifest = JSON.parse(readFileSync('public/assets/manifest.json', 'utf8')) as AssetManifest;
function meshNames(key: string): string[] {
  const buf = readFileSync(`public/${manifest.models[key]!.url}`);
  const len = new DataView(buf.buffer, buf.byteOffset).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + len))) as { nodes: { name?: string; mesh?: number }[] };
  return json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name ?? '');
}
const def = (id: string): MonsterDef => MONSTERS.find((m) => m.id === id)!;

/** A context that records every call as text, so two paintings can be compared. */
function recorder(): { g: Paint; log: string[] } {
  const log: string[] = [];
  const state: Record<string, unknown> = {};
  const g = new Proxy(state, {
    get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => void log.push(`${k}(${a.map((x) => (typeof x === 'number' ? x.toFixed(2) : String(x))).join(',')}):${String(t['fillStyle'])}/${String(t['strokeStyle'])}`)),
    set: (t, k: string, v) => {
      t[k] = v;
      return true;
    },
  }) as unknown as Paint;
  return { g, log };
}
const paint = (id: string, expr: (typeof EXPRESSIONS)[number], extra = {}): string => {
  const r = recorder();
  drawFace(r.g, faceSpecFor(id, { skin: 0xe0b18a, hair: 0x5a3a22, defId: 'bandit', ...extra }), expr, 0);
  return r.log.join('\n');
};

describe('painted faces', () => {
  it('are deterministic per creature id and vary between creatures', () => {
    expect(faceSpecFor('e3', { skin: 0xe0b18a, hair: 0x5a3a22 })).toEqual(faceSpecFor('e3', { skin: 0xe0b18a, hair: 0x5a3a22 }));
    const looks = new Set(Array.from({ length: 30 }, (_, i) => JSON.stringify(faceSpecFor(`e${i}`, { skin: 0xe0b18a, hair: 0x5a3a22 }))));
    expect(looks.size).toBeGreaterThan(25);
    expect(paint('e3', 'neutral')).toBe(paint('e3', 'neutral'));
  });

  it('draw a different picture for every expression', () => {
    const shots = EXPRESSIONS.map((e) => paint('e7', e));
    expect(new Set(shots).size).toBe(EXPRESSIONS.length);
    expect(EXPRESSIONS).toEqual(['neutral', 'attack', 'hurt', 'dead', 'smug']);
  });

  it('hide the mouth under a moustache or beard', () => {
    expect(paint('e7', 'neutral', { hairy: true })).not.toBe(paint('e7', 'neutral', { hairy: false }));
  });

  it('keep every stroke inside one cell', () => {
    const r = recorder();
    drawFace(r.g, faceSpecFor('e1', { skin: 0xe0b18a, hair: 0x5a3a22 }), 'attack', FACE_CELL.w * 2);
    for (const line of r.log) {
      const m = /^(moveTo|lineTo)\(([-\d.]+),([-\d.]+)\)/.exec(line);
      if (m) {
        expect(+m[2]!).toBeGreaterThanOrEqual(FACE_CELL.w * 2 - 2);
        expect(+m[2]!).toBeLessThanOrEqual(FACE_CELL.w * 3 + 2);
      }
    }
  });

  it('map animations to expressions', () => {
    expect(expressionFor(undefined, false)).toBe('neutral');
    expect(expressionFor('walk', false)).toBe('neutral');
    expect(expressionFor('attack', false)).toBe('attack');
    expect(expressionFor('shoot', false)).toBe('attack');
    expect(expressionFor('cast', false)).toBe('attack');
    expect(expressionFor('hit', false)).toBe('hurt');
    expect(expressionFor('death', true)).toBe('dead');
    expect(expressionFor('attack', true)).toBe('dead');
  });

  it('go on humanoid heads, and skip undead, beasts, constructs, full helms and rebuilt heads', () => {
    const ok = (id: string): boolean => faceEligibility(def(id), def(id).visual, meshNames(def(id).visual.model)).ok;
    for (const id of ['bandit', 'pirate', 'guard', 'priest', 'berserker', 'scout']) expect(ok(id), id).toBe(true);
    for (const id of ['vampire', 'death_knight', 'animated_armor', 'wolf', 'goblin_warrior', 'bugbear_warrior', 'ogre']) expect(ok(id), id).toBe(false);
    // Closed helms (gold gladiator helm, battle-mage helm) and scaleborn heads rebuilt from parts.
    for (const id of ['arena_champion', 'battle_mage', 'cinderscale_ravager']) expect(ok(id), id).toBe(false);
    expect(faceEligibility(def('bandit'), def('bandit').visual, meshNames('rogue_brown'), { ...FACE_TUNING, enabled: false })).toEqual({ ok: false, reason: 'disabled' });
  });

  it('only ever touch monsters that have a head mesh', () => {
    for (const m of MONSTERS) {
      const key = m.visual.model;
      if (!manifest.models[key]) continue;
      const r = faceEligibility(m, m.visual, meshNames(key));
      if (r.ok) expect(meshNames(key).some((n) => /_Head/.test(n)), m.id).toBe(true);
    }
  });
});

describe('skin tones', () => {
  it('are seeded per id, spread over the whole natural range, and never for goblins or undead', () => {
    expect(skinToneFor('e1', 'bandit', false)).toBe(skinToneFor('e1', 'bandit', false));
    const tones = new Set<number>();
    const bright = (c: number): number => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
    let lo = 9999;
    let hi = 0;
    for (let i = 0; i < 400; i++) {
      const t = skinToneFor(`e${i}`, 'bandit', false);
      tones.add(t);
      lo = Math.min(lo, bright(t));
      hi = Math.max(hi, bright(t));
    }
    expect(SKIN_TONES).toHaveLength(10);
    expect(tones.size).toBeGreaterThanOrEqual(25);
    expect(hi).toBeGreaterThan(bright(SKIN_TONES[0]!) * 0.9);
    expect(lo).toBeLessThan(bright(SKIN_TONES[9]!) * 1.15);
    expect(isPlainHuman(def('bandit'), def('bandit').visual)).toBe(true);
    for (const id of ['goblin_warrior', 'vampire', 'green_hag', 'kobold_scalewarden_red', 'cinderscale_ravager']) expect(isPlainHuman(def(id), def(id).visual), id).toBe(false);
  });

  it('take the portrait skin for bosses and named creatures', () => {
    expect(skinToneFor('e1', 'pirate_captain', true)).toBe(PORTRAIT_COLORS['pirate_captain']!.skin);
    expect(skinToneFor('e1', 'pirate_captain', false)).not.toBe(PORTRAIT_COLORS['pirate_captain']!.skin);
  });
});

describe('coded hair', () => {
  const ctx = { family: 'rogue' as const, hooded: false, headGear: false };
  it('is deterministic per id, favours dwarves and brutes, and leaves women and knights alone', () => {
    const a = facialHairFor('e4', def('bandit'), ctx, 0x5a3a22);
    expect(facialHairFor('e4', def('bandit'), ctx, 0x5a3a22)).toEqual(a);
    let strong = 0;
    let plain = 0;
    for (let i = 0; i < 200; i++) {
      if (facialHairFor(`e${i}`, def('berserker'), ctx, 0x5a3a22)?.beard) strong++;
      if (facialHairFor(`e${i}`, def('guard'), ctx, 0x5a3a22)?.beard) plain++;
    }
    expect(strong).toBeGreaterThan(plain * 2);
    for (let i = 0; i < 60; i++) {
      expect(facialHairFor(`e${i}`, def('green_hag'), ctx, 0x5a3a22)).toBeUndefined();
      expect(facialHairFor(`e${i}`, def('guard'), { ...ctx, family: 'knight' }, 0x5a3a22)?.beard).toBeUndefined();
      expect(facialHairFor(`e${i}`, def('berserker'), { ...ctx, family: 'barbarian' }, 0x5a3a22)).toBeUndefined();
      // A hat, hood or helm: no topknot, ponytail or braids.
      expect(facialHairFor(`e${i}`, def('scout'), { ...ctx, headGear: true }, 0x5a3a22)?.tie).toBeUndefined();
    }
  });

  it('stays under the triangle budget and inside the head surroundings', () => {
    const beards: (BeardKind | undefined)[] = [undefined, 'full', 'braided', 'goatee'];
    const mous: (MoustacheKind | undefined)[] = [undefined, 'walrus', 'curled', 'thin'];
    const ties: (TieKind | undefined)[] = [undefined, 'topknot', 'ponytail', 'braids'];
    let most = 0;
    for (const beard of beards) for (const moustache of mous) for (const tie of ties) {
      const spec: FacialHairSpec = { beard, moustache, tie, color: 0x553322 };
      const built = buildFacialHair(spec);
      most = Math.max(most, built.triangles);
      expect(built.triangles, JSON.stringify(spec)).toBeLessThan(HAIR_MAX_TRIANGLES);
      // Bounds in the head-bone frame: y from below the chin to above the crown, within the head's width and depth.
      let min = [9, 9, 9];
      let max = [-9, -9, -9];
      built.object.updateMatrixWorld(true);
      built.object.traverse((o) => {
        const m = o as import('three').Mesh;
        if (!m.isMesh) return;
        m.geometry.computeBoundingBox();
        const b = m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld);
        min = [Math.min(min[0]!, b.min.x), Math.min(min[1]!, b.min.y), Math.min(min[2]!, b.min.z)];
        max = [Math.max(max[0]!, b.max.x), Math.max(max[1]!, b.max.y), Math.max(max[2]!, b.max.z)];
      });
      if (beard || moustache || tie) {
        expect(min[1]).toBeGreaterThan(-1.1);
        expect(max[1]).toBeLessThan(1.3);
        expect(Math.max(-min[0]!, max[0]!)).toBeLessThan(0.75);
        expect(Math.max(-min[2]!, max[2]!)).toBeLessThan(0.95);
      }
      built.dispose();
    }
    expect(most).toBeGreaterThan(300);
  });
});

describe('portrait colour table', () => {
  it('is well formed and covers every listed portrait file that exists', () => {
    const hex = (n: number): boolean => Number.isInteger(n) && n >= 0 && n <= 0xffffff;
    for (const [id, c] of Object.entries(PORTRAIT_COLORS)) {
      expect(hex(c.skin) && hex(c.hair) && hex(c.cloth), id).toBe(true);
      if (c.eyes !== undefined) expect(hex(c.eyes), id).toBe(true);
    }
    const listed = Object.keys(MONSTER_CELLS);
    expect(listed.length).toBeGreaterThan(150);
    const missing = listed.filter((id) => !(id in PORTRAIT_COLORS));
    expect(missing).toEqual([]);
  });
});
