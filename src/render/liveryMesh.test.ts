import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CLASS_LIVERY } from '../core/livery';
import { CLASSES } from '../rules/classes';
import { buildLivery } from './liveryMesh';

describe('class livery', () => {
  it('every playable class has its own colour and badge', () => {
    for (const c of CLASSES) expect(CLASS_LIVERY[c.id], c.id).toBeDefined();
    const all = Object.values(CLASS_LIVERY);
    expect(new Set(all.map((l) => l.cloth)).size).toBe(all.length);
    expect(new Set(all.map((l) => l.emblem)).size).toBe(all.length);
  });
  it('builds small meshes on the bones it dresses', () => {
    for (const l of Object.values(CLASS_LIVERY)) {
      const b = buildLivery({ ...l, tabard: true, plume: true, rosette: true, shield: { at: [0, 0, 0.26], radius: 0.25 } });
      for (const m of [b.head, b.chest, b.hips, b.handL]) {
        const s = new Box3().setFromObject(m!).getSize(new Vector3());
        expect(Math.max(s.x, s.y, s.z), m!.name).toBeLessThan(1.8);
        expect((m!.geometry.index?.count ?? m!.geometry.getAttribute('position').count) / 3).toBeLessThan(1600);
      }
      b.dispose();
      const bare = buildLivery(l);
      expect([bare.head, bare.hips, bare.handL]).toEqual([undefined, undefined, undefined]);
      bare.dispose();
    }
  });
});
