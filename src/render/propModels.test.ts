import fs from 'node:fs';
import { BoxGeometry, BufferAttribute, BufferGeometry as BG, Group, MeshLambertMaterial } from 'three';
import type { BufferGeometry } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { FloorPlan, ThemeId } from '../core/types';
import { generateFloor } from '../gen';
import { PROP_BLOCKING } from '../gen/validate';
import { Bake } from './bake';
import { Fow } from './fow';
import { MODEL_PROPS, PACK_IDS, activeVariants, injectPropPack, packsFor, propModelsReady, resetPropModels, variantGeometry } from './propModels';
import type { PackId } from './propModels';
import { PROP_TYPES, buildProps } from './props';
import { LOOKS } from './themeLooks';

const THEMES = Object.keys(LOOKS) as ThemeId[];
const manifest = JSON.parse(fs.readFileSync('public/assets/props/manifest.json', 'utf8')) as { packs: Record<string, { url: string; bytes: number; models: string[]; tris: Record<string, number> }> };

/** Plan of a generated floor with exactly one prop of every type, laid out on its floor cells. */
function planWithEveryProp(theme: ThemeId): FloorPlan {
  const plan = generateFloor({ seed: 3, depth: 4, theme });
  const cells: { x: number; y: number }[] = [];
  for (let y = 0; y < plan.height; y++) for (let x = 0; x < plan.width; x++) if (plan.kinds[y * plan.width + x] === 1) cells.push({ x, y });
  plan.props = PROP_TYPES.map((type, i) => ({ type, pos: cells[(i * 7) % cells.length]!, rotation: i % 4, blocking: false }));
  return plan;
}

function fakePack(id: PackId): Map<string, BufferGeometry> {
  const nodes = new Map<string, BufferGeometry>();
  for (const variants of Object.values(MODEL_PROPS)) for (const v of variants.variants) if (v.pack === id) nodes.set(v.node, new BoxGeometry(1, 1, 1));
  return nodes;
}

afterEach(() => resetPropModels());

describe('model-backed props', () => {
  it('every prop type with a model is a real prop type with a blocking rule', () => {
    for (const type of Object.keys(MODEL_PROPS)) {
      expect(PROP_TYPES, type).toContain(type);
      expect(PROP_BLOCKING[type], type).toBeDefined();
    }
  });

  it('every variant has a node in a shipped pack file', () => {
    for (const mp of Object.values(MODEL_PROPS)) {
      for (const v of mp.variants) {
        const pack = manifest.packs[v.pack];
        expect(pack, v.pack).toBeDefined();
        expect(pack!.models, `${v.pack}/${v.node}`).toContain(v.node);
      }
    }
    for (const pack of Object.values(manifest.packs)) {
      expect(fs.existsSync(`public/${pack.url}`), pack.url).toBe(true);
      expect(fs.readFileSync(`public/${pack.url}`, 'utf8').startsWith('glTF'), pack.url).toBe(true);
    }
  });

  it('only ships models something uses', () => {
    const used = new Set<string>();
    for (const mp of Object.values(MODEL_PROPS)) for (const v of mp.variants) used.add(`${v.pack}/${v.node}`);
    for (const [id, pack] of Object.entries(manifest.packs)) {
      // retired from use but still in the packed glb until the packs are next rebuilt (tools/assets/build-props.mjs)
      const RETIRED = new Set(['kn_graveyard/monolith']);
      const unused = pack.models.filter((m) => !used.has(`${id}/${m}`) && !RETIRED.has(`${id}/${m}`));
      expect(unused, id).toEqual([]);
    }
  });
});

