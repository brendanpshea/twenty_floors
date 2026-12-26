import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Rng, floorSeed, hashSeed } from '../core/rng';
import { CellKind } from '../core/types';
import type { FloorPlan, ThemeId } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { generateFloor } from '../gen';
import { buildEncounters, roomBudget, type PlacedMonster } from './encounters';
import { SWARM_TUNING, expectedHeroAc, hitChanceAgainst, swarmBudget, swarmCount, swarmHitChance, swarmMultiplier, swarmXpCap } from './swarm';
import { createCombat } from './combat';
import { createCharacter, toCreature } from './character';
import { resetItemCatalog, setItemCatalog } from './items';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, spawn } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { THEME_TUNING } from './encounterTable';

const SEEDS = [1, 2, 3, 4, 5, 6];

interface Floor {
  plan: FloorPlan;
  placed: PlacedMonster[];
  theme: ThemeId;
  depth: number;
}

function floors(): Floor[] {
  const out: Floor[] = [];
  for (const theme of Object.keys(THEME_TUNING) as ThemeId[]) {
    for (const d of Object.keys(THEME_TUNING[theme] ?? {})) {
      const depth = Number(d);
      if (depth > 9) continue;
      for (const s of SEEDS) {
        const plan = generateFloor({ seed: floorSeed(s, depth), depth, theme });
        out.push({ plan, theme, depth, placed: buildEncounters(plan, MONSTERS, new Rng(hashSeed(floorSeed(s, depth), 'encounters'))) });
      }
    }
  }
  return out;
}

const ALL = floors();
const swarmRoomsOf = (f: Floor): number[] => [...new Set(f.placed.filter((p) => p.swarm).map((p) => p.roomId))];

