import { describe, expect, it } from 'vitest';
import { CellKind, type FloorPlan, type ThemeId } from '../core/types';
import { dressEncounters, familyOf } from './dress';
import { THEME_DRESS, VIGNETTES } from './dressData';
import { generateFloorReport } from './generate';
import { NEI4, NEI8 } from './grid';
import { PROP_OBSTACLE } from './obstacles';
import { PROP_BLOCKING, propAllowed, validateFloor } from './validate';

const THEMES: ThemeId[] = ['warrens', 'crypt', 'depths', 'sewers', 'fungal', 'hold', 'library', 'foundry', 'ice', 'forest', 'marsh', 'peaks', 'hell', 'lair', 'ruin', 'necropolis'];
const SEEDS = [3, 11];

const floors = THEMES.flatMap((theme) => SEEDS.map((seed, k) => ({ theme, seed, depth: 1 + ((seed * 7 + k * 9 + THEMES.indexOf(theme)) % 20) })));
const reports = new Map(floors.map((f) => [`${f.theme}:${f.seed}`, generateFloorReport(f)]));

describe('set dressing data', () => {
  it('every vignette piece names a known prop type', () => {
    for (const [id, v] of Object.entries(VIGNETTES)) {
      for (const p of v.pieces) {
        expect(PROP_BLOCKING[p.t], `${id}: ${p.t}`).toBeDefined();
        if (p.alt) expect(PROP_BLOCKING[p.alt], `${id}: ${p.alt}`).toBeDefined();
        // Only the parent may be required; a blocking piece needs a fallback for rooms that refuse blocking dressing.
        if (PROP_BLOCKING[p.t] && p.alt) expect(PROP_BLOCKING[p.alt], `${id}: alt of ${p.t} blocks`).toBe(false);
      }
      for (const t of v.scatter?.t ?? []) expect(PROP_BLOCKING[t], `${id} scatter: ${t}`).toBe(false);
    }
  });

  it('every theme has several purposes, each with vignettes it can actually place', () => {
    for (const theme of THEMES) {
      const td = THEME_DRESS[theme];
      expect(td.purposes.length, theme).toBeGreaterThanOrEqual(3);
      for (const p of td.purposes) {
        expect(p.v.length, `${theme}/${p.id}`).toBeGreaterThan(0);
        for (const id of p.v) {
          const v = VIGNETTES[id];
          expect(v, `${theme}/${p.id}: ${id}`).toBeDefined();
          const parent = v!.pieces[0]!;
          expect(propAllowed(theme, parent.t) || (parent.alt !== undefined && propAllowed(theme, parent.alt)), `${theme}/${p.id}: ${id} parent`).toBe(true);
        }
      }
      for (const t of td.touch) expect(propAllowed(theme, t), `${theme} touch ${t}`).toBe(true);
    }
  });
});

