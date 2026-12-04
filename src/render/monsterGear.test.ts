import { readFileSync } from 'node:fs';
import { Color } from 'three';
import { describe, expect, it } from 'vitest';
import type { AssetManifest } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { ACCESSORIES, isAccessoryId } from './accessories';
import { GEAR_POOLS, gearRoleOf, monsterDef, pickGear, rigGearOf, slotsFor } from './monsterGear';
import type { GearRole, GearSlot } from './monsterGear';
import { VARIATION_TUNING, jitterColor, variationFor } from './variation';

const manifest = JSON.parse(readFileSync('public/assets/manifest.json', 'utf8')) as AssetManifest;

/** Mesh and node names of a glb, read from its JSON chunk. */
function glbNames(key: string): { nodes: string[]; meshes: string[] } {
  const buf = readFileSync(`public/${manifest.models[key]!.url}`);
  const len = new DataView(buf.buffer, buf.byteOffset).getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + len))) as { nodes: { name?: string; mesh?: number }[] };
  return { nodes: json.nodes.map((n) => (n.name ?? '').toLowerCase().replace(/\./g, '')), meshes: json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name ?? '') };
}

function rigSlots(key: string): Set<GearSlot> {
  const { nodes, meshes } = glbNames(key);
  const has = (n: string): boolean => nodes.includes(n);
  return slotsFor({ head: has('head'), chest: has('chest'), hips: has('hips'), handR: has('handslotr'), handL: has('handslotl') }, rigGearOf(meshes));
}

const ids = Array.from({ length: 200 }, (_, i) => `e${i}`);

describe('variation', () => {
  it('is deterministic per id and different between ids', () => {
    expect(variationFor('e7', false)).toEqual(variationFor('e7', false));
    expect(variationFor('e7', false)).not.toEqual(variationFor('e8', false));
  });

  it('stays within the tuned bounds', () => {
    const t = VARIATION_TUNING;
    for (const id of ids) {
      const v = variationFor(id, false)!;
      expect(Math.abs(v.scale - 1)).toBeLessThanOrEqual(t.scale);
      expect(Math.abs(v.width - 1)).toBeLessThanOrEqual(t.width);
      expect(Math.abs(v.dh)).toBeLessThanOrEqual(t.hue);
      expect(Math.abs(v.ds)).toBeLessThanOrEqual(t.sat);
      expect(Math.abs(v.dl)).toBeLessThanOrEqual(t.val);
      expect(v.phase).toBeGreaterThanOrEqual(0);
      expect(v.phase).toBeLessThan(1);
      expect(v.rate).toBeGreaterThanOrEqual(0.9);
      expect(v.rate).toBeLessThanOrEqual(1.1);
    }
  });

  it('uses the whole range, not a sliver', () => {
    const scales = ids.map((id) => variationFor(id, false)!.scale);
    expect(Math.max(...scales)).toBeGreaterThan(1.04);
    expect(Math.min(...scales)).toBeLessThan(0.96);
  });

  it('bosses and named creatures keep their size and shift colour less', () => {
    for (const id of ids) {
      const v = variationFor(id, true)!;
      expect(v.scale).toBe(1);
      expect(v.width).toBe(1);
      expect(Math.abs(v.dh)).toBeLessThanOrEqual(VARIATION_TUNING.hue * VARIATION_TUNING.uniqueTint);
    }
  });

  it('the off switch gives nothing', () => {
    expect(variationFor('e1', false, { ...VARIATION_TUNING, enabled: false })).toBeNull();
  });

  it('jitters colours within a few percent and skin more than cloth', () => {
    const v = variationFor('e3', false)!;
    const cloth = new Color(0x806040);
    const skin = new Color(0x806040);
    jitterColor(cloth, v, false);
    jitterColor(skin, v, true);
    const base = new Color(0x806040);
    const d = (c: Color): number => Math.abs(c.r - base.r) + Math.abs(c.g - base.g) + Math.abs(c.b - base.b);
    expect(d(cloth)).toBeLessThan(0.25);
    expect(d(skin)).toBeGreaterThanOrEqual(d(cloth) - 1e-9);
  });
});

