import { describe, expect, it } from 'vitest';
import { Box3, Mesh } from 'three';
import type { BodyAnimState } from './procBodies';
import { buildProcBody, countBodyTriangles, hasProcBody } from './procBodies';
import { buildSphinx, sphinxPlan } from './sphinxBody';
import { COMPANIONS } from '../data/companions';
import { MONSTERS } from '../data/monsters';

const st = (o: Partial<BodyAnimState> = {}): BodyAnimState => ({ time: 3.3, dt: 0.016, moving: false, anim: null, u: 0, hp: 1, dead: false, deathU: 0, flash: 0, ...o });

describe('Sphinx of Wonder body', () => {
  it('has a plan that is deterministic per seed and tint-aware', () => {
    expect(sphinxPlan(4)).toEqual(sphinxPlan(4));
    expect(sphinxPlan(4)).not.toEqual(sphinxPlan(5));
    const gold = sphinxPlan(4, 0xffd860);
    expect(gold.fur).not.toBe(sphinxPlan(4).fur);
    expect(gold.featherLight).not.toBe(sphinxPlan(4).featherLight);
  });

  it('is a registered procedural body', () => {
    expect(hasProcBody('proc_sphinx')).toBe(true);
    const b = buildProcBody('proc_sphinx', 1);
    expect(b.root.children.length).toBeGreaterThan(0);
    b.dispose();
  });

  it('is a lion, a face and wings: enough parts, a sane size and a cheap triangle count', () => {
    const b = buildSphinx(1);
    b.animate(st());
    let meshes = 0;
    b.root.traverse((o) => {
      if ((o as Mesh).isMesh) meshes++;
    });
    // torso, 4 legs, head (face, mane, circlet, gem, mouth), 2 wings, 4 tail segments and the tuft
    expect(meshes).toBeGreaterThanOrEqual(15);
    const tris = countBodyTriangles(b.root);
    expect(tris).toBeGreaterThan(1500);
    expect(tris).toBeLessThan(6000);
    const box = new Box3().setFromObject(b.root);
    expect(box.min.y).toBeGreaterThan(-0.05);
    expect(box.max.y).toBeGreaterThan(0.7);
    expect(box.max.y).toBeLessThan(1.3);
    expect(box.max.z - box.min.z).toBeGreaterThan(0.9); // a long lion body plus tail
    expect(b.height).toBeGreaterThan(0.7);
    b.dispose();
  });

  it('animates: legs swing when moving, wings spread when casting, and the body drops when dead', () => {
    const b = buildSphinx(2);
    const inner = b.root.children[0]!;
    const run = (s: Partial<BodyAnimState>, n = 40): void => {
      for (let i = 0; i < n; i++) b.animate(st({ time: 5 + i * 0.016, ...s }));
    };
    run({});
    const wingIdle = Math.abs(inner.children.find((c) => c.position.x > 0.1 && c.position.y > 0.4)!.rotation.z);
    const legs = inner.children.filter((c) => Math.abs(c.position.y - 0.3) < 0.02);
    expect(legs.length).toBe(4);
    const still = legs.map((l) => l.rotation.x);
    run({ moving: true }, 60);
    expect(legs.some((l, i) => Math.abs(l.rotation.x - still[i]!) > 0.05)).toBe(true);
    run({ anim: 'cast', u: 0.5 });
    const wingCast = Math.abs(inner.children.find((c) => c.position.x > 0.1 && c.position.y > 0.4)!.rotation.z);
    expect(wingCast).toBeGreaterThan(wingIdle + 0.3);
    const y0 = inner.position.y;
    run({ anim: 'death', u: 1, dead: true, deathU: 1, hp: 0 }, 5);
    expect(inner.position.y).toBeLessThan(y0 - 0.1);
    b.dispose();
  });

  it('keeps the visuals of the companion and the gold Sphinx of Lore on the procedural body', () => {
    const sphinx = COMPANIONS.find((c) => c.id === 'sphinx_of_wonder')!;
    expect(sphinx.base.visual.model).toBe('proc_sphinx');
    for (const lv of sphinx.visualTiers) expect(lv.visual.model).toBe('proc_sphinx');
    const lore = MONSTERS.find((m) => m.id === 'sphinx_of_lore')!;
    expect(lore.visual.model).toBe('proc_sphinx');
    expect(lore.visual.tint).toBe(0xffd860);
  });
});
