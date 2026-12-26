import { describe, expect, it } from 'vitest';
import { Rng, floorSeed } from '../core/rng';
import { themeForDepth } from '../core/themes';
import type { Creature, GameEvent, GridPos } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { createNavGrid, generateFloor } from '../gen';
import { runAiTurn } from './ai';
import { createCombat } from './combat';
import { buildEncounters } from './encounters';
import { LOOKOUTS } from './lookouts';
import { instantiateMonster } from './monster';
import { buildObjective, planObjectives, type ObjectiveSpec } from './objectives';
import { createOpenRoomNav } from './testing/openRoomNav';

const nav = createOpenRoomNav(40, 14);
const mob = (id: string, name: string, x: number, y: number): Creature => instantiateMonster(MONSTERS.find((m) => m.id === id)!, name, { x, y });
const has = (ev: GameEvent[], fx: string): boolean => ev.some((e) => e.type === 'objective' && e.fx === fx);

function fight(prepare?: (a: Creature, b: Creature) => void) {
  const h = mob('bandit', 'player', 3, 6);
  h.faction = 'player';
  h.hp = h.maxHp = 500;
  const a = mob('bandit', 'a', 12, 5);
  const b = mob('bandit', 'b', 12, 8);
  const help = mob('ogre', 'help', 38, 6);
  prepare?.(a, b);
  const gong: GridPos = { x: 28, y: 6 };
  const objective: ObjectiveSpec = { kind: 'alarm', runnerId: 'a', lookouts: ['a', 'b'], gong, joiners: [help], entries: [{ x: 26, y: 6 }], delay: 1 };
  const combat = createCombat([h, a, b], nav, new Rng(4), { objective, morale: true });
  const ev = combat.begin();
  const play = (until: () => boolean): void => {
    for (let i = 0; i < 80 && !combat.isOver && !until(); i++) ev.push(...(combat.activeId === 'player' ? combat.execute({ type: 'endTurn' }) : runAiTurn(combat, nav)));
  };
  return { combat, ev, a, b, help, play };
}

describe('lookouts', () => {
  it('all of them run at once, and one that gets through brings the next room', () => {
    const f = fight();
    expect(f.combat.objective?.priorityIds.sort()).toEqual(['a', 'b']);
    f.play(() => has(f.ev, 'ring'));
    expect(f.a.pos.x).toBeGreaterThan(20);
    expect(f.b.pos.x).toBeGreaterThan(20);
    f.play(() => f.ev.some((e) => e.type === 'join'));
    expect(f.ev.some((e) => e.type === 'join' && e.creatureId === 'help')).toBe(true);
  });

  it('one falls and the other still runs; it does not flee the fight like a beaten group', () => {
    const f = fight((a) => { a.hp = 0; a.dead = true; });
    f.b.hp = 1;
    expect(f.combat.objective?.priorityIds).toEqual(['b']);
    f.play(() => has(f.ev, 'ring'));
    expect(has(f.ev, 'ring')).toBe(true);
    expect(f.ev.some((e) => e.type === 'escape')).toBe(false);
  });

  it('floors post them next to an ordinary fight, two weak ones who can speak, and the fight takes them up', () => {
    let rooms = 0;
    for (let seed = 1; seed <= 25; seed++) for (const depth of [5, 9, 14]) {
      const plan = generateFloor({ seed: floorSeed(seed, depth), depth, theme: themeForDepth(depth) });
      const placed = buildEncounters(plan, MONSTERS, new Rng(seed));
      const floorNav = createNavGrid(plan);
      const plans = planObjectives(plan, placed, (c) => MONSTERS.find((m) => m.id === c.defId), floorNav, new Rng(seed));
      const ids = [...new Set(placed.filter((m) => m.lookout).map((m) => m.roomId))];
      expect(ids.length).toBeLessThanOrEqual(LOOKOUTS.maxPerFloor);
      for (const id of ids) {
        const here = placed.filter((m) => m.roomId === id);
        expect(here.length).toBeLessThanOrEqual(LOOKOUTS.count[1]);
        const p = plans.get(id);
        if (p?.kind !== 'alarm') continue;
        rooms++;
        const spec = buildObjective(plan, floorNav, plans, here, placed, () => false);
        expect(spec).toMatchObject({ kind: 'alarm', lookouts: here.map((m) => m.creature.id) });
        expect(placed.some((m) => m.roomId === p.joinRoom && m.lookout)).toBe(false);
      }
    }
    expect(rooms).toBeGreaterThan(10);
  });
});
