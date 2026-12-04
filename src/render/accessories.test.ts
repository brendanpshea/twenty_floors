import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MONSTERS } from '../data/monsters';
import { ACCESSORIES, buildAccessory, isAccessoryId } from './accessories';
import type { AccessoryId } from './accessories';

const sizeOf = (o: Parameters<Box3['setFromObject']>[0]): Vector3 => new Box3().setFromObject(o).getSize(new Vector3());

describe('accessories', () => {
  it('every monster visual names known accessories only', () => {
    for (const m of MONSTERS) for (const id of m.visual.accessories ?? []) expect(isAccessoryId(id), `${m.id}: unknown accessory "${id}"`).toBe(true);
  });

  it('the pirates are dressed as pirates, the captain differently from the crew', () => {
    const pirate = MONSTERS.find((m) => m.id === 'pirate')!.visual.accessories ?? [];
    const captain = MONSTERS.find((m) => m.id === 'pirate_captain')!.visual.accessories ?? [];
    for (const list of [pirate, captain]) {
      expect(list).toContain('cutlass');
      expect(list).toContain('eyepatch');
    }
    expect(captain).toContain('tricorne_captain');
    expect(pirate).not.toContain('tricorne_captain');
    expect(pirate).toContain('bandana');
  });

  it('an unknown id builds nothing', () => {
    expect(buildAccessory('not_a_thing')).toBeUndefined();
  });

  it.each(Object.keys(ACCESSORIES) as AccessoryId[])('%s has meshes of sane size on its bone', (id) => {
    const acc = buildAccessory(id)!;
    expect(acc.bone).toBe(ACCESSORIES[id].bone);
    let meshes = 0;
    let tris = 0;
    acc.object.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      meshes++;
      const p = m.geometry.getAttribute('position');
      tris += (m.geometry.index ? m.geometry.index.count : p.count) / 3;
      for (let i = 0; i < p.count; i++) expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true);
    });
    expect(meshes).toBeGreaterThan(0);
    expect(tris).toBeLessThan(2000);
    acc.object.updateMatrixWorld(true);
    const size = sizeOf(acc.object);
    // Model units: a head is about 1 wide; gear stays within 2.5 units any way and is never a speck.
    expect(Math.max(size.x, size.y, size.z)).toBeLessThan(2.5);
    expect(Math.max(size.x, size.y, size.z)).toBeGreaterThan(0.1);
    expect(acc.materials.length).toBeGreaterThan(0);
    acc.dispose();
  });

  it('the captain hat has a wider brim than the plain tricorne', () => {
    const width = (id: string): number => {
      const acc = buildAccessory(id)!;
      const w = sizeOf(acc.object).x;
      acc.dispose();
      return w;
    };
    expect(width('tricorne_captain')).toBeGreaterThan(width('tricorne'));
  });

  it('builds are independent (own materials) so disposing one leaves another intact', () => {
    const a = buildAccessory('cutlass')!;
    const b = buildAccessory('cutlass')!;
    expect(a.materials.some((m) => b.materials.includes(m))).toBe(false);
    a.dispose();
  });
});
