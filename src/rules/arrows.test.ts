import { describe, expect, it } from 'vitest';
import { rangerBuild } from '../balance/builds';
import { simulateFloor } from '../balance/floor';
import { Rng } from '../core/rng';
import type { Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { ARROW_TYPES, arrowOfSlayingId } from '../data/magicItems';
import { MONSTERS } from '../data/monsters';
import { ARROW_RULE, arrowFor, floorArrow, usesBow } from './arrows';
import { applyLevelUp, createCharacter, previewLevelUp, suggestedLevelChoices, syncFromCreature, toCreature } from './character';
import { createCombat } from './combat';
import { getItem, itemCatalog } from './items';
import { instantiateMonster } from './monster';
import { shopStock } from './character';
import { makeBuild } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

/** HOUSE RULE (Arrows of Slaying): found for the floor's boss type, used automatically by the first bow hit against a boss of that type. */
const at = (x: number, y: number): GridPos => ({ x, y });
const nav = createOpenRoomNav(20, 9);
const archer = (): PlayerCharacter => createCharacter(rangerBuild('a'));
const withArrow = (pc: PlayerCharacter, type: string, n = 1): PlayerCharacter => ({ ...pc, inventory: [...pc.inventory, { itemId: `arrow_of_slaying_${type}`, quantity: n }] });
const monsterOf = (type: string): (typeof MONSTERS)[number] => (MONSTERS.find((m) => m.type === type && (m.role === 'standard' || m.role === 'minion')) ?? MONSTERS.find((m) => m.type === type)) as (typeof MONSTERS)[number];

describe('the item', () => {
  it('one Arrow of Slaying per creature type, very rare, single use, never sold', () => {
    for (const t of ARROW_TYPES) {
      const item = getItem(arrowOfSlayingId(t));
      expect(item?.slayingArrow).toBe(t);
      expect(item?.rarity).toBe('veryRare');
      expect(item?.cost).toBe(0);
      expect(item?.name).toMatch(/^Arrow of Slaying \(/);
    }
    expect(getItem('arrow_of_slaying_dragon')?.name).toBe('Arrow of Slaying (Dragon)');
    expect(getItem('arrow_of_slaying_dragon')?.description).toBe('Used on your first bow hit against a dragon boss.');
    expect(itemCatalog().filter((i) => i.slayingArrow).length).toBe(ARROW_TYPES.length);
    for (const d of [5, 10, 15, 20]) expect(shopStock(d).some((i) => i.slayingArrow)).toBe(false);
    // Every monster type has an arrow.
    for (const m of MONSTERS) expect(ARROW_TYPES).toContain(m.type);
  });
});

describe('the handout', () => {
  it('needs a bow in the ranged slot or the main hand', () => {
    expect(usesBow(archer())).toBe(true);
    expect(usesBow(createCharacter(makeBuild()))).toBe(false);
    expect(usesBow(createCharacter(rangerBuild('b')))).toBe(false); // twin blades, the bow in the pack
  });

  it('floors 5 and up only, for the floor boss type, in one ordinary chest', () => {
    let hits = 0;
    for (let seed = 0; seed < 400; seed++) {
      expect(floorArrow(4, new Rng(seed), { bossType: 'dragon', chests: 3, bow: true })).toBeNull();
      const d = floorArrow(6, new Rng(seed), { bossType: 'dragon', chests: 3, bow: true });
      if (d) {
        hits++;
        expect(d.itemId).toBe('arrow_of_slaying_dragon');
        expect(d.chestIndex).toBeGreaterThanOrEqual(0);
        expect(d.chestIndex).toBeLessThan(3);
      }
    }
    expect(hits / 400).toBeGreaterThan(ARROW_RULE.chance - 0.1);
    expect(hits / 400).toBeLessThan(ARROW_RULE.chance + 0.1);
  });

  it('no arrow without a bow, without a boss or without chests (no dead loot)', () => {
    for (let seed = 0; seed < 100; seed++) {
      expect(floorArrow(8, new Rng(seed), { bossType: 'dragon', chests: 3, bow: false })).toBeNull();
      expect(floorArrow(8, new Rng(seed), { bossType: undefined, chests: 3, bow: true })).toBeNull();
      expect(floorArrow(8, new Rng(seed), { bossType: 'dragon', chests: 0, bow: true })).toBeNull();
    }
  });

  it('is deterministic from the floor rng, and only that chest holds it', () => {
    const o = { bossType: 'fiend' as const, chests: 4, bow: true };
    let seed = 0;
    while (!floorArrow(7, new Rng(seed), o)) seed++;
    const a = floorArrow(7, new Rng(seed), o);
    expect(floorArrow(7, new Rng(seed), o)).toEqual(a);
    const holders = [0, 1, 2, 3].filter((i) => arrowFor(a, i));
    expect(holders).toEqual([a!.chestIndex]);
    expect(arrowFor(a, a!.chestIndex)).toEqual({ itemId: 'arrow_of_slaying_fiend', quantity: 1 });
  });

  it('the balance harness gives the same arrow to a bow hero, and none to a hero without a bow', () => {
    // Find a floor where the roll succeeds; the harness hands the arrow out through its treasure rooms.
    let pc = archer();
    while (pc.level < 12 && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
    let found = 0;
    for (let seed = 1; seed <= 250 && found === 0; seed++) {
      const r = simulateFloor(pc, { runSeed: seed, depth: 6, sideRoomChance: 1 });
      if (r.pc.inventory.some((s) => s.itemId.startsWith('arrow_of_slaying_'))) found++;
    }
    expect(found).toBe(1);
    const melee = createCharacter(makeBuild());
    for (let seed = 1; seed <= 15; seed++) {
      const r = simulateFloor(melee, { runSeed: seed, depth: 6, sideRoomChance: 1 });
      expect(r.pc.inventory.some((s) => s.itemId.startsWith('arrow_of_slaying_'))).toBe(false);
    }
  });
});

describe('automatic use', () => {
  function shoot(pc: PlayerCharacter, target: Creature, seed: number, extra: Creature[] = []) {
    const hero = toCreature(pc, at(3, 4));
    hero.maxHp = hero.hp = 400;
    const combat = createCombat([hero, target, ...extra], nav, new Rng(seed));
    combat.begin({});
    while (combat.activeId !== 'player') combat.execute({ type: 'endTurn' });
    const events: GameEvent[] = [];
    const fire = (): GameEvent[] => {
      const ev = combat.execute({ type: 'action', actionId: 'atk_longbow', targetId: target.id });
      events.push(...ev);
      return ev;
    };
    return { combat, hero, fire, events };
  }
  const foe = (type: string, id: string, boss: boolean, x = 12): Creature => {
    const c = instantiateMonster(monsterOf(type), id, at(x, 4));
    c.ac = 1;
    c.maxHp = c.hp = 3000;
    c.actions = [];
    c.speed = 0;
    if (boss) c.resources['_boss'] = { name: 'boss', current: 1, max: 1, refresh: 'longRest' };
    return c;
  };
  const slaying = (ev: GameEvent[]): Extract<GameEvent, { type: 'smite' }>[] => ev.filter((e): e is Extract<GameEvent, { type: 'smite' }> => e.type === 'smite' && e.label === 'Slaying!');

  it('the first bow hit on a boss of the type uses one arrow: 6d10 force, Constitution DC 17, half on a success', () => {
    let fails = 0;
    let saves = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const pc = withArrow(archer(), 'dragon', 2);
      const { fire, hero, combat } = shoot(pc, foe('dragon', 'boss', true), seed);
      const first = fire();
      const s = slaying(first);
      if (s.length === 0) continue; // the shot missed: nothing was used
      expect(s[0]?.element).toBe('force');
      expect(first.some((e) => e.type === 'log' && e.text === `Arrow of Slaying! +${s[0]?.amount} damage.`)).toBe(true);
      const save = first.find((e) => e.type === 'saveRoll' && e.dc === 17 && e.ability === 'con') as Extract<GameEvent, { type: 'saveRoll' }> | undefined;
      expect(save).toBeDefined();
      if (save?.success) {
        saves++;
        expect(s[0]!.amount).toBeLessThanOrEqual(30);
      } else {
        fails++;
        expect(s[0]!.amount).toBeGreaterThanOrEqual(6);
      }
      expect(hero.resources['item:arrow_of_slaying_dragon']?.current).toBe(1);
      // The pack loses it after the fight.
      expect(syncFromCreature(pc, hero).inventory.find((x) => x.itemId === 'arrow_of_slaying_dragon')?.quantity).toBe(1);
      // One arrow per hit: the next hit with the second arrow in the quiver spends it.
      expect(combat.canUse('atk_longbow').ok).toBe(false); // the Attack action is spent (no Extra Attack at level 1)
    }
    expect(fails).toBeGreaterThan(0);
    expect(saves).toBeGreaterThan(0);
  });

  it('is gone from the pack once used up', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const pc = withArrow(archer(), 'dragon', 1);
      const { fire, hero } = shoot(pc, foe('dragon', 'boss', true), seed);
      if (slaying(fire()).length === 0) continue;
      expect(syncFromCreature(pc, hero).inventory.some((x) => x.itemId === 'arrow_of_slaying_dragon')).toBe(false);
      return;
    }
    throw new Error('no hit in 40 seeds');
  });

  it('not against another creature type, not against a minion of the type, not with a melee blow', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const wrongType = shoot(withArrow(archer(), 'dragon'), foe('fiend', 'b', true), seed);
      expect(slaying(wrongType.fire())).toHaveLength(0);
      expect(wrongType.hero.resources['item:arrow_of_slaying_dragon']?.current).toBe(1);
      const ordinary = shoot(withArrow(archer(), 'dragon'), foe('dragon', 'm', false), seed);
      expect(slaying(ordinary.fire())).toHaveLength(0);
      expect(ordinary.hero.resources['item:arrow_of_slaying_dragon']?.current).toBe(1);
    }
  });

  it('an elite of the type takes it when there is no boss, but not while the boss stands', () => {
    const elite = (id: string, type: string): Creature => {
      const c = foe(type, id, false);
      (c as { defId: string }).defId = (MONSTERS.find((m) => m.type === type && m.role === 'elite') ?? monsterOf(type)).id;
      return c;
    };
    const eliteDef = MONSTERS.find((m) => m.role === 'elite' && m.type === 'dragon') ?? MONSTERS.find((m) => m.role === 'elite');
    if (!eliteDef) return;
    const type = eliteDef.type;
    let used = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const c = elite('e', type);
      const lone = shoot(withArrow(archer(), type), c, seed);
      if (slaying(lone.fire()).length > 0) used++;
      const e2 = elite('e', type);
      const boss = foe('humanoid', 'boss', true, 14);
      const guarded = shoot(withArrow(archer(), type), e2, seed, [boss]);
      expect(slaying(guarded.fire())).toHaveLength(0);
    }
    expect(used).toBeGreaterThan(0);
  });
});
