import { describe, expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { MONSTERS } from '../data/monsters';
import { EYE_COLOURS, SHARED_LOOKS, UNDEAD_TUNING, undeadPlanFor } from './undeadPlan';
import { STRIP_COMPONENTS, stripGeometry } from './stripComponents';

const def = (id: string) => MONSTERS.find((m) => m.id === id)!;

describe('undead variety', () => {
  it('every undead has an eye colour', () => {
    for (const m of MONSTERS.filter((x) => x.type === 'undead')) expect(EYE_COLOURS[m.id], m.id).toBeDefined();
  });

  it('every monster on the shared ghost model has its own silhouette spec, and no two look alike', () => {
    const shared = MONSTERS.filter((m) => m.visual.model === 'shadow');
    expect(shared.length).toBeGreaterThanOrEqual(8);
    const seen = new Set<string>();
    for (const m of shared) {
      const s = SHARED_LOOKS[m.id];
      expect(s, `${m.id} has no silhouette`).toBeDefined();
      expect(EYE_COLOURS[m.id], `${m.id} has no eye colour`).toBeDefined();
      const key = JSON.stringify([s!.width, s!.height, s!.opacity, !!s!.cowl, s!.trails?.length ?? 0, s!.trails?.[0]?.count, !!s!.shimmer]);
      expect(seen.has(key), `${m.id} looks like another shared-model monster`).toBe(false);
      seen.add(key);
    }
  });

  it('plans are seeded: the same id gives the same wear, other ids differ somewhere', () => {
    const a = undeadPlanFor(def('skeleton'), 'e1', false)!;
    expect(undeadPlanFor(def('skeleton'), 'e1', false)).toEqual(a);
    const wears = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(undeadPlanFor(def('skeleton'), `e${i}`, false)!.wear)));
    expect(wears.size).toBeGreaterThan(3);
    for (let i = 0; i < 40; i++) expect(undeadPlanFor(def('skeleton'), `e${i}`, false)!.wear.length).toBeGreaterThanOrEqual(1);
  });

  it('bosses and named creatures never lose a part; some commoners do', () => {
    for (let i = 0; i < 200; i++) expect(undeadPlanFor(def('skeleton'), `u${i}`, true)!.missing).toBeNull();
    const missing = Array.from({ length: 200 }, (_, i) => undeadPlanFor(def('zombie'), `z${i}`, false)!.missing).filter(Boolean);
    expect(missing.length).toBeGreaterThan(10);
    expect(missing.length).toBeLessThan(80);
  });

  it('the off switch gives no plan; living monsters get none', () => {
    expect(undeadPlanFor(def('skeleton'), 'e1', false, { ...UNDEAD_TUNING, enabled: false })).toBeNull();
    expect(undeadPlanFor(def('goblin'), 'e1', false)).toBeNull();
  });
});

describe('strip components', () => {
  const quad = (pos: number[], cx: number, cy: number, cz: number): void => {
    for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [0, 1, 0]] as const) pos.push(cx + dx * 0.1, cy + dy * 0.1, cz + dz * 0.1);
  };
  it('drops a centred piece floating above the body and keeps off-centre horns', () => {
    const pos: number[] = [];
    quad(pos, 0, 0, -0.6); // feet
    quad(pos, 0, 0, 0.4); // head
    quad(pos, 0.3, 0, 0.2); // a horn, off centre
    quad(pos, 0, 0, 0.64); // halo
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    // Non-indexed: each triangle is its own component; give the range through a body piece spanning the height.
    const removed = stripGeometry(g, STRIP_COMPONENTS.imp!, { min: -0.67, max: 0.67 });
    expect(removed).toBe(1);
    expect(g.index!.count).toBe(9);
  });
});
