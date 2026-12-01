import { describe, expect, it } from 'vitest';
import { HANGING_TUNING } from '../core/hangings';
import { CellKind } from '../core/types';
import type { FloorPlan } from '../core/types';
import { generateFloor } from '../gen';
import { buildFloor } from './floorBuilder';
import { Fow } from './fow';
import { sideFrame } from './hangings';
import { LOOKS } from './themeLooks';

const plans: FloorPlan[] = [];
for (const [theme, depth, seed] of [['hold', 8, 4], ['library', 10, 3], ['crypt', 2, 2]] as const) {
  for (let s = seed; s < seed + 12; s++) {
    const p = generateFloor({ seed: s, depth, theme });
    if ((p.hangings?.length ?? 0) > 0) {
      plans.push(p);
      break;
    }
  }
}

describe('hanging mesh', () => {
  it('has a plan for each themed floor', () => expect(plans).toHaveLength(3));

  it('is one mesh of quads against walls, facing the room, uv in range', () => {
    for (const plan of plans) {
      const fb = buildFloor(plan, LOOKS[plan.theme], new Fow(plan.width, plan.height), { rich: true });
      const h = fb.hangings!;
      expect(h).not.toBeNull();
      expect(h.triangles).toBe(plan.hangings!.length * 2);
      expect(fb.group.children.filter((o) => o.name === 'hangings')).toHaveLength(1);
      const geo = h.mesh.geometry;
      const pos = geo.getAttribute('position');
      const nor = geo.getAttribute('normal');
      const uv = geo.getAttribute('uv');
      const idx = geo.getIndex()!;
      for (let i = 0; i < uv.count; i++) {
        expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getX(i)).toBeLessThanOrEqual(1);
        expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getY(i)).toBeLessThanOrEqual(1);
      }
      for (let t = 0; t < idx.count; t += 3) {
        const a = idx.getX(t);
        const b = idx.getX(t + 1);
        const c = idx.getX(t + 2);
        const u = [pos.getX(b) - pos.getX(a), pos.getY(b) - pos.getY(a), pos.getZ(b) - pos.getZ(a)] as const;
        const w = [pos.getX(c) - pos.getX(a), pos.getY(c) - pos.getY(a), pos.getZ(c) - pos.getZ(a)] as const;
        const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]] as const;
        expect(n[0] * nor.getX(a) + n[2] * nor.getZ(a)).toBeGreaterThan(0); // winding faces the stored normal
        expect(Math.abs(n[1])).toBeLessThan(1e-9);
      }
      // each quad sits just in front of a wall cell
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) - nor.getX(i) * 0.05;
        const z = pos.getZ(i) - nor.getZ(i) * 0.05;
        expect(plan.kinds[Math.floor(z / 2) * plan.width + Math.floor(x / 2)]).toBe(CellKind.Wall);
        expect(pos.getY(i)).toBeGreaterThan(0.15);
      }
      fb.dispose();
    }
  });

  it('draws none on the low tier and none on a floor without hangings', () => {
    const plan = plans[0]!;
    expect(HANGING_TUNING.lowTier).toBe(false);
    const low = buildFloor(plan, LOOKS[plan.theme], new Fow(plan.width, plan.height), { rich: false });
    expect(low.hangings).toBeNull();
    low.dispose();
    const none = generateFloor({ seed: 1, depth: 18, theme: 'warrens' });
    const fb = buildFloor(none, LOOKS.warrens, new Fow(none.width, none.height), { rich: true });
    expect(fb.hangings).toBeNull();
    fb.dispose();
  });

  it('frames: image right x up points toward the room', () => {
    for (const s of ['n', 's', 'w', 'e'] as const) {
      const f = sideFrame(s);
      expect([-f.rz + 0, f.rx + 0]).toEqual([f.nx, f.nz]);
    }
  });
});
