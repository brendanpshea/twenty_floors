import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { MONSTERS } from '../data/monsters';
import {
  applyMaterialRecipe,
  CONSTRUCT_MATERIAL,
  injectRecipe,
  MATERIAL_RECIPES,
  MATERIAL_TUNING,
  OBJECT_MATERIAL,
  RECIPE_IDS,
  recipeForMonster,
  recipeSeedParams,
} from './materials';
import { CONSTRUCT_PART_IDS } from './constructParts';

const shaderStub = () => ({
  uniforms: {} as Record<string, { value: unknown }>,
  vertexShader: '#include <common>\n#include <begin_vertex>',
  fragmentShader: '#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <opaque_fragment>',
});

describe('material recipes', () => {
  it('has all ten recipes with sane parameters', () => {
    expect(RECIPE_IDS.sort()).toEqual(['bone', 'bronze', 'clay', 'crystal', 'flesh', 'gilded', 'iron', 'marble', 'stone', 'wood']);
    for (const id of RECIPE_IDS) {
      const r = MATERIAL_RECIPES[id];
      expect(r.pattern, id).toBe(id);
      expect(r.rough).toBeGreaterThanOrEqual(0);
      expect(r.rough).toBeLessThanOrEqual(1);
      expect(r.metal).toBeGreaterThanOrEqual(0);
      expect(r.metal).toBeLessThanOrEqual(1);
      expect(r.mix).toBeGreaterThan(0);
      expect(r.alpha).toBeGreaterThan(0);
      expect(r.scale).toBeGreaterThan(0);
    }
    expect(MATERIAL_RECIPES.iron.metal).toBeGreaterThan(MATERIAL_RECIPES.stone.metal);
    expect(MATERIAL_RECIPES.crystal.alpha).toBeLessThan(1);
  });

  it('low tier drops the noise but keeps colour, roughness and sheen', () => {
    for (const id of RECIPE_IDS) {
      const hi = shaderStub();
      const lo = shaderStub();
      const seed = recipeSeedParams('x');
      injectRecipe(hi, MATERIAL_RECIPES[id], seed, true);
      injectRecipe(lo, MATERIAL_RECIPES[id], seed, false);
      expect(hi.fragmentShader, id).toContain('mtF(q)');
      expect(lo.fragmentShader, id).not.toContain('mtN(');
      expect(lo.fragmentShader, id).toContain('uMtBase');
      expect(lo.fragmentShader, id).toContain('roughnessFactor');
      expect(lo.fragmentShader.length).toBeLessThan(hi.fragmentShader.length);
    }
    expect(MATERIAL_TUNING.noiseTiers.low).toBe(false);
    expect(MATERIAL_TUNING.noiseTiers.high).toBe(true);
  });

  it('applying to a figure patches the same material objects (flash and fade lists stay valid)', () => {
    const mats = [new MeshStandardMaterial({ color: 0x884422 }), new MeshStandardMaterial({ color: 0x228844 })];
    const root = new Group();
    for (const m of mats) root.add(new Mesh(new BoxGeometry(1, 1, 1), m));
    const figure = { root, materials: [...mats] };
    const applied = applyMaterialRecipe(figure, 'stone', { seed: 'a', quality: 'high' });
    expect(applied.count).toBe(2);
    const seen: unknown[] = [];
    root.traverse((o) => {
      if ((o as Mesh).isMesh) seen.push((o as Mesh).material);
    });
    expect(seen).toEqual(mats);
    expect(figure.materials).toEqual(mats);
    expect(mats[0]!.color.getHex()).toBe(0x884422);
    expect(mats[0]!.customProgramCacheKey()).toContain('mat:stone:n');
    const key = mats[0]!.customProgramCacheKey();
    applied.remove();
    expect(mats[0]!.customProgramCacheKey()).not.toBe(key);
    // the low tier compiles a different, flat variant
    const flat = applyMaterialRecipe(root, 'stone', { quality: 'low' });
    expect(mats[0]!.customProgramCacheKey()).toContain('mat:stone:f');
    flat.remove();
  });

  it('composes with an existing program key and patch', () => {
    const m = new MeshStandardMaterial();
    m.customProgramCacheKey = () => 'clook:r';
    let ran = 0;
    m.onBeforeCompile = () => ran++;
    const root = new Mesh(new BoxGeometry(), m);
    applyMaterialRecipe(root, 'iron', { quality: 'high' });
    expect(m.customProgramCacheKey()).toBe('clook:r|mat:iron:n');
    m.onBeforeCompile(shaderStub() as never, undefined as never);
    expect(ran).toBe(1);
  });

  it('is deterministic per seed and varies between seeds', () => {
    expect(recipeSeedParams('golem-1')).toEqual(recipeSeedParams('golem-1'));
    expect(recipeSeedParams('golem-1')).not.toEqual(recipeSeedParams('golem-2'));
    const t = recipeSeedParams('golem-3').tone;
    expect(Math.abs(t - 1)).toBeLessThanOrEqual(MATERIAL_TUNING.toneSpread + 1e-9);
  });

  it('the off switch patches nothing', () => {
    const m = new MeshStandardMaterial();
    const root = new Mesh(new BoxGeometry(), m);
    MATERIAL_TUNING.enabled = false;
    try {
      expect(applyMaterialRecipe(root, 'iron').count).toBe(0);
      expect(recipeForMonster('stone_golem')).toBeNull();
    } finally {
      MATERIAL_TUNING.enabled = true;
    }
  });

  it('every construct monster wears a recipe (except the rug) and the golems share one body rig', () => {
    const constructs = MONSTERS.filter((m) => m.type === 'construct').map((m) => m.id);
    expect(constructs.length).toBeGreaterThanOrEqual(9);
    for (const id of constructs) {
      if (id === 'rug_of_smothering') expect(CONSTRUCT_MATERIAL[id]).toBeUndefined();
      else expect(RECIPE_IDS, id).toContain(CONSTRUCT_MATERIAL[id]);
    }
    for (const id of Object.keys(CONSTRUCT_MATERIAL)) expect(constructs, id).toContain(id);
    expect(CONSTRUCT_MATERIAL).toMatchObject({ stone_golem: 'stone', clay_golem: 'clay', flesh_golem: 'flesh', iron_golem: 'iron', animated_armor: 'iron' });
    for (const id of ['stone_golem', 'clay_golem', 'flesh_golem', 'iron_golem']) {
      expect(MONSTERS.find((m) => m.id === id)!.visual.model, id).toMatch(/^golem_(stone|clay)$/);
      expect(CONSTRUCT_PART_IDS).toContain(id);
    }
    expect(CONSTRUCT_PART_IDS).toContain('animated_armor');
    expect(MONSTERS.find((m) => m.id === 'animated_armor')!.visual.hide).toContain('Knight_Head');
  });

  it('breakable objects map to recipes that exist', () => {
    for (const [k, v] of Object.entries(OBJECT_MATERIAL)) {
      expect(k).toMatch(/^obj_/);
      expect(RECIPE_IDS).toContain(v.recipe);
    }
  });
});