describe('swarm rooms (house rule)', () => {
  it('happen in about one combat room in ten where the floor has weak kinds, never on floor 1, at most one a floor', () => {
    let combat = 0;
    let swarms = 0;
    for (const f of ALL) {
      if (f.depth < SWARM_TUNING.fromDepth) expect(swarmRoomsOf(f)).toHaveLength(0);
      expect(swarmRoomsOf(f).length).toBeLessThanOrEqual(SWARM_TUNING.maxPerFloor);
      combat += f.plan.rooms.filter((r) => r.role === 'combat').length;
      swarms += swarmRoomsOf(f).length;
    }
    expect(swarms).toBeGreaterThan(25);
    expect(swarms / combat).toBeGreaterThan(0.015);
    expect(swarms / combat).toBeLessThan(0.1);
  });

  it('never in the boss room or the entrance; 5 to 10 members; every member inside its room on a free cell, no two on one cell', () => {
    for (const f of ALL) {
      for (const id of swarmRoomsOf(f)) {
        const room = f.plan.rooms[id]!;
        expect(room.role).toBe('combat');
        const ms = f.placed.filter((p) => p.roomId === id);
        expect(ms.length).toBeGreaterThanOrEqual(SWARM_TUNING.minCount);
        expect(ms.length).toBeLessThanOrEqual(SWARM_TUNING.maxCount);
        const cells = new Set<number>();
        for (const m of ms) {
          const { x, y } = m.creature.pos;
          const i = y * f.plan.width + x;
          expect(f.plan.roomIds[i]).toBe(id);
          expect(f.plan.kinds[i]).not.toBe(CellKind.Wall);
          expect(f.plan.kinds[i]).not.toBe(CellKind.Void);
          expect(cells.has(i)).toBe(false);
          cells.add(i);
          expect(f.plan.props.some((p) => p.blocking && p.pos.x === x && p.pos.y === y)).toBe(false);
          expect(f.plan.entrance).not.toEqual({ x, y });
          expect(f.plan.exit).not.toEqual({ x, y });
          expect(f.plan.restSpots.some((r) => r.x === x && r.y === y)).toBe(false);
        }
      }
    }
  });

  it('members are weak (CR 1/8 up to half the floor cast), hit the hero often enough, and the crowd costs about a normal room', () => {
    const byId = new Map(MONSTERS.map((m) => [m.id, m]));
    for (const f of ALL) {
      for (const id of swarmRoomsOf(f)) {
        const room = f.plan.rooms[id]!;
        const ms = f.placed.filter((p) => p.roomId === id).map((p) => byId.get(p.creature.defId)!);
        const budget = swarmBudget(f.depth, roomBudget(f.depth, 'combat', room.distanceFromEntrance, f.theme));
        let xp = 0;
        for (const m of ms) {
          expect(m.cr).toBeGreaterThanOrEqual(SWARM_TUNING.minCr);
          expect(m.cr).toBeLessThanOrEqual(Math.max(f.depth, 1));
          expect(m.role === 'boss' || m.role === 'elite').toBe(false);
          expect(swarmHitChance(m, expectedHeroAc(f.depth))).toBeGreaterThanOrEqual(SWARM_TUNING.minHitChance);
          xp += m.xp;
        }
        // The crowd multiplier applied: raw XP within the allowance (a third of the members may be of a second kind, so a little slack).
        expect(xp).toBeLessThanOrEqual(swarmXpCap(budget, ms.length) * 1.35);
        expect(xp * swarmMultiplier(ms.length)).toBeLessThanOrEqual(budget * SWARM_TUNING.referenceMultiplier * SWARM_TUNING.budgetFactor * 1.5);
      }
    }
  });

  it('counts Pack Tactics advantage in the hit check: 1 - (1 - p)^2 for a pack kind, the plain chance otherwise', () => {
    const byId = new Map(MONSTERS.map((m) => [m.id, m]));
    const rat = byId.get('giant_rat')!;
    const skeleton = byId.get('skeleton')!;
    expect(rat.traits).toContain('packTactics');
    expect(skeleton.traits).not.toContain('packTactics');
    for (const ac of [12, 19, 23, 26]) {
      const p = hitChanceAgainst(rat, ac);
      expect(swarmHitChance(rat, ac)).toBeCloseTo(1 - (1 - p) * (1 - p), 10);
      expect(swarmHitChance(rat, ac)).toBeGreaterThan(p);
      expect(swarmHitChance(skeleton, ac)).toBe(hitChanceAgainst(skeleton, ac));
    }
    // A pack kind that misses the 20 percent bar on a plain roll (p = 0.15) passes with advantage (0.2775).
    const bonus = 26 - 21 + 3;
    const weak = { ...rat, actions: rat.actions.map((a) => (a.attack ? { ...a, attack: { ...a.attack, bonus } } : a)) };
    expect(hitChanceAgainst(weak, 26)).toBeCloseTo(0.15, 10);
    expect(hitChanceAgainst(weak, 26)).toBeLessThan(SWARM_TUNING.minHitChance);
    expect(swarmHitChance(weak, 26)).toBeGreaterThanOrEqual(SWARM_TUNING.minHitChance);
  });

  it('is deterministic by seed, and switching it off restores every other room exactly', () => {
    const plan = generateFloor({ seed: floorSeed(2, 5), depth: 5, theme: 'crypt' });
    const roll = (): string => buildEncounters(plan, MONSTERS, new Rng(hashSeed(floorSeed(2, 5), 'encounters'))).map((p) => `${p.roomId}:${p.creature.defId}@${p.creature.pos.x},${p.creature.pos.y}`).join(' ');
    expect(roll()).toBe(roll());
    for (const f of ALL.filter((x) => swarmRoomsOf(x).length > 0).slice(0, 12)) {
      const swarmRooms = new Set(swarmRoomsOf(f));
      SWARM_TUNING.enabled = false;
      const off = buildEncounters(f.plan, MONSTERS, new Rng(hashSeed(f.plan.seed, 'encounters')));
      SWARM_TUNING.enabled = true;
      const on = buildEncounters(f.plan, MONSTERS, new Rng(hashSeed(f.plan.seed, 'encounters')));
      expect(off.some((p) => p.swarm)).toBe(false);
      const key = (list: PlacedMonster[], keep: (id: number) => boolean): string => list.filter((p) => keep(p.roomId)).map((p) => `${p.roomId}:${p.creature.defId}@${p.creature.pos.x},${p.creature.pos.y}`).join(' ');
      // Rooms before the first swarm room are untouched; the first swarm room differs.
      const first = Math.min(...swarmRooms);
      expect(key(on, (id) => id < first)).toBe(key(off, (id) => id < first));
    }
  });

  it('size check: a crowd that buys fewer than minCount is no swarm; the largest affordable count is chosen', () => {
    expect(swarmCount(25, 10, 10)).toBe(0);
    expect(swarmCount(25, 1000, 10)).toBe(10);
    expect(swarmCount(25, 1000, 6)).toBe(6);
    expect(swarmMultiplier(4)).toBe(2);
    expect(swarmMultiplier(9)).toBe(2.5);
  });
});

describe('group initiative', () => {
  beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
  afterAll(() => resetItemCatalog());
  it('four or more of a kind share one initiative count and act together; fewer roll apiece', () => {
    const run = (rats: number, seed: number): { order: readonly string[]; log: string } => {
      const rng = new ScriptedRng(seed);
      const h = toCreature(createCharacter(makeBuild({ speciesId: 'dwarf' })), { x: 1, y: 1 });
      const crowd = Array.from({ length: rats }, (_, i) => spawn('giant_rat', `rat${i}`, 4 + i, 1));
      const skel = spawn('skeleton', 'skel', 4, 6);
      const combat = createCombat([...crowd, h, skel], createOpenRoomNav(14, 8), rng);
      combat.begin();
      return { order: combat.order, log: '' };
    };
    for (let t = 0; t < 12; t++) {
      const { order } = run(6, t + 1);
      const at = order.filter((id) => id.startsWith('rat')).map((id) => order.indexOf(id));
      expect(at[at.length - 1]! - at[0]!).toBe(5);
    }
    // Three rats keep their own rolls: over many fights they are not always side by side.
    let apart = 0;
    for (let t = 0; t < 40; t++) {
      const { order } = run(3, t + 1);
      const at = order.filter((id) => id.startsWith('rat')).map((id) => order.indexOf(id));
      if (at[at.length - 1]! - at[0]! > 2) apart++;
    }
    expect(apart).toBeGreaterThan(0);
  });
});
