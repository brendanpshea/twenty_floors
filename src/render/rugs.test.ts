import { describe, expect, it } from 'vitest';
import { RUGS } from '../core/rugs';
import type { FloorPlan } from '../core/types';
import { generateFloor } from '../gen';
import { buildFloor } from './floorBuilder';
import { Fow } from './fow';
import { layoutAtlas } from './rugs';
import { LOOKS } from './themeLooks';

describe('rug atlas layout', () => {
  it('packs every rug inside a power-of-two atlas without overlap', () => {
    for (const scale of [1, 0.5]) {
      const a = layoutAtlas(RUGS, scale);
      expect(a.rects.size).toBe(RUGS.length);
      expect(a.w & (a.w - 1)).toBe(0);
      expect(a.h & (a.h - 1)).toBe(0);
      expect(a.w).toBeLessThanOrEqual(2048);
      const r = [...a.rects.values()];
      for (const q of r) {
        expect(q.x).toBeGreaterThanOrEqual(0);
        expect(q.y).toBeGreaterThanOrEqual(0);
        expect(q.x + q.w).toBeLessThanOrEqual(a.w);
        expect(q.y + q.h).toBeLessThanOrEqual(a.h);
      }
      for (let i = 0; i < r.length; i++) {
        for (let j = i + 1; j < r.length; j++) {
          const p = r[i]!;
          const q = r[j]!;
          const apart = p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;
          expect(apart).toBe(true);
        }
      }
    }
  });

  it('scales the rect sizes and keeps the aspect', () => {
    const full = layoutAtlas(RUGS, 1);
    const half = layoutAtlas(RUGS, 0.5);
    for (const d of RUGS) {
      expect(full.rects.get(d.id)!.w).toBe(d.w);
      expect(half.rects.get(d.id)!.w).toBe(Math.round(d.w / 2));
    }
    expect(half.w * half.h).toBeLessThan(full.w * full.h);
  });

  it('is small for the few rugs of one floor', () => {
    const a = layoutAtlas(RUGS.slice(0, 4), 1);
    expect(a.w * a.h * 4).toBeLessThanOrEqual(1024 * 1024 * 4);
  });
});

describe('rug mesh', () => {
  const plans: FloorPlan[] = [];
  for (const [theme, depth, seed] of [['hold', 8, 4], ['library', 10, 3], ['crypt', 2, 2], ['warrens', 1, 1]] as const) plans.push(generateFloor({ seed, depth, theme }));

  it('is one mesh with one material, uvs in range and a fog cell per vertex', () => {
    for (const plan of plans) {
      const fow = new Fow(plan.width, plan.height);
      const fb = buildFloor(plan, LOOKS[plan.theme], fow, { rich: true });
      expect(plan.rugs?.length ?? 0).toBeGreaterThan(0);
      expect(fb.rugs).not.toBeNull();
      const mesh = fb.rugs!.mesh;
      expect(Array.isArray(mesh.material)).toBe(false);
      const geo = mesh.geometry;
      const uv = geo.getAttribute('uv');
      const cell = geo.getAttribute('cellIdx');
      const pos = geo.getAttribute('position');
      for (let i = 0; i < uv.count; i++) {
        expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getX(i)).toBeLessThanOrEqual(1);
        expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getY(i)).toBeLessThanOrEqual(1);
        const c = cell.getX(i);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThan(plan.width * plan.height);
        // the vertex lies on (or on the edge of) its fog cell
        const near = ([[-1e-4, -1e-4], [1e-4, -1e-4], [-1e-4, 1e-4], [1e-4, 1e-4]] as const).map(([ox, oz]) => Math.floor((pos.getZ(i) + oz) / 2) * plan.width + Math.floor((pos.getX(i) + ox) / 2));
        expect(near).toContain(c);
      }
      expect(fb.rugs!.triangles).toBeGreaterThan(0);
      expect(fb.rugs!.triangles).toBeLessThan(400);
      expect(fb.group.children.filter((o) => o.name === 'rugs')).toHaveLength(1);
      fb.dispose();
    }
  });

  it('lies just above the floor top and faces up', () => {
    const plan = plans[0]!;
    const fb = buildFloor(plan, LOOKS[plan.theme], new Fow(plan.width, plan.height), { rich: true });
    const geo = fb.rugs!.mesh.geometry;
    const pos = geo.getAttribute('position');
    const idx = geo.getIndex()!;
    for (let i = 0; i < pos.count; i++) {
      // The vertex may sit on a cell edge: it must lie just above the top of at least one of the cells it touches.
      const gaps: number[] = [];
      for (const [ox, oz] of [[-1e-4, -1e-4], [1e-4, -1e-4], [-1e-4, 1e-4], [1e-4, 1e-4]] as const) {
        const c = Math.floor((pos.getX(i) + ox) / 2);
        const r = Math.floor((pos.getZ(i) + oz) / 2);
        const top = fb.topH[r * plan.width + c]!;
        if (top === top) gaps.push(pos.getY(i) - top);
      }
      expect(gaps.some((g) => g > 0 && g < 0.1)).toBe(true);
    }
    // every triangle's normal points up
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t);
      const b = idx.getX(t + 1);
      const c = idx.getX(t + 2);
      const ux = pos.getX(b) - pos.getX(a);
      const uz = pos.getZ(b) - pos.getZ(a);
      const wx = pos.getX(c) - pos.getX(a);
      const wz = pos.getZ(c) - pos.getZ(a);
      expect(uz * wx - ux * wz).toBeGreaterThan(0); // y component of u x w
    }
    fb.dispose();
  });

  it('has no rug mesh on a floor without rugs', () => {
    const plan = generateFloor({ seed: 1, depth: 18, theme: 'hell' });
    delete plan.rugs; // whether a given seed rolls rugs changes whenever the dressing does; the test is about the renderer
    const fb = buildFloor(plan, LOOKS.hell, new Fow(plan.width, plan.height), { rich: true });
    expect(fb.rugs).toBeNull();
    fb.dispose();
  });
});
