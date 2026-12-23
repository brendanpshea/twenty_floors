import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FACE_COUNTS, faceLook } from '../core/heroFace';
import type { FolkSpec } from '../core/heroFace';
import { buildFolk, buildRobe } from './heroFolk';

const triangles = (m: Mesh | undefined): number => (m ? (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3 : 0);
const sizeOf = (m: Mesh): Vector3 => new Box3().setFromObject(m).getSize(new Vector3());

describe('hero species and face pieces', () => {
  it('every face builds, within budget, near the head', () => {
    for (const [kind, n] of Object.entries(FACE_COUNTS)) {
      for (let i = 1; i <= n; i++) {
        for (const covered of [false, true]) {
          const f = buildFolk({ kind: kind as FolkSpec['kind'], skin: 0x80a060, ...faceLook(kind, `hero_${kind}_${i}`), covered });
          expect(triangles(f.head) + triangles(f.hips), `${kind} ${i}`).toBeLessThan(5000);
          for (const m of [f.head, f.hips]) {
            if (!m) continue;
            const s = sizeOf(m);
            expect(Number.isFinite(s.x) && Math.max(s.x, s.y, s.z) < 2.8, `${kind} ${i} ${m.name} ${s.toArray()}`).toBe(true);
          }
          f.dispose();
        }
      }
    }
  });
  it('tails for tiefling and dragonborn only; ears for the pointed-eared', () => {
    const f = (kind: FolkSpec['kind']) => buildFolk({ kind, skin: 0x80a060 });
    expect(f('tiefling').hips).toBeDefined();
    expect(f('dragonborn').hips).toBeDefined();
    for (const k of ['elf', 'orc'] as const) {
      expect(f(k).hips).toBeUndefined();
      expect(f(k).head).toBeDefined();
    }
    expect(f('human').head).toBeUndefined();
  });
  it('the robe reaches the ankles without going under the floor', () => {
    const r = buildRobe({ cloth: 1, second: 2, trim: 3 });
    const low = new Box3().setFromObject(r.hips).min.y;
    // The hips of the mage rig stand 0.41 above the floor.
    expect(low).toBeGreaterThan(-0.42);
    expect(low).toBeLessThan(-0.3);
  });
});
