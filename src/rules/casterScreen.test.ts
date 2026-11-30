import { afterEach, describe, expect, it } from 'vitest';
import { Rng, floorSeed, hashSeed } from '../core/rng';
import type { FloorPlan, MonsterDef, ThemeId } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { generateFloor } from '../gen';
import { CASTER_SCREEN, pickCasterScreen, placeScreen, screenCasters, screenKinds, walkDistances } from './casterScreen';
import { buildEncounters, roomBudget, type PlacedMonster } from './encounters';
import { swarmMultiplier, swarmXpCap } from './swarm';
import { tacticOf } from './tactics';

const def = (id: string): MonsterDef => MONSTERS.find((m) => m.id === id) as MonsterDef;

/** Floors where a theme has a controller and weak kinds to screen it, at the depths its tuning table covers. */
const CASES: { theme: ThemeId; depths: number[] }[] = [
  { theme: 'forest', depths: [5, 6, 7] },
  { theme: 'crypt', depths: [5, 6, 7] },
  { theme: 'marsh', depths: [5, 6, 7, 8] },
  { theme: 'hold', depths: [6, 7, 8, 9] },
  { theme: 'library', depths: [11, 12, 13] },
  { theme: 'ruin', depths: [12, 13, 14] },
];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

interface Floor {
  plan: FloorPlan;
  placed: PlacedMonster[];
  theme: ThemeId;
  depth: number;
}

function floors(): Floor[] {
  const out: Floor[] = [];
  for (const c of CASES) {
    for (const depth of c.depths) {
      for (const s of SEEDS) {
        const plan = generateFloor({ seed: floorSeed(s, depth), depth, theme: c.theme });
        out.push({ plan, theme: c.theme, depth, placed: buildEncounters(plan, MONSTERS, new Rng(hashSeed(floorSeed(s, depth), 'encounters'))) });
      }
    }
  }
  return out;
}

const saved = { ...CASTER_SCREEN };
afterEach(() => Object.assign(CASTER_SCREEN, saved));

const screensOf = (f: Floor): PlacedMonster[] => f.placed.filter((p) => p.screen !== undefined);
const roomsOf = (f: Floor): number[] => [...new Set(screensOf(f).map((p) => p.roomId))];

describe('caster screen (house rule)', () => {
  const ALL = floors();

  it('shows up now and then in ordinary combat rooms, at most one a floor, never before its first floor or in a boss room', () => {
    let rooms = 0;
    for (const f of ALL) {
      expect(roomsOf(f).length).toBeLessThanOrEqual(CASTER_SCREEN.maxPerFloor);
      expect(f.depth).toBeGreaterThanOrEqual(CASTER_SCREEN.fromDepth);
      for (const r of roomsOf(f)) {
        const room = f.plan.rooms.find((x) => x.id === r);
        expect(room?.role).toBe('combat');
        expect(f.placed.filter((p) => p.roomId === r).some((p) => p.swarm)).toBe(false);
      }
      rooms += roomsOf(f).length;
    }
    // About one combat room in eight, and one a floor at most: a tenth of these floors, give or take.
    expect(rooms).toBeGreaterThan(ALL.length * 0.04);
    expect(rooms).toBeLessThan(ALL.length * 0.6);
  });

  it('is one support caster behind three to eight weaker creatures of the theme', () => {
    for (const f of ALL) {
      for (const r of roomsOf(f)) {
        const members = f.placed.filter((p) => p.roomId === r);
        const casters = members.filter((p) => p.screen === 'caster');
        const screen = members.filter((p) => p.screen === 'screen');
        expect(casters).toHaveLength(1);
        expect(members).toHaveLength(1 + screen.length);
        expect(screen.length).toBeGreaterThanOrEqual(CASTER_SCREEN.minScreen);
        expect(screen.length).toBeLessThanOrEqual(CASTER_SCREEN.maxScreen);
        const cd = def((casters[0] as PlacedMonster).creature.defId);
        expect(tacticOf(cd)).toBe('controller');
        expect(cd.themes).toContain(f.theme);
        for (const p of screen) {
          const sd = def(p.creature.defId);
          expect(sd.themes).toContain(f.theme);
          expect(sd.xp).toBeLessThanOrEqual(cd.xp * CASTER_SCREEN.memberShare);
          expect(tacticOf(sd)).not.toBe('controller');
        }
      }
    }
  });

  it('prices the group like a swarm: its XP times the crowd multiplier stays within the room budget', () => {
    for (const f of ALL) {
      for (const r of roomsOf(f)) {
        const room = f.plan.rooms.find((x) => x.id === r);
        const budget = roomBudget(f.depth, 'combat', room?.distanceFromEntrance ?? 0, f.theme);
        const members = f.placed.filter((p) => p.roomId === r).map((p) => def(p.creature.defId));
        const xp = members.reduce((n, m) => n + m.xp, 0);
        expect(xp).toBeLessThanOrEqual(swarmXpCap(budget, members.length) * CASTER_SCREEN.budgetFactor + 1e-6);
        expect(xp * swarmMultiplier(members.length)).toBeLessThanOrEqual(budget * 1.5 * 1.1 * CASTER_SCREEN.budgetFactor + 1e-6);
      }
    }
  });

  it('puts the caster at the back of the room and the screen between it and the way in', () => {
    let screens = 0;
    for (const f of ALL) {
      const dist = walkDistances(f.plan);
      const dAt = (p: PlacedMonster): number => dist[p.creature.pos.y * f.plan.width + p.creature.pos.x] as number;
      for (const r of roomsOf(f)) {
        const members = f.placed.filter((p) => p.roomId === r);
        const caster = members.find((p) => p.screen === 'caster') as PlacedMonster;
        const screen = members.filter((p) => p.screen === 'screen');
        // No creature of the room stands much deeper in than the caster (a spare cell beside it may be a step or two farther).
        for (const p of members) expect(dAt(p)).toBeLessThanOrEqual(dAt(caster) + 2);
        // Most of the screen is nearer the entry than the caster, and close to it.
        const front = screen.filter((p) => dAt(p) < dAt(caster)).length;
        expect(front / screen.length).toBeGreaterThanOrEqual(0.5);
        for (const p of screen) expect(Math.max(Math.abs(p.creature.pos.x - caster.creature.pos.x), Math.abs(p.creature.pos.y - caster.creature.pos.y))).toBeLessThanOrEqual(8);
        // Everyone stands on their own cell.
        expect(new Set(members.map((p) => `${p.creature.pos.x},${p.creature.pos.y}`)).size).toBe(members.length);
        screens++;
      }
    }
    expect(screens).toBeGreaterThan(5);
  });

  it('is switchable: with `enabled` off (or chance 0) there is no screen and every floor is as before', () => {
    for (const mode of ['off', 'chance0'] as const) {
      if (mode === 'off') CASTER_SCREEN.enabled = false;
      else CASTER_SCREEN.chance = 0;
      const off = floors();
      Object.assign(CASTER_SCREEN, saved);
      expect(off.every((f) => screensOf(f).length === 0), mode).toBe(true);
      ALL.forEach((f, i) => {
        const g = off[i] as Floor;
        // A floor without a screen is identical; a floor with one differs only in that room (the other rooms are drawn the same).
        const mine = roomsOf(f);
        const keep = (p: PlacedMonster): boolean => !mine.includes(p.roomId);
        const key = (p: PlacedMonster): string => `${p.roomId}:${p.creature.defId}@${p.creature.pos.x},${p.creature.pos.y}`;
        expect(f.placed.filter(keep).map(key), `${mode} ${f.theme} ${f.depth}`).toEqual(g.placed.filter(keep).map(key));
        if (mine.length === 0) expect(f.placed.map(key)).toEqual(g.placed.map(key));
      });
    }
  });

  it('is deterministic', () => {
    const again = floors();
    expect(again.map((f) => f.placed.map((p) => `${p.creature.defId}@${p.creature.pos.x},${p.creature.pos.y}:${p.screen ?? ''}`))).toEqual(
      ALL.map((f) => f.placed.map((p) => `${p.creature.defId}@${p.creature.pos.x},${p.creature.pos.y}:${p.screen ?? ''}`)),
    );
  });
});

