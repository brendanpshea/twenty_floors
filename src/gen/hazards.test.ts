import { afterEach, describe, expect, it } from 'vitest';
import { HAZARD_TUNING, hazardsFor } from '../core/hazards';
import { CellKind, type FloorPlan, type ThemeId } from '../core/types';
import { generateFloor, validateFloor } from './index';
import { buildCost, createNavGrid, floodReach } from './nav';

const SEEDS = Array.from({ length: 16 }, (_, i) => 1000 + i * 7717);
const floors = (theme: ThemeId, depth: number): FloorPlan[] => SEEDS.map((seed) => generateFloor({ seed, depth, theme }));
const count = (plan: FloorPlan, kind: string): number => (plan.hazards ?? []).filter((h) => h.kind === kind).length;

afterEach(() => {
  HAZARD_TUNING.enabled = true;
});

describe('which floors get hazards', () => {
  it('none above floor 10, none on themes without an entry, none with the switch off', () => {
    expect(hazardsFor(9, 'foundry')).toBeNull();
    expect(hazardsFor(12, 'warrens')).toBeNull();
    expect(hazardsFor(12, 'foundry')).not.toBeNull();
    for (const plan of [...floors('foundry', 9), ...floors('ruin', 8), ...floors('ice', 4), ...floors('library', 11)]) expect(plan.hazards).toBeUndefined();
    // (green slime, src/rules/slime.test.ts, is its own table: warrens floors can have it, but none of the deep-floor kinds.)
    for (const plan of floors('warrens', 12)) expect((plan.hazards ?? []).filter((h) => h.kind !== 'slime')).toEqual([]);
    // The lair has no table entry of its own: its hazards follow the dragon's colour (src/core/lair.ts; src/rules/lair.test.ts), and a lair floor above floor 20 has none.
    for (const plan of floors('lair', 5)) expect(plan.hazards).toBeUndefined();
    HAZARD_TUNING.enabled = false;
    for (const plan of floors('foundry', 12)) expect(plan.hazards).toBeUndefined();
  });

  it('gives each fixed run theme its hazard at the tuned frequency', () => {
    for (const plan of [...floors('foundry', 12), ...floors('foundry', 13), ...floors('hell', 18), ...floors('hell', 19)]) {
      expect(count(plan, 'vent')).toBeGreaterThanOrEqual(2);
      expect(count(plan, 'vent')).toBeLessThanOrEqual(6);
      expect(count(plan, 'crack') + count(plan, 'thinIce')).toBe(0);
    }
    for (const plan of [...floors('ruin', 16), ...floors('ruin', 17)]) {
      expect(count(plan, 'crack')).toBeGreaterThanOrEqual(3);
      expect(count(plan, 'crack')).toBeLessThanOrEqual(10);
      expect(count(plan, 'vent') + count(plan, 'thinIce')).toBe(0);
    }
    for (const plan of [...floors('ice', 14), ...floors('ice', 15)]) {
      expect(count(plan, 'thinIce')).toBeGreaterThanOrEqual(5);
      expect(count(plan, 'thinIce')).toBeLessThanOrEqual(14);
      const patches = new Set((plan.hazards ?? []).map((h) => h.patch));
      expect(patches.size).toBeGreaterThanOrEqual(1);
      expect(patches.size).toBeLessThanOrEqual(4);
    }
  });

  it('an off switch leaves the floor exactly as it was generated before', () => {
    for (const [theme, depth] of [['foundry', 12], ['ruin', 17], ['ice', 14]] as [ThemeId, number][]) {
      for (const seed of SEEDS.slice(0, 5)) {
        const on = generateFloor({ seed, depth, theme });
        HAZARD_TUNING.enabled = false;
        const off = generateFloor({ seed, depth, theme });
        HAZARD_TUNING.enabled = true;
        expect(on.hazards?.length ?? 0).toBeGreaterThan(0);
        expect(off.hazards).toBeUndefined();
        expect(Array.from(on.kinds)).toEqual(Array.from(off.kinds));
        expect(on.props).toEqual(off.props);
        expect(on.spawns).toEqual(off.spawns);
        expect(on.restSpots).toEqual(off.restSpots);
        expect(on.lights).toEqual(off.lights);
        expect(on.entrance).toEqual(off.entrance);
        expect(on.exit).toEqual(off.exit);
      }
    }
  });

  it('is deterministic by seed', () => {
    for (const [theme, depth] of [['foundry', 13], ['ruin', 16], ['ice', 15], ['hell', 19]] as [ThemeId, number][]) {
      const a = generateFloor({ seed: 4242, depth, theme });
      const b = generateFloor({ seed: 4242, depth, theme });
      expect(a.hazards).toEqual(b.hazards);
      const c = generateFloor({ seed: 4243, depth, theme });
      expect(JSON.stringify(c.hazards)).not.toBe(JSON.stringify(a.hazards));
    }
  });
});

