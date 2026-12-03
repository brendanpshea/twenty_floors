import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { CellKind, type FloorPlan, type ThemeId } from '../core/types';
import { CIRCLE_DECALS, STRUCTURE_PROPS, WALL_PROPS } from './audit';
import { KEEP_TYPES } from './compose';
import { Balance, COMPOSITION, clusterSize, farBias, inClearCentre, satelliteOffsets, wallDistance } from './composition';
import { generateFloor } from './index';
import { validateFloor } from './validate';

describe('composition helpers', () => {
  it('group sizes are 1, 3 or 5 (a budget of two makes a pair), never above the budget', () => {
    const rng = new Rng(5);
    for (let k = 0; k < 200; k++) {
      const max = 1 + (k % 7);
      const n = clusterSize(rng, max);
      expect(n).toBeLessThanOrEqual(max);
      expect([1, 2, 3, 5]).toContain(n);
      if (max !== 2) expect(n % 2).toBe(1);
    }
  });

  it('satellites keep their gap from each other and from the hero, within reach', () => {
    const rng = new Rng(9);
    for (let k = 0; k < 50; k++) {
      const offs = satelliteOffsets(rng, 5);
      expect(offs).toHaveLength(4);
      const all: Array<[number, number]> = [[0, 0], ...offs];
      for (let a = 0; a < all.length; a++) {
        const p = all[a] as [number, number];
        if (a > 0) expect(Math.hypot(p[0], p[1])).toBeLessThanOrEqual(COMPOSITION.satelliteReach + 1e-9);
        for (let b = a + 1; b < all.length; b++) {
          const q = all[b] as [number, number];
          expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThanOrEqual(COMPOSITION.satelliteGap - 1e-9);
        }
      }
    }
  });

  it('balance favours the lightest quadrant, and the far side is the north-west one', () => {
    const b = { x0: 0, y0: 0, x1: 9, y1: 9 };
    const bal = new Balance(b);
    bal.add(2, 2, 5);
    expect(bal.bonus(8, 8)).toBeGreaterThan(bal.bonus(2, 2));
    expect(bal.spread()).toBe(5);
    expect(farBias(b, 1, 1)).toBeGreaterThan(farBias(b, 9, 9));
    expect(inClearCentre(b, 40, 5, 5)).toBe(true);
    expect(inClearCentre(b, 10, 5, 5)).toBe(false);
  });
});

const THEMES: ThemeId[] = ['depths', 'crypt', 'fungal', 'hold', 'drowned', 'necropolis', 'sewers', 'ruin'];
const SEEDS = [3, 7, 11];
const floors = THEMES.flatMap((theme) => SEEDS.map((seed) => ({ theme, seed, depth: theme === 'depths' ? 3 : 4 })));
const plans = new Map<string, FloorPlan>(floors.map((f) => [`${f.theme}:${f.seed}`, generateFloor(f)]));

const OWN_DECALS = new Set(['gilded_seal', 'tile_mosaic_broken', 'coin_spill', 'gem_scatter']);
const FIRE_DECALS = new Set(['scorch_blast', 'ember_burn', 'ash_pile', 'lava_crack']);

const floorCount = (plan: FloorPlan, room: number): number => {
  let n = 0;
  for (let i = 0; i < plan.kinds.length; i++) if (plan.roomIds[i] === room && plan.kinds[i] === CellKind.Floor) n++;
  return n;
};

