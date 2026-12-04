import { describe, expect, it } from 'vitest';
import { Box3, BufferGeometry, InstancedMesh, Material, Mesh } from 'three';
import type { Object3D } from 'three';
import { MONSTERS } from '../data/monsters';
import { PROC_BODY_KEYS, buildProcBody, countBodyTriangles, hasProcBody } from './procBodies';
import type { BodyAnimState } from './procBodies';
import { createStandIn, standInKind } from './standins';

const BUDGET = 6000;
const st = (o: Partial<BodyAnimState> = {}): BodyAnimState => ({ time: 3.3, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0, ...o });

/** A numeric fingerprint of every vertex and instance matrix. */
function signature(root: Object3D): string {
  const parts: string[] = [];
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    let sum = 0;
    const p = m.geometry.getAttribute('position').array;
    for (let i = 0; i < p.length; i++) sum += p[i]! * (1 + (i % 7));
    if ((o as InstancedMesh).isInstancedMesh) {
      const a = (o as InstancedMesh).instanceMatrix.array;
      for (let i = 0; i < a.length; i++) sum += a[i]! * (1 + (i % 5));
    }
    parts.push(p.length + ':' + sum.toFixed(4));
  });
  return parts.join('|');
}

/** Run a fresh body through a fixed animation script and return the final signature. */
function run(key: (typeof PROC_BODY_KEYS)[number], seed: number): string {
  const b = buildProcBody(key, seed);
  const script: BodyAnimState[] = [st({ time: 0.1 }), st({ time: 0.2, moving: true }), st({ time: 0.3, anim: 'attack', u: 0.4 }), st({ time: 0.4, anim: 'hit', u: 0.2, hp: 0.5 }), st({ time: 0.5, anim: 'death', u: 0.6, deathU: 0.6, hp: 0.1 }), st({ time: 0.6, dead: true, deathU: 1, hp: 0 })];
  for (const s of script) b.animate(s);
  const sig = signature(b.root);
  b.dispose();
  return sig;
}

describe('procedural creature bodies', () => {
  for (const key of PROC_BODY_KEYS) {
    describe(key, () => {
      it('builds within the triangle budget and a sane footprint', () => {
        for (const seed of [1, 2, 99]) {
          const b = buildProcBody(key, seed);
          b.animate(st());
          const tris = countBodyTriangles(b.root);
          expect(tris).toBeGreaterThan(50);
          expect(tris).toBeLessThanOrEqual(BUDGET);
          const box = new Box3().setFromObject(b.root);
          expect(box.min.y).toBeGreaterThanOrEqual(-0.1);
          expect(box.max.y).toBeGreaterThan(0.1);
          expect(box.max.y).toBeLessThan(2.2);
          expect(Math.max(box.max.x - box.min.x, box.max.z - box.min.z)).toBeLessThan(2.4);
          expect(b.height).toBeGreaterThan(0.3);
          b.dispose();
        }
      });

      it('is deterministic per seed and varies between seeds', () => {
        expect(run(key, 5)).toBe(run(key, 5));
        expect(run(key, 5)).not.toBe(run(key, 6));
      });

      it('never produces NaN through idle, move, attack, hit, cast and death', () => {
        const b = buildProcBody(key, 3);
        let t = 0;
        for (const s of [st(), st({ moving: true }), st({ anim: 'attack', u: 0.5 }), st({ anim: 'hit', u: 0.3 }), st({ anim: 'cast', u: 0.5 }), st({ anim: 'death', u: 1, deathU: 1, dead: true, hp: 0 }), st({ hp: 0 })]) {
          for (let i = 0; i < 5; i++) b.animate({ ...s, time: (t += 0.05) });
        }
        b.root.traverse((o) => {
          const m = o as Mesh;
          if (m.isMesh) for (const v of m.geometry.getAttribute('position').array) expect(Number.isFinite(v)).toBe(true);
          if ((o as InstancedMesh).isInstancedMesh) for (const v of (o as InstancedMesh).instanceMatrix.array) expect(Number.isFinite(v)).toBe(true);
        });
        b.dispose();
      });

      it('disposes every geometry and material', () => {
        const b = buildProcBody(key, 4);
        const geos = new Set<BufferGeometry>();
        const mats = new Set<Material>();
        b.root.traverse((o) => {
          const m = o as Mesh;
          if (m.geometry) geos.add(m.geometry);
          if (m.material) mats.add(m.material as Material);
        });
        let n = 0;
        for (const g of geos) g.addEventListener('dispose', () => n++);
        for (const m of mats) m.addEventListener('dispose', () => n++);
        b.dispose();
        expect(n).toBe(geos.size + mats.size);
      });

      it('is a Figure the entity system can drive', () => {
        expect(standInKind(key)).toBe('proc');
        const f = createStandIn(key, undefined, 'enemy');
        expect(f.animate).toBeTypeOf('function');
        expect(f.height).toBeGreaterThan(0.3);
        f.dispose();
      });
    });
  }

  it('a swarm shrinks as its health drops', () => {
    const b = buildProcBody('proc_swarm_rats', 1);
    const count = (): number => (b.root.children[0] as InstancedMesh).count;
    for (let i = 0; i < 60; i++) b.animate(st({ time: i * 0.05, dt: 0.05 }));
    const full = count();
    for (let i = 0; i < 80; i++) b.animate(st({ time: 4 + i * 0.05, dt: 0.05, hp: 0.2 }));
    expect(count()).toBeLessThan(full * 0.5);
    b.dispose();
  });

  it('hasProcBody only accepts the declared keys', () => {
    expect(hasProcBody('proc_ooze_gray')).toBe(true);
    expect(hasProcBody('slime_gray')).toBe(false);
  });
});

describe('ooze, elemental and swarm monsters', () => {
  const matches = (m: (typeof MONSTERS)[number]): boolean => /ooze|jelly|pudding|gelatinous|slime|swarm|^(air|earth|fire|water)_elemental$/.test(m.id);
  it('every one wears a procedural body', () => {
    const list = MONSTERS.filter(matches);
    expect(list.length).toBeGreaterThanOrEqual(10);
    for (const m of list) expect(hasProcBody(m.visual.model), m.id + ' uses ' + m.visual.model).toBe(true);
  });
  it('the four classic elementals are all converted', () => {
    for (const id of ['air_elemental', 'earth_elemental', 'fire_elemental', 'water_elemental']) {
      const m = MONSTERS.find((x) => x.id === id);
      expect(m, id).toBeDefined();
      expect(m!.visual.model).toBe('proc_elemental_' + id.split('_')[0]);
    }
  });
});
