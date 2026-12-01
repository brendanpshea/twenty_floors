import { Group, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { projectileShapeFor } from '../core/projectileShape';
import { arcApex, ballisticPos, ballisticVel, flightTime, missPoint, missileKindOf, orientAlong, type MissOut } from './missileMath';
import { Missiles, OUT_HIT, OUT_MISS, type MissileHost } from './missiles';
import { CELL } from './util';

describe('projectile kind choice', () => {
  it('picks by weapon or attack name, deterministically', () => {
    const cases: Record<string, string> = {
      Shortbow: 'arrowS', Longbow: 'arrow', 'Heavy Crossbow': 'bolt', 'Light Crossbow': 'bolt', Sling: 'rock', Dagger: 'dagger', Handaxe: 'axe',
      Javelin: 'javelin', Dart: 'dart', Blowgun: 'dart', 'Hurl Boulder': 'boulder', 'Goblin Shortbow': 'arrowS', Spear: 'javelin', Spit: 'spit',
    };
    for (const [name, want] of Object.entries(cases)) {
      expect(projectileShapeFor(name)).toBe(want);
      expect(projectileShapeFor(name)).toBe(projectileShapeFor(name));
    }
    expect(missileKindOf('rock')).toBe('stone');
    expect(missileKindOf('orb')).toBeNull();
  });
});

describe('flight maths', () => {
  it('scales time with distance: short snaps, long is followable; bolts are quicker', () => {
    expect(flightTime(2, 'arrow')).toBeCloseTo(0.18, 2);
    expect(flightTime(30, 'arrow')).toBeCloseTo(0.45, 2);
    expect(flightTime(14, 'arrow')).toBeGreaterThan(flightTime(6, 'arrow'));
    expect(flightTime(14, 'bolt')).toBeLessThan(flightTime(14, 'arrow'));
  });
  it('apex grows with distance and bolts fly flatter', () => {
    expect(arcApex(20, 'arrow')).toBeGreaterThan(arcApex(6, 'arrow'));
    expect(arcApex(12, 'bolt')).toBeLessThan(arcApex(12, 'arrow') * 0.5);
  });
  it('the parabola starts and ends on its points and peaks at the apex', () => {
    const o = new Vector3();
    expect(ballisticPos(o, 1, 1, 1, 9, 1, 5, 2, 0).toArray()).toEqual([1, 1, 1]);
    expect(ballisticPos(o, 1, 1, 1, 9, 1, 5, 2, 1).toArray()).toEqual([9, 1, 5]);
    expect(ballisticPos(o, 0, 0, 0, 10, 0, 0, 2, 0.5).y).toBeCloseTo(2, 5);
  });
  it('the nose follows the velocity and dips as it falls', () => {
    const v = new Vector3();
    const q = new Quaternion();
    const fwd = new Vector3();
    const pitch = (u: number): number => {
      ballisticVel(v, 0, 0, 0, 10, 0, 0, 2, u);
      orientAlong(q, v.x, v.y, v.z);
      fwd.set(0, 0, 1).applyQuaternion(q);
      expect(fwd.clone().normalize().dot(v.clone().normalize())).toBeCloseTo(1, 5);
      return fwd.y;
    };
    expect(pitch(0.1)).toBeGreaterThan(0);
    expect(pitch(0.9)).toBeLessThan(0);
    expect(pitch(0.9)).toBeLessThan(pitch(0.6));
  });
});

describe('miss point', () => {
  const W = 12;
  const H = 12;
  // A walled box: solid on the border and in a column at x=8 for y in 3..9.
  const solid = (x: number, y: number): boolean => x <= 0 || y <= 0 || x >= W - 1 || y >= H - 1 || (x === 8 && y >= 3 && y <= 9);
  const out: MissOut = { x: 0, z: 0, wall: false };
  const c = (n: number): number => n * CELL + CELL / 2;

  it('stays inside the map on an open cell for any roll', () => {
    for (let a = 0; a < 40; a++) {
      const sx = c(2 + (a % 5));
      const sz = c(2 + Math.floor(a / 8));
      for (const side of [-1, -0.4, 0.4, 1]) {
        for (const len of [0, 0.5, 1]) {
          missPoint(sx, sz, c(6), c(5), side, len, solid, W, H, out);
          const cx = Math.floor(out.x / CELL);
          const cy = Math.floor(out.z / CELL);
          expect(cx).toBeGreaterThanOrEqual(0);
          expect(cy).toBeGreaterThanOrEqual(0);
          expect(cx).toBeLessThan(W);
          expect(cy).toBeLessThan(H);
          expect(solid(cx, cy)).toBe(false);
        }
      }
    }
  });
  it('stops at the wall behind the target', () => {
    // Target right in front of the x=8 column, shot flying +x.
    missPoint(c(2), c(6), c(7), c(6), 0.01, 1, solid, W, H, out);
    expect(out.wall).toBe(true);
    expect(out.x).toBeLessThan(8 * CELL);
    expect(out.x).toBeGreaterThan(7 * CELL);
  });
  it('runs out in the floor in the open', () => {
    missPoint(c(2), c(2), c(3), c(3), 0.5, 0, solid, W, H, out);
    expect(out.wall).toBe(false);
    expect(Math.hypot(out.x - c(3), out.z - c(3))).toBeGreaterThan(CELL);
  });
  it('clamps at the map edge', () => {
    missPoint(c(9), c(5), c(10), c(5), 0.2, 1, () => false, W, H, out);
    expect(out.wall).toBe(true);
    expect(out.x).toBeLessThanOrEqual(W * CELL);
  });
});

function stubHost(extra: Partial<MissileHost> = {}): MissileHost & { bursts: number[]; pauses: number } {
  const h = {
    bursts: [] as number[],
    pauses: 0,
    point: (_id: string, _f: number, out: Vector3) => {
      out.set(10, 0, 10);
      return true;
    },
    hidden: () => false,
    groundAt: () => 0,
    solid: () => false,
    mapSize: { w: 64, h: 64 },
    burst(k: number) {
      this.bursts.push(k);
    },
    hitPause() {
      this.pauses++;
    },
    nudge: () => undefined,
    ...extra,
  };
  return h as MissileHost & { bursts: number[]; pauses: number };
}

describe('Missiles pool', () => {
  it('hits embed, then fade and free; the pool never grows past its cap', () => {
    const host = stubHost();
    const m = new Missiles(host, new Group());
    m.setQuality('low');
    for (let i = 0; i < 200; i++) m.launch('arrow', OUT_HIT, 0, 1, 0, 10, 1, 10, 0.2, 0, 'mon', false, false, false);
    expect(m.stats().flight).toBeLessThanOrEqual(24);
    m.update(0.1, false);
    m.update(0.2, false);
    expect(m.stats().stuck).toBeGreaterThan(0);
    expect(host.bursts.length).toBeGreaterThan(0);
    // One draw call per kind: every mesh is instanced and nothing but the arrow mesh is shown.
    expect(m.meshes.filter((x) => x.visible).length).toBe(1);
    for (let i = 0; i < 30; i++) m.update(0.1, false);
    expect(m.stats()).toMatchObject({ flight: 0, stuck: 0, spent: 0 });
  });

  it('keeps at most 24 spent arrows per floor, oldest first, and clear() removes them', () => {
    const m = new Missiles(stubHost(), new Group());
    m.setQuality('high');
    for (let i = 0; i < 60; i++) {
      m.launch('arrow', OUT_HIT, 0, 1, 0, 10, 1, 10, 0.1, 0, 'mon', false, true, false);
      m.update(0.2, false);
      m.update(0.05, false);
      expect(m.stats().spent).toBeLessThanOrEqual(24);
    }
    expect(m.stats().spent).toBe(24);
    m.clear();
    expect(m.stats()).toMatchObject({ flight: 0, stuck: 0, spent: 0 });
  });

  it('low tier: a miss leaves nothing stuck; high tier: it sticks for a few seconds', () => {
    const low = new Missiles(stubHost(), new Group());
    low.setQuality('low');
    low.launch('bolt', OUT_MISS, 0, 1, 0, 12, 0.02, 12, 0.2, 0, 'mon', false, false, true);
    low.update(0.3, false);
    expect(low.stats().stuck).toBe(0);
    const hi = new Missiles(stubHost(), new Group());
    hi.setQuality('high');
    hi.launch('bolt', OUT_MISS, 0, 1, 0, 12, 0.02, 12, 0.2, 0, 'mon', false, false, true);
    hi.update(0.3, false);
    expect(hi.stats().stuck).toBe(1);
    hi.update(2, false);
    expect(hi.stats().stuck).toBe(1);
    hi.update(3, false);
    expect(hi.stats().stuck).toBe(0);
  });

  it('a crit pauses the figures, except in reduced motion', () => {
    const a = stubHost();
    const m = new Missiles(a, new Group());
    m.launch('arrow', OUT_HIT, 0, 1, 0, 10, 1, 10, 0.1, 0, 'mon', true, false, false);
    m.update(0.2, false);
    expect(a.pauses).toBe(1);
    const b = stubHost();
    const r = new Missiles(b, new Group());
    r.launch('arrow', OUT_HIT, 0, 1, 0, 10, 1, 10, 0.1, 0, 'mon', true, false, false);
    r.update(0.2, true);
    expect(b.pauses).toBe(0);
  });
});

describe('Hunter\'s Mark and lightning trails', () => {
  it('has a thin bright green mark trail and a jagged bright blue-white lightning core', async () => {
    const { TRAIL_MARK, TRAIL_STYLES, JITTER_DT, jitterOffset, trailStyleFor } = await import('./missileTrails');
    const mark = TRAIL_STYLES[TRAIL_MARK]!;
    expect(mark.g).toBeGreaterThan(mark.r * 3);
    expect(mark.core).toBeGreaterThan(0.4);
    const bolt = TRAIL_STYLES[trailStyleFor('lightning')]!;
    expect(bolt.b).toBeGreaterThan(0.9);
    expect(bolt.core).toBeGreaterThanOrEqual(0.8);
    expect(bolt.jitter).toBeGreaterThan(0.1);
    expect(bolt.w).toBeGreaterThanOrEqual(0.1);
    expect(JITTER_DT).toBeLessThanOrEqual(0.08);
    // The zig-zag is stable within a roll and different between rolls.
    expect(jitterOffset(2, 5, 7, 0)).toBe(jitterOffset(2, 5, 7, 0));
    expect(jitterOffset(2, 5, 7, 0)).not.toBe(jitterOffset(2, 5, 8, 0));
    for (let j = 0; j < 20; j++) expect(Math.abs(jitterOffset(1, j, 3, 1))).toBeLessThanOrEqual(1);
  });
});