describe('set dressing on generated floors', () => {
  it('is deterministic by seed', () => {
    for (const f of floors.slice(0, 8)) {
      const a = generateFloorReport(f);
      const b = reports.get(`${f.theme}:${f.seed}`)!;
      expect(a.plan.props).toEqual(b.plan.props);
      expect(a.plan.rooms.map((r) => r.purpose)).toEqual(b.plan.rooms.map((r) => r.purpose));
      expect(a.plan.lights).toEqual(b.plan.lights);
    }
  });

  it('gives every room but the boss hall a purpose from its theme, and floors vary', () => {
    for (const f of floors) {
      const r = reports.get(`${f.theme}:${f.seed}`)!;
      if (r.fallback) continue;
      const ids = new Set(THEME_DRESS[f.theme].purposes.map((p) => p.id));
      for (const room of r.plan.rooms) {
        if (room.role === 'boss') expect(room.purpose, `${f.theme} boss`).toBeUndefined();
        else expect(ids.has(room.purpose ?? ''), `${f.theme} room ${room.id} ${room.purpose}`).toBe(true);
      }
      const purposes = new Set(r.plan.rooms.map((x) => x.purpose).filter(Boolean));
      expect(purposes.size, `${f.theme}:${f.seed} purposes`).toBeGreaterThanOrEqual(2);
      const levels = new Set(r.dress!.rooms.filter((x) => x.role === 'combat').map((x) => x.level));
      expect(levels.size, `${f.theme}:${f.seed} levels`).toBeGreaterThanOrEqual(2);
    }
  });

  it('respects each room budget and keeps the prop count close to the old litter', () => {
    for (const f of floors) {
      const r = reports.get(`${f.theme}:${f.seed}`)!;
      if (r.fallback) continue;
      for (const d of r.dress!.rooms) expect(d.placed, `${f.theme} room ${d.id}`).toBeLessThanOrEqual(d.budget);
      const w = r.plan.width;
      for (const d of r.dress!.rooms) {
        const inRoom = r.dress!.props.filter((p) => !p.type.startsWith('lm_') && r.plan.roomIds[p.pos.y * w + p.pos.x] === d.id).length;
        expect(inRoom, `${f.theme} room ${d.id} props`).toBeLessThanOrEqual(d.budget);
      }
      expect(r.dress!.props.length, `${f.theme}`).toBeLessThanOrEqual(r.dress!.stripped + 75);
    }
  });

  it('keeps the walk routes between doorways clear', () => {
    for (const f of floors) {
      const r = reports.get(`${f.theme}:${f.seed}`)!;
      if (r.fallback) continue;
      const w = r.plan.width;
      const route = new Set(r.dress!.rooms.flatMap((d) => d.route));
      for (const p of r.dress!.props) {
        const i = p.pos.y * w + p.pos.x;
        expect(route.has(i), `${f.theme}: ${p.type} at ${p.pos.x},${p.pos.y} on a walk route`).toBe(false);
        if (p.blocking && !p.scale) for (const [dx, dy] of NEI8) expect(route.has(i + dy * w + dx), `${f.theme}: blocking ${p.type} beside a route`).toBe(false);
      }
      // Each route reaches all of its room's doorways.
      for (const d of r.dress!.rooms) {
        const cells = new Set(d.route);
        if (cells.size === 0) continue;
        const start = d.route[0]!;
        const seen = new Set([start]);
        const q = [start];
        for (let h = 0; h < q.length; h++) {
          for (const [dx, dy] of NEI8) {
            const j = q[h]! + dy * w + dx;
            if (cells.has(j) && !seen.has(j)) {
              seen.add(j);
              q.push(j);
            }
          }
        }
        expect(seen.size, `${f.theme} room ${d.id} route connected`).toBe(cells.size);
      }
    }
  });

  it('adds no cover or hazard to fights: blocking dressing in combat and boss rooms only fills inner corners', () => {
    for (const f of floors) {
      const r = reports.get(`${f.theme}:${f.seed}`)!;
      if (r.fallback) continue;
      const { plan } = r;
      const w = plan.width;
      const kindAt = (x: number, y: number): number => plan.kinds[y * w + x] as number;
      const slots = plan.spawns.map((s) => s.pos);
      for (const p of r.dress!.props) {
        const role = plan.rooms[plan.roomIds[p.pos.y * w + p.pos.x] as number]?.role;
        expect(slots.some((s) => s.x === p.pos.x && s.y === p.pos.y), `${f.theme}: ${p.type} on a spawn slot`).toBe(false);
        if (!p.blocking || (role !== 'combat' && role !== 'boss') || p.type.startsWith('lm_')) continue; // landmarks have their own tests
        expect(PROP_OBSTACLE[p.type], `${f.theme}: hazardous ${p.type} in a fight`).toBeUndefined();
        const walls = NEI4.filter(([dx, dy]) => kindAt(p.pos.x + dx, p.pos.y + dy) === CellKind.Wall).length;
        expect(walls, `${f.theme}: blocking ${p.type} at ${p.pos.x},${p.pos.y} not in a corner`).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('every dressed floor is still valid', () => {
    for (const f of floors) {
      const r = reports.get(`${f.theme}:${f.seed}`)!;
      expect(validateFloor(r.plan), `${f.theme}:${f.seed}`).toEqual([]);
    }
  });
});

describe('encounter dressing', () => {
  const fam = (id: string, type = 'humanoid', immunities: string[] = []) => ({ id, type, immunities }) as Parameters<typeof familyOf>[0];

  it('sorts monsters into families', () => {
    expect(familyOf(fam('giant_spider', 'beast'))).toBe('spider');
    expect(familyOf(fam('ettercap', 'monstrosity'))).toBe('spider');
    expect(familyOf(fam('gray_ooze', 'ooze'))).toBe('ooze');
    expect(familyOf(fam('magma_mephit', 'elemental', ['fire']))).toBe('fire');
    expect(familyOf(fam('giant_rat', 'beast'))).toBe('beast');
    expect(familyOf(fam('wolf', 'beast'))).toBe('beast');
    expect(familyOf(fam('skeleton', 'undead'))).toBeNull();
  });

  it('dresses rooms after their monsters with flat props, deterministically, and the floor stays valid', () => {
    const cases: Array<[ThemeId, ReturnType<typeof fam>, string[], string[]]> = [
      ['warrens', fam('giant_spider', 'beast'), ['cobweb', 'husk'], ['spider_web']],
      ['sewers', fam('gray_ooze', 'ooze'), [], ['slime_toxic', 'slime_trail']],
      ['foundry', fam('magma_mephit', 'elemental', ['fire']), [], ['ember_burn', 'scorch_blast']],
      ['warrens', fam('giant_rat', 'beast'), ['bones', 'skull_pile'], ['claw_marks', 'blood_smear']],
    ];
    for (const [theme, def, types, decals] of cases) {
      const make = (): { plan: FloorPlan; added: number; props0: number; decals0: number } => {
        const plan = generateFloorReport({ seed: 5, depth: 3, theme }).plan;
        const monsters = plan.spawns.filter((s) => s.role !== 'chest').map((s) => ({ roomId: s.roomId, def, pos: s.pos }));
        const props0 = plan.props.length;
        const decals0 = plan.decals?.length ?? 0;
        return { plan, props0, decals0, added: dressEncounters(plan, monsters) };
      };
      const a = make();
      const b = make();
      expect(a.added, theme).toBeGreaterThan(0);
      expect(a.plan.props).toEqual(b.plan.props);
      expect(a.plan.decals).toEqual(b.plan.decals);
      const added = a.plan.props.slice(a.props0);
      const newDecals = (a.plan.decals ?? []).slice(a.decals0);
      expect(added.length + newDecals.length, theme).toBe(a.added);
      for (const d of newDecals) expect(decals, `${theme}: ${d.id}`).toContain(d.id);
      for (const p of added) {
        expect(types, `${theme}: ${p.type}`).toContain(p.type);
        expect(p.blocking).toBe(false);
        expect(a.plan.spawns.some((s) => s.pos.x === p.pos.x && s.pos.y === p.pos.y)).toBe(false);
      }
      expect(validateFloor(a.plan), theme).toEqual([]);
    }
  });
});