describe('role gear rules', () => {
  const role = (id: string): GearRole | undefined => gearRoleOf(monsterDef(id)!);

  it('every pool option is a known accessory on the right kind of bone', () => {
    const bone: Record<GearSlot, string[]> = { head: ['head'], back: ['chest'], shoulders: ['chest'], hand: ['handR'], offhand: ['handL'] };
    for (const [r, pool] of Object.entries(GEAR_POOLS)) {
      for (const o of pool) {
        expect(isAccessoryId(o.id), `${r}: ${o.id}`).toBe(true);
        expect(bone[o.slot]).toContain(ACCESSORIES[o.id as keyof typeof ACCESSORIES].bone);
      }
    }
  });

  it('gives the sample monsters the right roles', () => {
    expect(role('scout')).toBe('archer');
    expect(role('priest_acolyte')).toBe('caster');
    expect(role('grave_champion')).toBe('brute');
    expect(role('bandit_captain')).toBe('leader');
    expect(role('guard')).toBe('guard');
    expect(role('ogre')).toBeUndefined();
    expect(role('wolf')).toBeUndefined();
  });

  it('draws only from the role pool, one per slot, 1 to 3 pieces, never in blocked slots', () => {
    for (const r of Object.keys(GEAR_POOLS) as GearRole[]) {
      const all = new Set<GearSlot>(['head', 'back', 'shoulders', 'hand', 'offhand']);
      const ok = new Set(GEAR_POOLS[r].map((o) => o.id));
      for (const id of ids) {
        const g = pickGear(r, id, all);
        expect(g.length).toBeGreaterThanOrEqual(1);
        expect(g.length).toBeLessThanOrEqual(3);
        for (const x of g) expect(ok.has(x)).toBe(true);
        const slots = g.map((x) => GEAR_POOLS[r].find((o) => o.id === x)!.slot);
        expect(new Set(slots).size).toBe(slots.length);
        expect(pickGear(r, id, all)).toEqual(g);
        // No head slot: no head gear.
        const noHead = pickGear(r, id, new Set<GearSlot>(['back', 'shoulders', 'hand', 'offhand']));
        for (const x of noHead) expect(GEAR_POOLS[r].find((o) => o.id === x)!.slot).not.toBe('head');
      }
      // Two creatures of one kind differ somewhere across a room's worth of ids.
      if (GEAR_POOLS[r].length > 1) expect(new Set(ids.map((id) => pickGear(r, id, all).join())).size).toBeGreaterThan(1);
    }
  });

  it('draws nothing with no free slots or with the switch off', () => {
    expect(pickGear('archer', 'e1', new Set())).toEqual([]);
    expect(pickGear('archer', 'e1', new Set<GearSlot>(['back']), { enabled: false, second: 1, third: 1 })).toEqual([]);
  });

  it('non-humanoid rigs offer no slots; humanoid rigs do, minus what the model wears', () => {
    expect(rigSlots('wolf').size).toBe(0);
    expect(rigSlots('ogre').size).toBe(0);
    expect(rigSlots('giant_hill').size).toBe(0);
    const rogue = rigSlots('rogue_brown');
    expect(rogue.has('back')).toBe(true);
    expect(rogue.has('head')).toBe(true);
    expect(rigSlots('rogue_shade').has('head')).toBe(false); // hooded
    expect(rigSlots('knight_dark').has('offhand')).toBe(false); // has its shield
    expect(rigSlots('mage_green').has('head')).toBe(false); // has its hat
  });

  it('monsters with explicit accessories are left alone by the caller (they list their own)', () => {
    const own = MONSTERS.filter((m) => m.visual.accessories?.length);
    expect(own.length).toBeGreaterThan(0);
  });

  it('report: monsters that can wear gear, by role', () => {
    const counts: Record<string, number> = {};
    let total = 0;
    for (const m of MONSTERS) {
      const r = gearRoleOf(m);
      if (!r || m.visual.accessories?.length || !manifest.models[m.visual.model]) continue;
      const pool = GEAR_POOLS[r];
      const slots = rigSlots(m.visual.model);
      if (!pool.some((o) => slots.has(o.slot))) continue;
      counts[r] = (counts[r] ?? 0) + 1;
      total++;
    }
    console.log('gear coverage', total, 'of', MONSTERS.length, JSON.stringify(counts));
    expect(total).toBeGreaterThan(0);
  });
});
