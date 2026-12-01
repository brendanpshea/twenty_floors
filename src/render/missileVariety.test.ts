import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { projectileRule, projectileSpecFor, volleyCount, type ProjectileShape } from '../core/projectileShape';
import { ITEMS } from '../data/items';
import { MAGIC_ITEMS } from '../data/magicItems';
import { MONSTERS } from '../data/monsters';
import { shotLook } from '../game/shotLook';
import { MISSILE_KINDS, missileKindOf } from './missileMath';
import { Missiles, OUT_HIT, newMissileFx, type MissileHost } from './missiles';
import { TRAIL_SAMPLES, TRAIL_STYLES, TRAIL_TIERS, Trails, trailStyleFor } from './missileTrails';

describe('projectile shape table', () => {
  it('resolves every hero ranged and thrown weapon', () => {
    const missing: string[] = [];
    for (const i of [...ITEMS, ...MAGIC_ITEMS]) {
      const w = i.weapon;
      if (!w) continue;
      if (!w.melee && !projectileRule(i.name)) missing.push(i.name);
      if (w.melee && w.properties.includes('thrown') && !projectileRule(`Throw ${i.name}`)) missing.push(`Throw ${i.name}`);
    }
    expect(missing).toEqual([]);
  });

  it('resolves every monster ranged attack (lists any unmapped)', () => {
    const unmapped = new Set<string>();
    for (const m of MONSTERS) {
      for (const a of m.actions) {
        const t = a.targeting;
        if (t.kind !== 'creature' || t.melee) continue;
        const ranged = a.icon === 'ranged' || a.icon === 'thrown' || /web/i.test(a.name);
        if (!ranged) continue;
        if (!projectileRule(a.name)) unmapped.add(a.name);
      }
    }
    expect([...unmapped]).toEqual([]);
  });

  it('picks the specific shapes by name, shooter and element', () => {
    const shape = (name: string, shooter = '', el = 'physical'): ProjectileShape => projectileSpecFor(name, shooter, el).shape;
    expect(shape('Longbow')).toBe('arrow');
    expect(shape('Shortbow')).toBe('arrowS');
    expect(shape('Shortbow', 'goblin_warrior')).toBe('arrowG');
    expect(shape('Shortbow', 'skeleton')).toBe('arrowS');
    expect(shape('Pistol')).toBe('shot');
    expect(shape('Musket +1')).toBe('shot');
    expect(shape('Sling')).toBe('rock');
    expect(shape('Web')).toBe('glob');
    expect(shape('Web Strand')).toBe('glob');
    expect(shape('Acid Arrow', 'adult_black_dragon', 'acid')).toBe('spit');
    expect(shape('Boulder')).toBe('boulder');
    expect(shape('Tail Spike')).toBe('spike');
    expect(shape('Hurl Ribs')).toBe('shard');
    expect(shape('Hurl Flame', 'barbed_devil', 'fire')).toBe('flame');
    expect(shape('Wyrmfire Bolt', 'kobold_wyrmcaller_red', 'fire')).toBe('flame');
    expect(shape('Wyrmfire Bolt', 'kobold_wyrmcaller_blue', 'lightning')).toBe('orb');
    expect(shape('Oozebane Longbow')).toBe('arrow');
  });

  it('a manticore volley is 3 to 6 spikes, chosen by the roll, and the same each time', () => {
    const spec = projectileSpecFor('Tail Spike');
    const seen = new Set<number>();
    for (let d = 1; d <= 20; d++) {
      const n = volleyCount(spec, d);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(6);
      expect(volleyCount(spec, d)).toBe(n);
      seen.add(n);
    }
    expect(seen.size).toBe(4);
    expect(volleyCount(projectileSpecFor('Longbow'), 7)).toBe(1);
  });

  it('every flying shape has a pooled mesh kind', () => {
    const shapes: ProjectileShape[] = ['arrow', 'arrowS', 'arrowG', 'bolt', 'javelin', 'rock', 'dart', 'dagger', 'axe', 'shot', 'glob', 'spit', 'shard', 'feather', 'spike', 'boulder', 'flame'];
    for (const s of shapes) expect(MISSILE_KINDS).toContain(missileKindOf(s));
    expect(missileKindOf('orb')).toBeNull();
  });
});

describe('shot look', () => {
  it('a runed weapon trails its spell element, +N comes from the name', () => {
    const look = shotLook({ name: '+2 Runed Longbow of Fire Bolt', effects: ['rune:fire_bolt:0:13:5:-:0'], damageType: 'piercing' }, 'player', 12);
    expect(look.shape).toBe('arrow');
    expect(look.trail).toBe('fire');
    expect(look.plus).toBe(2);
    expect(look.element).toBe('physical');
    expect(shotLook({ name: 'Longbow' }, 'player', 3).trail).toBeUndefined();
    expect(shotLook({ name: 'Longbow +1' }, 'player', 3).plus).toBe(1);
  });
  it('a monster fire attack carries its element', () => {
    const look = shotLook({ name: 'Hurl Flame', damageType: 'fire' }, 'horned_devil', 5);
    expect(look.shape).toBe('flame');
    expect(look.element).toBe('fire');
  });
});

describe('trail styles', () => {
  it('every runed element has a style', () => {
    for (const e of ['fire', 'cold', 'lightning', 'force', 'necrotic', 'poison', 'acid', 'radiant']) expect(trailStyleFor(e)).toBeGreaterThan(0);
    expect(trailStyleFor('physical')).toBe(0);
    for (const s of TRAIL_STYLES.slice(1)) expect(s.life).toBeLessThanOrEqual(0.4);
  });
});