describe('buildProps', () => {
  it('builds every prop type procedurally for every theme (headless, no pack files)', () => {
    expect(propModelsReady()).toBe(false);
    for (const theme of THEMES) {
      const plan = planWithEveryProp(theme);
      const look = LOOKS[theme];
      const parent = new Group();
      const field = buildProps(plan, look, new Fow(plan.width, plan.height), new Bake(plan, look), new Float32Array(plan.width * plan.height), parent, 'high');
      expect(field.stats.instances, theme).toBeGreaterThanOrEqual(PROP_TYPES.length);
      for (const m of field.meshes) expect((m.material as MeshLambertMaterial).map ?? null, theme).toBeNull();
      field.dispose();
    }
  });

  it('swaps in the model meshes once the packs are available, one shared material per pack', () => {
    for (const id of Object.keys(manifest.packs) as PackId[]) injectPropPack(id, fakePack(id));
    expect(propModelsReady()).toBe(true);
    const plan = planWithEveryProp('hold');
    const look = LOOKS.hold;
    const run = (q: 'low' | 'medium' | 'high') => {
      const field = buildProps(plan, look, new Fow(plan.width, plan.height), new Bake(plan, look), new Float32Array(plan.width * plan.height), new Group(), q);
      const mats = new Set(field.meshes.map((m) => m.material));
      const meshes = field.stats.meshes;
      field.dispose();
      return { mats: mats.size, meshes };
    };
    const low = run('low');
    const med = run('medium');
    const high = run('high');
    // low: procedural only, same draw calls as before (lit + glow meshes of the procedural builders)
    expect(activeVariants('barrel', 'low')).toEqual([]);
    expect(activeVariants('barrel', 'medium').length).toBeGreaterThan(0);
    expect(activeVariants('barrel', 'high').length).toBeGreaterThan(activeVariants('barrel', 'medium').length);
    // at most one material per pack more than the procedural path
    expect(med.mats - low.mats).toBeLessThanOrEqual(PACK_IDS.length + 1); // + the crystal base-glow material (medium/high only)
    expect(high.mats - low.mats).toBeLessThanOrEqual(PACK_IDS.length + 1);
    // one instanced mesh per model variant: at most ~2x the prop types, high only slightly more than medium
    expect(med.meshes).toBeLessThan(low.meshes + Object.values(MODEL_PROPS).length * 2);
    expect(high.meshes).toBeGreaterThanOrEqual(med.meshes);
  });

  it('bakes variant geometry to rest on the floor, and wall pieces against their wall', () => {
    injectPropPack('kk_dungeon', new Map([['banner_white', new BoxGeometry(1, 2, 0.2)], ['barrel_large', new BoxGeometry(1, 1, 1)]]));
    const barrel = variantGeometry({ pack: 'kk_dungeon', node: 'barrel_large', s: 1 })!;
    expect(barrel.boundingBox!.min.y).toBeCloseTo(0);
    const banner = variantGeometry({ pack: 'kk_dungeon', node: 'banner_white', s: 1, wall: 0.93, y: 0.5 })!;
    expect(banner.boundingBox!.min.z).toBeCloseTo(-0.93);
    expect(banner.boundingBox!.min.y).toBeCloseTo(0.5);
  });
});

/** Stand-ins with the shipped models' real triangle counts (read from the manifest). */
function realisticPack(id: PackId): Map<string, BufferGeometry> {
  const nodes = new Map<string, BufferGeometry>();
  for (const [name, tris] of Object.entries(manifest.packs[id]!.tris)) {
    const g = new BG();
    g.setAttribute('position', new BufferAttribute(new Float32Array(tris * 9), 3));
    nodes.set(name, g);
  }
  return nodes;
}

describe('tablet tier', () => {
  const DEPTH: Record<string, number> = { warrens: 1, crypt: 2, depths: 3, sewers: 4, fungal: 6, hold: 8, library: 10, foundry: 12, ice: 14, ruin: 16, hell: 18, lair: 20, forest: 3, marsh: 6, peaks: 9, necropolis: 17, drowned: 13 };

  it('a floor fetches only the packs its props use, none at low', () => {
    const plan = generateFloor({ seed: 7, depth: 2, theme: 'crypt' });
    const types = plan.props.map((p) => p.type);
    expect(packsFor(types, 'low', 'crypt')).toEqual([]);
    const med = packsFor(types, 'medium', 'crypt');
    expect(med.length).toBeGreaterThan(0);
    expect(med.length).toBeLessThan(PACK_IDS.length);
    expect(med).not.toContain('kn_castle');
    expect(med).not.toContain('kk_forest');
    expect(packsFor(types, 'high', 'crypt').length).toBeGreaterThanOrEqual(med.length);
  });

  it('medium and low keep every theme under about 70k prop triangles, medium no heavier than high', () => {
    for (const id of PACK_IDS) injectPropPack(id, realisticPack(id));
    for (const theme of THEMES) {
      const plan = generateFloor({ seed: 7, depth: DEPTH[theme]!, theme });
      const look = LOOKS[theme];
      const tris = (q: 'low' | 'medium' | 'high'): number => {
        const f = buildProps(plan, look, new Fow(plan.width, plan.height), new Bake(plan, look), new Float32Array(plan.width * plan.height), new Group(), q);
        const t = f.stats.tris;
        f.dispose();
        return t;
      };
      const med = tris('medium');
      expect(med, `${theme} medium`).toBeLessThan(70000);
      expect(tris('low'), `${theme} low`).toBeLessThan(70000);
      expect(med, `${theme} medium vs high`).toBeLessThanOrEqual(tris('high'));
    }
  });
});