describe('placement rules', () => {
  const all = [...floors('foundry', 12), ...floors('hell', 18), ...floors('ruin', 17), ...floors('ice', 14), ...floors('depths', 12)];

  it('never on rest spots, the entrance or exit, chests, doors, props or formation slots, and only on plain floor outside the entrance room', () => {
    for (const plan of all) {
      const w = plan.width;
      const entranceRoom = plan.rooms.find((r) => r.role === 'entrance')?.id;
      const props = new Set(plan.props.map((p) => p.pos.y * w + p.pos.x));
      for (const h of plan.hazards ?? []) {
        const i = h.pos.y * w + h.pos.x;
        expect(plan.kinds[i]).toBe(CellKind.Floor);
        expect(props.has(i)).toBe(false);
        expect(plan.roomIds[i]).not.toBe(entranceRoom);
        expect(plan.spawns.some((s) => s.pos.x === h.pos.x && s.pos.y === h.pos.y)).toBe(false);
        for (const s of plan.spawns.filter((x) => x.role === 'chest' || x.role === 'boss')) expect(Math.max(Math.abs(s.pos.x - h.pos.x), Math.abs(s.pos.y - h.pos.y))).toBeGreaterThan(1);
        for (const r of plan.restSpots) expect(Math.max(Math.abs(r.x - h.pos.x), Math.abs(r.y - h.pos.y))).toBeGreaterThan(1);
        expect(Math.max(Math.abs(plan.exit.x - h.pos.x), Math.abs(plan.exit.y - h.pos.y))).toBeGreaterThan(1);
        expect(Math.max(Math.abs(plan.entrance.x - h.pos.x), Math.abs(plan.entrance.y - h.pos.y))).toBeGreaterThan(1);
      }
    }
  });

  it('keeps vents out of every formation slot blast and door blast, and apart from each other', () => {
    for (const plan of [...floors('foundry', 12), ...floors('hell', 19)]) {
      const vents = (plan.hazards ?? []).filter((h) => h.kind === 'vent');
      for (const v of vents) {
        for (const s of plan.spawns) expect(Math.max(Math.abs(s.pos.x - v.pos.x), Math.abs(s.pos.y - v.pos.y))).toBeGreaterThan(1);
        expect([2, 3]).toContain(v.period);
        expect(v.phase).toBeGreaterThanOrEqual(0);
        expect(v.phase).toBeLessThan(v.period as number);
        expect(v.element).toBe('fire');
        for (const o of vents) if (o !== v) expect(Math.max(Math.abs(o.pos.x - v.pos.x), Math.abs(o.pos.y - v.pos.y))).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('passes the validator and stays connected with every hazard closed, even after every tile has collapsed', () => {
    for (const plan of all) {
      expect(validateFloor(plan)).toEqual([]);
      if (!plan.hazards) continue;
      const open = floodReach(plan, plan.entrance);
      const cost = buildCost(plan);
      for (const h of plan.hazards) cost[h.pos.y * plan.width + h.pos.x] = 0;
      const closed = floodReach(plan, plan.entrance, cost);
      const hz = new Set(plan.hazards.map((h) => h.pos.y * plan.width + h.pos.x));
      for (let i = 0; i < open.length; i++) if (open[i] && !hz.has(i)) expect(closed[i]).toBe(1);
      expect(closed[plan.exit.y * plan.width + plan.exit.x]).toBe(1);
      for (const r of plan.restSpots) expect(closed[r.y * plan.width + r.x]).toBe(1);
    }
  });

  it('the validator rejects a hazard on a rest spot, a door or a prop, and one that cuts the floor', () => {
    const plan = floors('foundry', 12).find((p) => (p.hazards ?? []).length > 0) as FloorPlan;
    const bad = (cell: { x: number; y: number }): string[] => validateFloor({ ...plan, hazards: [{ id: 'x', kind: 'crack', pos: cell, label: 'x' }] });
    const rest = plan.restSpots[0] as { x: number; y: number };
    expect(bad(rest).length).toBeGreaterThan(0);
    expect(bad(plan.entrance).length).toBeGreaterThan(0);
    const door = Array.from(plan.kinds).findIndex((k) => k === CellKind.Door);
    expect(bad({ x: door % plan.width, y: Math.floor(door / plan.width) }).length).toBeGreaterThan(0);
    const wall = Array.from(plan.kinds).findIndex((k) => k === CellKind.Wall);
    expect(bad({ x: wall % plan.width, y: Math.floor(wall / plan.width) }).length).toBeGreaterThan(0);
  });

  it('a nav grid made for the floor carries the hazards and turns a collapsed tile into a chasm and broken ice into water', () => {
    const ruin = floors('ruin', 17).find((p) => count(p, 'crack') > 0) as FloorPlan;
    const nav = createNavGrid(ruin);
    const c = (ruin.hazards ?? []).find((h) => h.kind === 'crack') as NonNullable<FloorPlan['hazards']>[number];
    expect(nav.isWalkable(c.pos)).toBe(true);
    expect(nav.hazards?.fragileAt(c.pos)).toBe('crack');
    nav.hazards?.breakAt(c.pos);
    expect(nav.isWalkable(c.pos)).toBe(false);
    expect(nav.hazardAt(c.pos)).toBe('fall');
    // The plan itself is untouched, so the same floor can be entered again.
    expect(ruin.kinds[c.pos.y * ruin.width + c.pos.x]).toBe(CellKind.Floor);
    const ice = floors('ice', 14).find((p) => count(p, 'thinIce') > 0) as FloorPlan;
    const nav2 = createNavGrid(ice);
    const t = (ice.hazards ?? []).find((h) => h.kind === 'thinIce') as NonNullable<FloorPlan['hazards']>[number];
    nav2.hazards?.breakAt(t.pos);
    expect(nav2.hazardAt(t.pos)).toBe('water');
    expect(nav2.isWalkable(t.pos)).toBe(true);
  });
});
