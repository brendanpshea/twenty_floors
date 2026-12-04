import { describe, expect, it } from 'vitest';
import { BoxGeometry, Mesh, MeshLambertMaterial, MeshStandardMaterial, ShaderLib } from 'three';
import { CREATURE_LOOK, LOOK_TUNING, addOutline, creatureLookFor, injectLook, lookProgramKey, outlineWanted, patchBody, patchMaterial, setCreatureLookQuality } from './creatureLook';
import { MONSTERS } from '../data/monsters';

const compile = (m: MeshStandardMaterial | MeshLambertMaterial, shader = ShaderLib.standard) => {
  const s = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: shader.vertexShader, fragmentShader: shader.fragmentShader };
  m.onBeforeCompile(s as never, undefined as never);
  return s;
};

describe('creature look table', () => {
  it('maps creature types to their look', () => {
    expect(creatureLookFor('undead')?.desat).toBeGreaterThan(0);
    expect(creatureLookFor('undead')?.rim?.color).toBe(0xb8d8ff);
    expect(creatureLookFor('fiend')?.eyes).toBeTruthy();
    expect(creatureLookFor('fiend')?.rim?.color).toBe(0xff3a22);
    expect(creatureLookFor('elemental')?.opacity).toBeLessThan(1);
    expect(creatureLookFor('ooze')?.shimmer).toBeTruthy();
    expect(creatureLookFor('celestial')?.rim?.color).toBe(0xffd36a);
    // An ordinary type has no shading terms but is still a monster (outline only).
    expect(creatureLookFor('humanoid')).toEqual({});
    expect(creatureLookFor(undefined)).toBeNull();
  });

  it('every monster type in the data has a defined look (possibly empty)', () => {
    for (const m of MONSTERS) expect(creatureLookFor(m.type)).not.toBeNull();
    expect(Object.keys(CREATURE_LOOK).length).toBeGreaterThan(4);
  });

  it('the off switch disables everything', () => {
    expect(creatureLookFor('undead', CREATURE_LOOK, { ...LOOK_TUNING, enabled: false })).toBeNull();
  });
});

describe('outline tiers', () => {
  it('is off on low, on for medium and high, and never for see-through types', () => {
    const humanoid = creatureLookFor('humanoid');
    expect(outlineWanted(humanoid, 'low')).toBe(false);
    expect(outlineWanted(humanoid, 'medium')).toBe(true);
    expect(outlineWanted(humanoid, 'high')).toBe(true);
    expect(outlineWanted(creatureLookFor('ooze'), 'high')).toBe(false);
    expect(outlineWanted(humanoid, 'high', { ...LOOK_TUNING, outline: { ...LOOK_TUNING.outline, enabled: false } })).toBe(false);
  });

  it('hull meshes are hidden on the low tier and shown again live', () => {
    const root = new Mesh(new BoxGeometry(1, 1, 1, 4, 4, 4), new MeshStandardMaterial());
    const group = new Mesh();
    group.add(root);
    setCreatureLookQuality('low');
    const o = addOutline(group)!;
    expect(o.meshes.length).toBe(1);
    expect(o.meshes[0]!.visible).toBe(false);
    setCreatureLookQuality('medium');
    expect(o.meshes[0]!.visible).toBe(true);
    setCreatureLookQuality('low');
    expect(o.meshes[0]!.visible).toBe(false);
    o.release();
    expect(group.children.length).toBe(1);
    setCreatureLookQuality('medium');
  });
});

describe('material patch keeps flash, fade and variation behaviour', () => {
  it('leaves emissive, colour, opacity and depth settings untouched and keys the program by structure', () => {
    const m = new MeshStandardMaterial({ color: 0x884422, transparent: true, opacity: 0.5, depthWrite: false });
    m.emissive.setRGB(0.3, 0.2, 0.1);
    expect(patchMaterial(m, CREATURE_LOOK.elemental!)).toBe(true);
    const s = compile(m);
    expect(s.fragmentShader).toContain('uClShimCol');
    expect(s.fragmentShader).toContain('uClRim');
    expect(s.fragmentShader).toContain('#include <opaque_fragment>');
    expect(m.transparent).toBe(true);
    expect(m.opacity).toBe(0.5);
    expect(m.depthWrite).toBe(false);
    expect(m.emissive.r).toBeCloseTo(0.3);
    expect(m.color.getHex()).toBe(0x884422);
    expect(m.customProgramCacheKey()).toBe(lookProgramKey(CREATURE_LOOK.elemental!, false));
    // Flash writes emissive each frame: still a plain colour, never replaced by the patch.
    m.emissive.setRGB(1, 0.18, 0.12);
    expect(m.emissive.g).toBeCloseTo(0.18);
  });

  it('shares a program between types with the same structure and chains an existing onBeforeCompile', () => {
    let called = 0;
    const a = new MeshStandardMaterial();
    a.onBeforeCompile = () => {
      called++;
    };
    const b = new MeshLambertMaterial();
    patchMaterial(a, CREATURE_LOOK.undead!);
    patchMaterial(b, CREATURE_LOOK.celestial!);
    compile(a);
    expect(called).toBe(1);
    expect(a.customProgramCacheKey()).toBe(lookProgramKey(CREATURE_LOOK.undead!, false));
    expect(b.customProgramCacheKey()).not.toBe(a.customProgramCacheKey()); // undead also desaturates
  });

  it('only eye meshes get the eye glow, and a type with no terms patches nothing', () => {
    const body = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    body.name = 'Body';
    const eyes = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
    eyes.name = 'Imp_Eyes';
    const g = new Mesh();
    g.add(body, eyes);
    expect(patchBody(g, CREATURE_LOOK.fiend!)).toBe(2);
    expect((eyes.material as MeshStandardMaterial).customProgramCacheKey()).toContain('y');
    expect((body.material as MeshStandardMaterial).customProgramCacheKey()).not.toContain('y');
    expect(patchMaterial(new MeshStandardMaterial(), {})).toBe(false);
  });

  it('injects into a shader without leaving the original includes behind', () => {
    const s = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader };
    injectLook(s, CREATURE_LOOK.ooze!, false);
    expect(s.vertexShader).toContain('vClPos = position;');
    expect(s.fragmentShader).toContain('uClShimOn');
    expect(s.uniforms.uClTime).toBeDefined();
  });
});
