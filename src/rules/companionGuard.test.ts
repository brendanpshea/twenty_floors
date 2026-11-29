import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CombatApi, Creature, GameEvent, GridPos, MonsterDef, NavGrid } from '../core/types';
import { heroBuild } from '../balance/builds';
import { applyLevelUp, createCharacter, suggestedLevelChoices, toCreature } from './character';
import { createCompanion, requireCompanion } from './companion';
import { runCompanionTurn } from './companionAi';
import { expertStance } from './expertPolicy';
import { resetItemCatalog, setItemCatalog } from './items';
import { instantiateMonster } from './monster';
import { coverBonusFor } from './terrain';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon, startCombat } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { chebyshev } from './util';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

function hero(x: number, y: number): Creature {
  let pc = createCharacter(makeBuild({ speciesId: 'dwarf', backgroundId: 'soldier', choices: { fightingStyle: 'defense', startingKit: 'a' } }));
  while (pc.level < 8) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  const c = toCreature(pc, { x, y });
  delete c.resources['_savageAttacker'];
  delete c.resources['lastStand'];
  return c;
}
const comp = (id: string, x: number, y: number): Creature => createCompanion(requireCompanion(id), 8, undefined, { x, y });
const dummy = (id: string, x: number, y: number, over: Partial<MonsterDef> = {}): Creature => {
  const c = instantiateMonster(mon({ id, name: id, hp: 400, ac: 5, actions: [], ...over }), id, { x, y });
  c.hp = c.maxHp = over.hp ?? 400;
  return c;
};
function field(creatures: Creature[], grid: NavGrid): CombatApi {
  return startCombat(creatures, grid, new ScriptedRng(3), 'companion');
}
const open = createOpenRoomNav(16, 10);
const door = (): NavGrid => {
  const walls: GridPos[] = [];
  for (let y = 0; y < 10; y++) if (y !== 5) walls.push({ x: 8, y });
  return createOpenRoomNav(16, 10, { walls });
};
const used = (ev: GameEvent[]): string[] => ev.flatMap((e) => (e.type === 'actionUsed' ? [e.actionId] : []));

describe('guard stance', () => {
  it("takes the chokepoint on the enemies' way to the hero", () => {
    const dog = comp('blink_dog', 4, 5);
    const h = hero(6, 5);
    const nav = door();
    const combat = field([dog, h, dummy('f', 13, 5)], nav);
    runCompanionTurn(combat, nav, 'guard');
    expect(dog.pos).toEqual({ x: 8, y: 5 });
  });

  it('holds the cell and does not chase', () => {
    const dog = comp('blink_dog', 4, 5);
    const h = hero(3, 5);
    const combat = field([dog, h, dummy('f', 13, 5)], open);
    const ev = runCompanionTurn(combat, open, 'guard');
    expect(chebyshev(dog.pos, h.pos)).toBeLessThanOrEqual(3);
    expect(used(ev)).not.toContain('blink');
    expect(chebyshev(dog.pos, { x: 13, y: 5 })).toBeGreaterThan(5);
  });

  it('without a chokepoint stands next to the hero on the enemy side', () => {
    const dog = comp('blink_dog', 1, 1);
    const h = hero(5, 5);
    const combat = field([dog, h, dummy('f', 12, 5)], open);
    runCompanionTurn(combat, open, 'guard');
    expect(chebyshev(dog.pos, h.pos)).toBe(1);
    expect(dog.pos.x).toBeGreaterThan(h.pos.x);
  });

  it('follows the hero when it moves', () => {
    const dog = comp('blink_dog', 3, 5);
    const h = hero(12, 5);
    const combat = field([dog, h, dummy('f', 15, 8)], open);
    runCompanionTurn(combat, open, 'guard');
    expect(chebyshev(dog.pos, h.pos)).toBeLessThanOrEqual(3);
  });

  it('Dodges when three enemies are adjacent or it is below 35%, otherwise fights', () => {
    const swarm = comp('blink_dog', 5, 5);
    const c1 = field([swarm, hero(4, 5), dummy('a', 6, 4), dummy('b', 6, 5), dummy('c', 6, 6)], open);
    expect(used(runCompanionTurn(c1, open, 'guard'))).toContain('dodge');
    const hurt = comp('blink_dog', 5, 5);
    hurt.hp = Math.floor(hurt.maxHp * 0.3);
    const c2 = field([hurt, hero(4, 5), dummy('a', 6, 5)], open);
    expect(used(runCompanionTurn(c2, open, 'guard'))).toContain('dodge');
    const fine = comp('blink_dog', 5, 5);
    const c3 = field([fine, hero(4, 5), dummy('a', 6, 5)], open);
    const ev = used(runCompanionTurn(c3, open, 'guard'));
    expect(ev).not.toContain('dodge');
    expect(ev.length).toBeGreaterThan(0);
  });
});

describe('creature half cover', () => {
  const at = (id: string, x: number, y: number): Creature => dummy(id, x, y);
  const nav = createOpenRoomNav(16, 10);
  it('a creature in the line gives the target half cover, both ways', () => {
    const a = at('a', 3, 3);
    const b = at('b', 9, 3);
    const mid = at('m', 6, 3);
    expect(coverBonusFor(nav, [a, b, mid], a.pos, b.pos, [a.id, b.id])).toBe(2);
    expect(coverBonusFor(nav, [a, b, mid], b.pos, a.pos, [a.id, b.id])).toBe(2);
  });
  it('a creature next to the attacker gives none (shooting over your front line)', () => {
    const a = at('a', 3, 3);
    const b = at('b', 9, 3);
    const front = at('f', 4, 3);
    expect(coverBonusFor(nav, [a, b, front], a.pos, b.pos, [a.id, b.id])).toBe(0);
    // ...but the one next to the target still counts.
    expect(coverBonusFor(nav, [a, b, front], b.pos, a.pos, [a.id, b.id])).toBe(2);
  });
});

describe('expert stance', () => {
  it('picks guard for a ranged hero, the role stance otherwise', () => {
    const ranger = createCharacter(heroBuild('c'));
    const melee = createCharacter(heroBuild('a'));
    expect(expertStance('blink_dog', melee)).toBe('close');
    expect(expertStance('pseudodragon')).toBe('back');
    expect(expertStance('blink_dog', ranger)).toBe('guard');
  });
});