describe('trail pool', () => {
  it('never holds more trails than the tier allows and steals only fading ones', () => {
    const t = new Trails(new Group());
    t.setLimit(TRAIL_TIERS.medium.slots);
    const got: number[] = [];
    for (let i = 0; i < 100; i++) got.push(t.alloc(1, 1, i, 0, 0));
    expect(got.filter((s) => s >= 0).length).toBe(TRAIL_TIERS.medium.slots);
    expect(t.active).toBeLessThanOrEqual(TRAIL_TIERS.medium.slots);
    // Every slot is attached: nothing to steal.
    expect(t.alloc(1, 1, 0, 0, 0)).toBe(-1);
    // A detached (fading) trail can be taken over.
    t.detach(got[0]!);
    expect(t.alloc(2, 1, 0, 0, 0)).toBe(got[0]);
    expect(t.active).toBeLessThanOrEqual(TRAIL_TIERS.medium.slots);
  });
  it('a detached trail fades out in about a quarter second and frees its slot', () => {
    const t = new Trails(new Group());
    t.setLimit(4);
    const s = t.alloc(1, 1, 0, 0, 0);
    for (let i = 0; i < 6; i++) {
      t.head(s, i, 0, 0);
      t.update(0.03);
    }
    expect(t.mesh.visible).toBe(true);
    t.detach(s);
    for (let i = 0; i < 12; i++) t.update(0.03);
    expect(t.active).toBe(0);
    expect(t.mesh.visible).toBe(false);
  });
  it('keeps a bounded ring of samples', () => {
    const t = new Trails(new Group());
    t.setLimit(1);
    const s = t.alloc(1, 1.9, 0, 0, 0);
    for (let i = 0; i < 400; i++) {
      t.head(s, i * 0.01, 0, 0);
      t.update(0.01);
    }
    expect(t.active).toBe(1);
    expect((t.mesh.geometry.getAttribute('position').array as Float32Array).length).toBe(TRAIL_TIERS.high.slots * TRAIL_SAMPLES * 9);
  });
});

function host(): MissileHost & { sparks: number } {
  const h = {
    sparks: 0,
    point: (_id: string, _f: number, out: Vector3) => {
      out.set(10, 0, 10);
      return true;
    },
    hidden: () => false,
    groundAt: () => 0,
    solid: () => false,
    mapSize: { w: 64, h: 64 },
    burst: () => undefined,
    spark() {
      this.sparks++;
    },
    hitPause: () => undefined,
    nudge: () => undefined,
  };
  return h as MissileHost & { sparks: number };
}

describe('missile effects by tier', () => {
  const fly = (q: 'high' | 'medium' | 'low', n = 40): { m: Missiles; h: ReturnType<typeof host> } => {
    const h = host();
    const m = new Missiles(h, new Group());
    m.setQuality(q);
    const fx = newMissileFx();
    fx.trail = 1;
    fx.tr = 1;
    fx.tg = 0.6;
    fx.tb = 0.4;
    fx.glow = 2;
    for (let i = 0; i < n; i++) m.launch('arrow', OUT_HIT, 0, 1, 0, 10, 1, 10, 0.3, 0, 'mon', false, false, false, fx);
    for (let f = 0; f < 6; f++) m.update(0.03, false);
    return { m, h };
  };
  it('high and medium trail, within the cap; the low tier has no trails or particles but keeps the tint', () => {
    const hi = fly('high');
    expect(hi.m.trails.active).toBeGreaterThan(0);
    expect(hi.m.trails.active).toBeLessThanOrEqual(TRAIL_TIERS.high.slots);
    expect(hi.h.sparks).toBeGreaterThan(0);
    const med = fly('medium');
    expect(med.m.trails.active).toBeLessThanOrEqual(TRAIL_TIERS.medium.slots);
    const lo = fly('low');
    expect(lo.m.trails.active).toBe(0);
    expect(lo.m.trails.mesh.visible).toBe(false);
    expect(lo.h.sparks).toBe(0);
    const arrow = lo.m.meshes[MISSILE_KINDS.indexOf('arrow')]!;
    expect(arrow.count).toBeGreaterThan(0);
    const c = arrow.instanceColor!.array as Float32Array;
    expect(c[1]).toBeCloseTo(0.6, 5);
    expect(c[2]).toBeCloseTo(0.4, 5);
  });
  it('reduced motion draws no trails either', () => {
    const h = host();
    const m = new Missiles(h, new Group());
    m.setQuality('high');
    const fx = newMissileFx();
    fx.trail = 1;
    m.update(0.01, true);
    m.launch('arrow', OUT_HIT, 0, 1, 0, 10, 1, 10, 0.3, 0, 'mon', false, false, false, fx);
    for (let f = 0; f < 5; f++) m.update(0.03, true);
    expect(m.trails.active).toBe(0);
    expect(h.sparks).toBe(0);
  });
  it('splats and magic darts do not stick', () => {
    const h = host();
    const m = new Missiles(h, new Group());
    m.setQuality('high');
    m.launch('glob', OUT_HIT, 0, 1, 0, 10, 1, 10, 0.2, 0, 'mon', false, false, false);
    m.launch('boulder', OUT_HIT, 0, 1, 0, 10, 1, 10, 0.2, 0, 'mon', false, false, false);
    const fx = newMissileFx();
    fx.magic = true;
    m.launch('dart', OUT_HIT, 0, 1, 0, 10, 1, 10, 0.2, 0, 'mon', false, false, false, fx);
    m.launch('arrow', OUT_HIT, 0, 1, 0, 10, 1, 10, 0.2, 0, 'mon', false, false, false);
    for (let f = 0; f < 10; f++) m.update(0.05, false);
    expect(m.stats().stuck).toBe(1);
  });
});
