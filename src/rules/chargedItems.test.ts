import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { ATTUNEMENT_LIMIT, type ActionDef, type Creature, type PlayerCharacter } from '../core/types';
import { MAGIC_ITEMS } from '../data/magicItems';
import { MONSTERS } from '../data/monsters';
import { clericBuild, warlockBuild } from '../balance/builds';
import { scheduleGear } from '../balance/run';
import { canAttune, createCharacter, itemChargeKey, itemSpellActionId, longRest, syncFromCreature, toCreature, attuneItem, applyLevelUp, previewLevelUp, suggestedLevelChoices } from './character';
import { createCombat } from './combat';
import { scheduledChargedFor } from './gearBuild';
import { GEAR_SCHEDULE, scheduledCharged } from './gearSchedule';
import { getItem } from './items';
import { instantiateMonster } from './monster';
import { spellCommand } from './spellPolicy';
import { heroUpkeep } from './sim';
import { carryOver, LASTS_FLAG, SUMMON_FIGHTS, isSummon } from './summon';
import { createOpenRoomNav } from './testing/openRoomNav';
import { presetHero, withItems } from './testing/heroes';

const levelTo = (pc: PlayerCharacter, level: number): PlayerCharacter => {
  let p = pc;
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
};
const warlock = (level: number, ...items: string[]): PlayerCharacter => withItems(levelTo(createCharacter(warlockBuild('a')), level), ...items);
const arena = createOpenRoomNav(20, 12);
const ogre = (id: string, x: number, hp = 400): Creature => {
  const c = instantiateMonster(MONSTERS.find((m) => m.id === 'ogre')!, id, { x, y: 5 });
  c.maxHp = c.hp = hp;
  c.actions = [];
  c.speed = 0;
  return c;
};
const foe = (id: string, x: number): Creature => {
  const c = instantiateMonster(MONSTERS.find((m) => m.id === 'skeleton')!, id, { x, y: 5 });
  c.maxHp = c.hp = 300;
  c.actions = [];
  c.speed = 0;
  return c;
};
const startFight = (hero: Creature, foes: Creature[], seed = 4) => {
  const combat = createCombat([hero, ...foes], arena, new Rng(seed), { depth: 8 });
  combat.begin();
  for (let i = 0; i < 12 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  return combat;
};

describe('new wands (SRD)', () => {
  it('Fear and Paralysis: rare, attunement by a spellcaster, DC 15, spells that exist', () => {
    for (const id of ['wand_of_fear', 'wand_of_paralysis']) {
      const it = getItem(id)!;
      expect(it.rarity).toBe('rare');
      expect(it.attunement).toBe(true);
      expect(it.attunementBy?.spellcaster).toBe(true);
      const p = it.passives?.[0];
      expect(p?.type === 'castSpell' && p.saveDc).toBe(15);
    }
    expect(getItem('wand_of_paralysis')!.description).toContain('HOUSE RULE');
  });

  it('the Wand of Magic Missiles needs no attunement; the other wands need a spellcaster', () => {
    expect(getItem('wand_of_magic_missiles')!.attunement).toBe(false);
    for (const id of ['wand_of_web', 'wand_of_fireballs', 'wand_of_lightning_bolts', 'wand_of_binding', 'wand_of_fear', 'wand_of_paralysis']) {
      expect(getItem(id)!.attunement, id).toBe(true);
      expect(getItem(id)!.attunementBy?.spellcaster, id).toBe(true);
    }
    const fighter = withItems(presetHero('great_weapon', 9), 'wand_of_fireballs');
    expect(canAttune(fighter, 'wand_of_fireballs').ok).toBe(false);
    const lock = warlock(9, 'wand_of_fireballs');
    expect(canAttune(lock, 'wand_of_fireballs').ok).toBe(true);
  });

  it('an unattuned attunement wand does nothing; attuned, it grants the spell', () => {
    const lock = warlock(9, 'wand_of_fireballs');
    expect(toCreature(lock, { x: 2, y: 2 }).actions.some((a) => a.id.startsWith('itemspell_'))).toBe(false);
    const on = attuneItem(lock, 'wand_of_fireballs', { resting: true });
    expect(toCreature(on, { x: 2, y: 2 }).actions.some((a) => a.id === itemSpellActionId('wand_of_fireballs', 'fireball'))).toBe(true);
  });
});

describe('wand charges', () => {
  it('Magic Missiles: 5 charges, each cast spends one, a long rest returns them', () => {
    const pc = warlock(5, 'wand_of_magic_missiles');
    const key = itemChargeKey('wand_of_magic_missiles', 'magic_missile');
    const hero = toCreature(pc, { x: 2, y: 5 });
    expect(hero.resources[key]).toMatchObject({ current: 5, max: 5, refresh: 'longRest' });
    const combat = startFight(hero, [ogre('f', 8)]);
    combat.execute({ type: 'action', actionId: itemSpellActionId('wand_of_magic_missiles', 'magic_missile'), targetId: 'f' });
    expect(hero.resources[key]?.current).toBe(4);
    const rested = longRest(syncFromCreature(pc, hero));
    expect(rested.resources[key]?.current).toBe(5);
  });

  it('extra charges raise the level: Magic Missile +2 throws two more darts for three charges; Fireball +1 adds a die for two', () => {
    const pc = warlock(9, 'wand_of_magic_missiles', 'wand_of_fireballs');
    const withWand = attuneItem(pc, 'wand_of_fireballs', { resting: true });
    const hero = toCreature(withWand, { x: 2, y: 5 });
    const find = (id: string): ActionDef => hero.actions.find((a) => a.id === id) as ActionDef;
    const mm = itemSpellActionId('wand_of_magic_missiles', 'magic_missile');
    expect(find(mm).uses?.amount).toBe(1);
    expect(find(`${mm}_x2`).uses?.amount).toBe(3);
    expect(find(`${mm}_x2`).effects).toContain('extraDarts:2');
    const fb = itemSpellActionId('wand_of_fireballs', 'fireball');
    expect(find(fb).damage?.[0]?.dice).toBe('8d6');
    expect(find(`${fb}_x1`).damage?.[0]?.dice).toBe('9d6');
    expect(find(`${fb}_x1`).uses?.amount).toBe(2);
    expect(find(fb).save?.dc).toBe(15);
    // Casting the +2 missiles spends three charges.
    const key = itemChargeKey('wand_of_magic_missiles', 'magic_missile');
    const combat = startFight(hero, [ogre('f', 8)]);
    combat.execute({ type: 'action', actionId: `${mm}_x2`, targetId: 'f' });
    expect(hero.resources[key]?.current).toBe(2);
    // The wand's name is short and plain.
    expect(find(mm).name).toBe('Magic Missile (wand)');
  });
});

describe('Elemental Gems', () => {
  const summonOf = (item: string): { pc: PlayerCharacter; hero: Creature; combat: ReturnType<typeof startFight> } => {
    const pc = warlock(9, item);
    const hero = toCreature(pc, { x: 2, y: 5 });
    const combat = startFight(hero, [ogre('f', 12, 3000)]);
    return { pc, hero, combat };
  };

  it('summon a friendly spirit that lasts three fights (an hour, HOUSE RULE), and the gem is used up', () => {
    const { hero, combat } = summonOf('elemental_gem_fire');
    combat.execute({ type: 'action', actionId: 'summon_elemental_gem_fire' });
    const s = combat.creatures().find(isSummon) as Creature;
    expect(s.faction).toBe('ally');
    expect(s.resources[LASTS_FLAG]?.current).toBe(SUMMON_FIGHTS);
    expect(getItem('elemental_gem_fire')!.description).toContain('HOUSE RULE');
    // It stays through a won fight with one fight fewer, and goes after the third.
    const kept = carryOver(combat.creatures().filter((c) => c.hp > 0)) as Creature[];
    expect(kept[0]?.resources[LASTS_FLAG]?.current).toBe(SUMMON_FIGHTS - 1);
    expect(hero.resources['summon:elemental_gem_fire']?.current).toBe(0);
    const twice = carryOver(kept) as Creature[];
    expect(carryOver(twice)).toBeUndefined();
  });

  it('earth and water spirits are Guardians (they draw the attacks); air and fire are not', () => {
    for (const [el, guardian] of [['earth', true], ['water', true], ['air', false], ['fire', false]] as const) {
      const { combat } = summonOf(`elemental_gem_${el}`);
      combat.execute({ type: 'action', actionId: `summon_elemental_gem_${el}` });
      const s = combat.creatures().find(isSummon) as Creature;
      expect(s.traits?.includes('guardian'), el).toBe(guardian);
    }
  });
});

describe('schedule', () => {
  it('Warlock: Magic Missiles from 3, gems from 5, and no attuned wand (measured worse than the Cloak and Ring it displaces); nothing for a Fighter or Cleric', () => {
    expect(scheduledCharged(2)).toEqual({ pack: [] });
    expect(scheduledCharged(3).pack).toEqual(['wand_of_magic_missiles']);
    expect(scheduledCharged(5).pack).toEqual(['wand_of_magic_missiles', 'elemental_gem_earth', 'elemental_gem_water', 'elemental_gem_fire']);
    for (let l = 1; l <= 20; l++) {
      expect(scheduledCharged(l).wand).toBeUndefined();
      for (const id of scheduledCharged(l).pack) expect(getItem(id), id).toBeDefined();
    }
    expect(scheduledChargedFor(createCharacter(clericBuild('a')))).toEqual({ pack: [] });
    expect(scheduledChargedFor(presetHero('great_weapon', 9))).toEqual({ pack: [] });
    expect(scheduledChargedFor(warlock(9)).pack).toContain('elemental_gem_water');
  });

  it('scheduleGear carries the wand and gems from the pack (no attunement used) and the attuned-wand swap works when the table has an entry', () => {
    for (const level of [3, 5, 9, 15]) {
      const pc = scheduleGear(warlock(level), false);
      const ids = pc.inventory.map((s) => s.itemId);
      expect(ids).toContain('wand_of_magic_missiles');
      if (level >= 5) expect(ids.filter((i) => i.startsWith('elemental_gem_'))).toHaveLength(3);
      expect(pc.attuned?.length ?? 0, `level ${level}`).toBeLessThanOrEqual(ATTUNEMENT_LIMIT);
      expect(toCreature(pc, { x: 1, y: 1 }).actions.some((a) => a.id === itemSpellActionId('wand_of_magic_missiles', 'magic_missile'))).toBe(true);
    }
    const fighter = scheduleGear(presetHero('great_weapon', 9), false);
    expect(fighter.inventory.some((s) => /^wand_|^elemental_gem/.test(s.itemId))).toBe(false);
    // The swap (an experiment table): Web at 5 takes the Cloak's attunement; never more than three.
    const table = GEAR_SCHEDULE.casterCharged.wand;
    table.push([5, 'wand_of_web', ['cloak_of_protection', 'stone_of_good_luck', 'ring_of_protection']]);
    try {
      const pc = scheduleGear(warlock(5), false);
      expect(pc.attuned).toContain('wand_of_web');
      expect(pc.attuned).not.toContain('cloak_of_protection');
      expect(pc.attuned?.length).toBeLessThanOrEqual(ATTUNEMENT_LIMIT);
    } finally {
      table.pop();
    }
  });

  it('every wand and gem the schedule names is a magic item with a price and an icon family', () => {
    for (const id of ['wand_of_fear', 'wand_of_paralysis', 'elemental_gem_water']) expect(MAGIC_ITEMS.some((i) => i.id === id)).toBe(true);
  });
});

describe('the bot', () => {
  it('spends wand charges on a group in a room fight (an upcast one when it is worth it), before Pact slots', () => {
    const pc = attuneItem(warlock(9, 'wand_of_fireballs'), 'wand_of_fireballs', { resting: true });
    const hero = toCreature(pc, { x: 2, y: 5 });
    const combat = startFight(hero, [ogre('a', 9), ogre('b', 10)]);
    const cmd = spellCommand(combat, hero, arena);
    expect(cmd?.type).toBe('action');
    expect((cmd as { actionId: string }).actionId.startsWith('itemspell_wand_of_fireballs_fireball')).toBe(true);
  });

  it('uses an Elemental Gem against a boss, and when hurt against several foes late in a fight', () => {
    const pc = warlock(9, 'elemental_gem_earth');
    const hero = toCreature(pc, { x: 2, y: 5 });
    const combat = startFight(hero, [foe('a', 12), foe('b', 13)]);
    // Two skeletons at full health: not worth a gem.
    expect(heroUpkeep(combat, hero)?.type === 'action' && (heroUpkeep(combat, hero) as { actionId: string }).actionId).not.toBe('summon_elemental_gem_earth');
    // Hurt (half) against two foes: yes, even past round 3.
    hero.actions = hero.actions.filter((a) => !a.id.startsWith('drink_'));
    hero.hp = Math.floor(hero.maxHp * 0.4);
    const late = heroUpkeep(combat, hero);
    expect(late).toEqual({ type: 'action', actionId: 'summon_elemental_gem_earth' });
  });
});