describe('caster screen pieces', () => {
  const eligible = (theme: ThemeId, depth: number): MonsterDef[] => MONSTERS.filter((m) => m.themes.includes(theme) && m.role !== 'boss' && m.cr <= depth);

  it('only controllers can be the caster, and never a boss or a creature too weak to matter', () => {
    const cs = screenCasters(eligible('hold', 7), 7, 1000, 0.12);
    expect(cs.length).toBeGreaterThan(0);
    for (const m of cs) {
      expect(tacticOf(m)).toBe('controller');
      expect(m.role).not.toBe('boss');
    }
    expect(screenCasters(eligible('hold', 7), 7, 100000, 0.12)).toHaveLength(0);
    expect(screenKinds(eligible('crypt', 6), 6).every((m) => (m.role === 'minion' || m.role === 'standard') && tacticOf(m) !== 'controller')).toBe(true);
  });

  it('buys a screen the room budget allows and nothing when it allows none', () => {
    const casters = [def('priest')];
    const kinds = [def('skeleton'), def('zombie')];
    const big = pickCasterScreen(casters, kinds, 'crypt', 6, 1500, 10, {}, new Rng(1));
    expect(big).not.toBeNull();
    expect(big?.caster.id).toBe('priest');
    expect(big?.screen.length).toBeGreaterThanOrEqual(3);
    expect(pickCasterScreen(casters, kinds, 'crypt', 6, 60, 10, {}, new Rng(1))).toBeNull();
    expect(pickCasterScreen(casters, kinds, 'crypt', 6, 1500, 3, {}, new Rng(1))).toBeNull(); // not enough places for three and the caster
    CASTER_SCREEN.budgetByDepth = [0];
    expect(pickCasterScreen(casters, kinds, 'crypt', 6, 1500, 10, {}, new Rng(1))).toBeNull();
  });

  it('places the caster at the far end and the screen in front of it', () => {
    const plan = generateFloor({ seed: floorSeed(3, 6), depth: 6, theme: 'crypt' });
    const room = plan.rooms.find((r) => r.role === 'combat') as FloorPlan['rooms'][number];
    const slots = [];
    for (let y = room.bounds.y0; y <= room.bounds.y1; y++) for (let x = room.bounds.x0; x <= room.bounds.x1; x++) if (plan.roomIds[y * plan.width + x] === room.id && plan.kinds[y * plan.width + x] === 1) slots.push({ pos: { x, y }, roomId: room.id, role: 'monster' as const });
    expect(placeScreen(plan, slots.slice(0, 3), 3)).toBeNull();
    expect(placeScreen(plan, [], 3)).toBeNull();
    const out = placeScreen(plan, slots, 4);
    expect(out).not.toBeNull();
    const dist = walkDistances(plan);
    const d = (p: { x: number; y: number }): number => dist[p.y * plan.width + p.x] as number;
    for (const s of slots) expect(d(s.pos)).toBeLessThanOrEqual(d((out as NonNullable<typeof out>).caster.pos));
    expect((out as NonNullable<typeof out>).screen).toHaveLength(4);
  });
});