describe('composed placement', () => {
  it('is deterministic by seed', () => {
    for (const f of floors.slice(0, 6)) {
      const again = generateFloor(f);
      const plan = plans.get(`${f.theme}:${f.seed}`) as FloorPlan;
      expect(JSON.stringify([again.props, again.decals])).toBe(JSON.stringify([plan.props, plan.decals]));
    }
  });

  it('keeps every floor valid (paths, doors, stairs, spawns and chests free)', () => {
    for (const [key, plan] of plans) expect(validateFloor(plan), key).toEqual([]);
  });

  it('leaves no decal floating in open floor without a wall, water, fire or prop to explain it', () => {
    let checked = 0;
    for (const [key, plan] of plans) {
      const W = plan.width;
      for (const d of plan.decals ?? []) {
        if (CIRCLE_DECALS.has(d.id) || OWN_DECALS.has(d.id)) continue;
        const x = Math.floor(d.x);
        const y = Math.floor(d.y);
        const room = plan.roomIds[y * W + x] as number;
        if (room < 0 || plan.rooms[room]?.role === 'passage' || floorCount(plan, room) < 10) continue;
        checked++;
        if (wallDistance(plan, x, y, 3) <= 1) continue;
        const near = (c: { x: number; y: number }): boolean => Math.max(Math.abs(c.x - x), Math.abs(c.y - y)) <= 1;
        const explained =
          plan.props.some((p) => Math.hypot(p.pos.x + 0.5 - d.x, p.pos.y + 0.5 - d.y) <= 2.2 && !WALL_PROPS.has(p.type)) ||
          FIRE_DECALS.has(d.id) ||
          plan.spawns.some((s) => near(s.pos)) ||
          (plan.hazards ?? []).some((h) => near(h.pos)) ||
          [plan.entrance, plan.exit, ...plan.restSpots].some(near);
        let wet = false;
        for (let yy = -2; yy <= 2; yy++) for (let xx = -2; xx <= 2; xx++) if (plan.kinds[(y + yy) * W + x + xx] === CellKind.Water) wet = true;
        expect(explained || wet, `${key}: ${d.id}@${d.x},${d.y}`).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('keeps the middle of big rooms clear of loose clutter', () => {
    let rooms = 0;
    for (const [key, plan] of plans) {
      const lightAt = new Set(plan.lights.map((l) => l.pos.y * plan.width + l.pos.x));
      const cacheAt = new Set((plan.caches ?? []).map((c) => c.pos.y * plan.width + c.pos.x));
      const special = [plan.entrance, plan.exit, ...plan.restSpots, ...plan.spawns.map((s) => s.pos), ...(plan.hazards ?? []).map((h) => h.pos)];
      for (const room of plan.rooms) {
        const n = floorCount(plan, room.id);
        if (room.role === 'passage' || n < COMPOSITION.bigRoom) continue;
        rooms++;
        for (const p of plan.props) {
          const i = p.pos.y * plan.width + p.pos.x;
          if (plan.roomIds[i] !== room.id || p.blocking || WALL_PROPS.has(p.type) || STRUCTURE_PROPS.has(p.type) || p.type.startsWith('lm_') || KEEP_TYPES.has(p.type) || lightAt.has(i) || cacheAt.has(i)) continue;
          if (special.some((s) => Math.max(Math.abs(s.x - p.pos.x), Math.abs(s.y - p.pos.y)) <= 1)) continue;
          expect(inClearCentre(room.bounds, n, p.pos.x + 0.5, p.pos.y + 0.5), `${key} room ${room.id}: ${p.type}@${p.pos.x},${p.pos.y}`).toBe(false);
        }
      }
    }
    expect(rooms).toBeGreaterThan(3);
  });

  it('grows crystals in groups with one large hero (Sundered Depths)', () => {
    let crystals = 0;
    let grouped = 0;
    let scaled = 0;
    for (const seed of [3, 5, 7, 11, 13, 17]) {
      const plan = generateFloor({ theme: 'depths', seed, depth: 3 });
      const cs = plan.props.filter((p) => p.type === 'crystal' && p.scale !== undefined);
      for (const c of cs) {
        crystals++;
        if (cs.some((o) => o !== c && Math.hypot(o.pos.x - c.pos.x, o.pos.y - c.pos.y) <= 3)) grouped++;
        if ((c.scale as number) > 1.1) scaled++;
      }
    }
    expect(crystals).toBeGreaterThan(20);
    expect(grouped / crystals).toBeGreaterThan(0.75);
    expect(scaled).toBeGreaterThan(5);
  });
});
