import { describe, expect, it } from 'vitest';
import { Bone, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshLambertMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three';
import type { Material } from 'three';
import { CATS, RABBITS, coatForFace, furKindOf } from '../core/fur';
import { heroVisual } from '../game/heroLook';
import { LOOK_TUNING, addOutline } from './creatureLook';
import { dressFur, furTexture } from './furFolk';

/** A tiny stand-in for the hero rig: head and hips bones and one skinned mesh with skin and non-skin triangles. */
function rig(): Group {
  const root = new Group();
  const hips = new Bone();
  hips.name = 'hips';
  const head = new Bone();
  head.name = 'head';
  hips.add(head);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1], 3));
  g.setAttribute('uv', new Float32BufferAttribute([0.01, 0.01, 0.02, 0.02, 0.03, 0.01, 0.6, 0.6, 0.7, 0.6, 0.6, 0.7], 2));
  g.setAttribute('skinIndex', new Uint16BufferAttribute(new Array(24).fill(0), 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(new Array(24).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  g.setIndex([0, 1, 2, 3, 4, 5]);
  const mesh = new SkinnedMesh(g, new MeshLambertMaterial());
  mesh.name = 'Knight_Head';
  root.add(hips, mesh);
  mesh.bind(new Skeleton([hips, head]));
  return root;
}

describe('fur folk model', () => {
  it('attaches ears, muzzle and tail to the bones and re-skins the skin triangles, for every coat', () => {
    for (const [kind, coats] of [['cat', CATS], ['rabbit', RABBITS]] as const) {
      for (const id of Object.keys(coats)) {
        const root = rig();
        const mats: Material[] = [];
        dressFur(root, { kind, coat: id, ...(kind === 'rabbit' ? { flop: id === 'brown' } : {}) }, mats);
        const head = root.getObjectByName('head')!;
        const hips = root.getObjectByName('hips')!;
        expect(head.children.length, `${kind} ${id} head parts`).toBeGreaterThanOrEqual(4);
        expect(hips.children.length).toBeGreaterThanOrEqual(2);
        const skinned = root.children.find((c) => (c as SkinnedMesh).isSkinnedMesh) as SkinnedMesh;
        expect(Array.isArray(skinned.material)).toBe(true);
        expect(skinned.geometry.groups.map((x) => x.materialIndex)).toEqual([0, 1]);
        expect(mats.length).toBeGreaterThan(3);
      }
    }
  });

  it('leaves the outline hull alone (furred, it drew a black shell over the face)', () => {
    const root = rig();
    const outline = addOutline(root, { ...LOOK_TUNING, outline: { ...LOOK_TUNING.outline, minVertices: 1 } })!;
    expect(outline.meshes.length).toBe(1);
    const hull = outline.meshes[0]!;
    const geo = hull.geometry;
    dressFur(root, { kind: 'cat', coat: 'ginger' }, []);
    expect(hull.material).toBe(outline.material);
    expect(hull.geometry).toBe(geo);
    outline.release();
  });

  it('keeps the fur budget small (triangles)', () => {
    const root = rig();
    dressFur(root, { kind: 'cat', coat: 'tabby' }, []);
    let tris = 0;
    root.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh && !(o as SkinnedMesh).isSkinnedMesh) tris += (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
    });
    expect(tris).toBeLessThan(450);
  });

  it('builds a texture for each coat', () => {
    for (const c of [...Object.values(CATS), ...Object.values(RABBITS)]) expect(furTexture(c).image.width).toBe(32);
  });
});

describe('fur folk look', () => {
  const pc = (speciesId: string, choices: Record<string, string>, portrait?: string) => ({ build: { speciesId, choices, ...(portrait ? { portrait } : {}) } as never, equipped: {} });

  it('gives only the two species a fur spec, with the chosen coat', () => {
    expect(heroVisual(pc('human', {})).fur).toBeUndefined();
    expect(heroVisual(pc('whiskerfolk', { fur: 'calico' })).fur).toEqual({ kind: 'cat', coat: 'calico' });
    expect(heroVisual(pc('hopling', { fur: 'sandy' })).fur).toEqual({ kind: 'rabbit', coat: 'sandy' });
    expect(heroVisual(pc('hopling', { fur: 'nope' })).fur?.coat).toBe('brown');
  });

  it('floppy ear follows the painted face; Medium hoplings are taller', () => {
    expect(heroVisual(pc('hopling', {}, 'hero_hopling_4')).fur?.flop).toBe(true);
    expect(heroVisual(pc('hopling', {}, 'hero_hopling_1')).fur?.flop).toBeUndefined();
    expect(heroVisual(pc('hopling', { hoplingSize: 'medium' })).scale!).toBeGreaterThan(heroVisual(pc('hopling', {})).scale!);
  });

  it('maps faces to coats and species to fur kinds', () => {
    expect(coatForFace('hero_whiskerfolk_1')).toBe('ginger');
    expect(coatForFace('hero_hopling_4')).toBe('patched');
    expect(coatForFace('hero_elf_1')).toBeUndefined();
    expect(furKindOf('hopling')).toBe('rabbit');
    expect(furKindOf('orc')).toBeUndefined();
  });
});
