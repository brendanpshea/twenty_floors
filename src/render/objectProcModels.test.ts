import { describe, expect, it } from 'vitest';
import { Box3, Mesh } from 'three';
import type { Object3D } from 'three';
import { OBJECT_MODEL_KINDS, buildObjectModel, countTriangles, disposeObjectModel } from './objectProcModels';

const BUDGET = 2200;

const signature = (o: Object3D): string => {
  const parts: string[] = [];
  o.traverse((c) => {
    if (c instanceof Mesh) {
      const p = c.geometry.getAttribute('position');
      let sum = 0;
      for (let i = 0; i < p.array.length; i++) sum += p.array[i]! * (1 + (i % 7));
      parts.push(`${c.name}:${p.count}:${sum.toFixed(5)}`);
    }
  });
  return parts.join('|');
};

describe('objectModels', () => {
  for (const kind of OBJECT_MODEL_KINDS) {
    describe(kind, () => {
      it('builds within the triangle budget and the height range', () => {
        for (const seed of [1, 2, 3, 77, 1234]) {
          const o = buildObjectModel(kind, seed);
          const tris = countTriangles(o);
          expect(tris).toBeGreaterThan(100);
          expect(tris).toBeLessThanOrEqual(BUDGET);
          const box = new Box3().setFromObject(o);
          const h = box.max.y - box.min.y;
          expect(h).toBeGreaterThanOrEqual(0.3);
          expect(h).toBeLessThanOrEqual(0.9);
          expect(box.min.y).toBeGreaterThanOrEqual(-0.01);
          expect(Math.max(box.max.x - box.min.x, box.max.z - box.min.z)).toBeLessThanOrEqual(1.1);
          expect(o.userData.materials.length).toBeGreaterThan(0);
          for (const m of o.userData.materials) expect(Number.isFinite((m as { opacity: number }).opacity)).toBe(true);
          // No NaN in any position.
          o.traverse((c) => {
            if (c instanceof Mesh) for (const v of c.geometry.getAttribute('position').array) expect(Number.isFinite(v)).toBe(true);
          });
          disposeObjectModel(o);
        }
      });
      it('is deterministic per seed and varies between seeds', () => {
        expect(signature(buildObjectModel(kind, 5))).toBe(signature(buildObjectModel(kind, 5)));
        expect(signature(buildObjectModel(kind, 5))).not.toBe(signature(buildObjectModel(kind, 6)));
      });
    });
  }
});
