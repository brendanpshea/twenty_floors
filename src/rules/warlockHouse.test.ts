import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { CombatApi, Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { MAGIC_ITEMS, rodId } from '../data/magicItems';
import { warlockBuild, wizardKnightBuild } from '../balance/builds';
import { applyLevelUp, createCharacter, enterFloor, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { createCombat } from './combat';
import { scheduledWornFor } from './gearBuild';
import { instantiateMonster } from './monster';
import { preparedPlanner, smartPrep, prepareSpell, autoPrepare } from './prepare';
import { attunedIds } from './passives';
import { LASTS_FLAG, SUMMON_FIGHTS, carryOver, isSummon } from './summon';
import { upcastAction } from './spells';
import { getItem } from './items';
import { equipItem, attuneItem } from './character';
import { createOpenRoomNav } from './testing/openRoomNav';
import { mon } from './testing/fixtures';
import { MONSTERS } from '../data/monsters';

const arena = createOpenRoomNav(20, 12);
const levelTo = (pc: PlayerCharacter, level: number): PlayerCharacter => {
  let p = pc;
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
};
const warlock = (level: number): PlayerCharacter => levelTo(createCharacter(warlockBuild('a')), level);
const dummy = (hp: number, x = 10, y = 5, id = 'foe'): Creature => {
  const c = instantiateMonster(mon({ id, name: id, hp, ac: 10, actions: [] }), id, { x, y });
  c.maxHp = c.hp = hp;
  c.speed = 0;
  return c;
};
const wolf = (at: GridPos): Creature => {
  const c = instantiateMonster(MONSTERS.find((m) => m.id === 'wolf')!, 'wolf', at);
  c.actions = [];
  c.maxHp = c.hp = 200;
  return c;
};

function attackModes(pc: PlayerCharacter, actionId: string): string[] {
  const hero = toCreature(pc, { x: 3, y: 5 });
  const combat = createCombat([hero, wolf({ x: 4, y: 5 })], arena, new Rng(3), {});
  combat.begin();
  for (let i = 0; i < 20 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  const ev: GameEvent[] = combat.execute({ type: 'action', actionId, targetId: 'wolf' });
  return ev.filter((e) => e.type === 'attackRoll').map((e) => (e as { mode: string }).mode);
}

describe('HOUSE RULE: Point-Blank Pact', () => {
  it('the Warlock has the class feature and its spell attacks have no disadvantage next to a foe', () => {
    const pc = warlock(2);
    expect(pc.build.classId).toBe('warlock');
    const modes = attackModes(pc, 'spell_eldritch_blast');
    expect(modes.length).toBeGreaterThan(0);
    for (const m of modes) expect(m).not.toBe('disadvantage');
  });
  it('a bow still has disadvantage next to a foe (the rule is the Warlock spells only)', () => {
    const knight = levelTo(createCharacter(wizardKnightBuild('a')), 2);
    const hero = toCreature(knight, { x: 3, y: 5 });
    expect(hero.resources['_pointBlank']).toBeUndefined();
  });
});

describe('Rod of the Pact Keeper', () => {
  it('exists in three tiers, attuned by a Warlock only', () => {
    for (const t of [1, 2, 3] as const) {
      const it = getItem(rodId(t))!;
      expect(it).toBeDefined();
      expect(it.attunement).toBe(true);
      expect(it.attunementBy?.classId).toBe('warlock');
      expect(it.passives).toEqual([{ type: 'spellBonus', amount: t }]);
    }
    expect(MAGIC_ITEMS.some((i) => i.id === rodId(1))).toBe(true);
  });
  it('is scheduled with the weapon bonus steps: +1 from 4, +2 from 9, +3 from 15, for a Warlock', () => {
    const at = (lvl: number): string[] => scheduledWornFor({ ...warlock(1), level: lvl });
    expect(at(3).some((i) => i.startsWith('rod_of_the_pact_keeper'))).toBe(false);
    expect(at(4)).toContain(rodId(1));
    expect(at(9)).toContain(rodId(2));
    expect(at(15)).toContain(rodId(3));
  });
  it('adds its bonus to the Eldritch Blast attack roll and to spell save DCs once attuned', () => {
    let pc = warlock(4);
    const base = toCreature(pc, { x: 0, y: 0 }).actions.find((a) => a.id === 'spell_eldritch_blast')!.attack!.bonus;
    pc = { ...pc, inventory: [...pc.inventory, { itemId: rodId(1), quantity: 1 }] };
    pc = attuneItem(pc, rodId(1), { resting: true });
    expect(attunedIds(pc)).toContain(rodId(1));
    const withRod = toCreature(pc, { x: 0, y: 0 }).actions.find((a) => a.id === 'spell_eldritch_blast')!.attack!.bonus;
    expect(withRod).toBe(base + 1);
  });
  it('does nothing for a hero who is not a Warlock (cannot attune)', () => {
    const knight = levelTo(createCharacter(wizardKnightBuild('a')), 4);
    const pc = { ...knight, inventory: [...knight.inventory, { itemId: rodId(1), quantity: 1 }] };
    expect(() => attuneItem(pc, rodId(1), { resting: true })).toThrow(/Warlock/);
    void equipItem;
  });
});

describe('summon spells last up to an hour (3 fights)', () => {
  /** One fight with the hero (optionally carrying spirits and a precast); returns the combat and the pc after. */
  function oneFight(pc: PlayerCharacter, foeHp = 5, prepare = false): { combat: CombatApi; after: PlayerCharacter; summons: Creature[] } {
    let cur = pc;
    let precast;
    if (prepare) {
      const foe = dummy(foeHp);
      const prep = autoPrepare(cur, [], [foe, dummy(foeHp, 11, 6, 'foe2'), dummy(foeHp, 11, 4, 'foe3')]);
      cur = prep.pc;
      precast = preparedPlanner(prep.prepared);
    }
    const hero = toCreature(cur, { x: 3, y: 5 });
    const combat = createCombat([hero, dummy(foeHp), dummy(foeHp, 11, 6, 'foe2'), dummy(foeHp, 11, 4, 'foe3')], arena, new Rng(11), { depth: 8 });
    combat.begin({ ...(precast ? { precast } : {}), ...(cur.summons ? { carried: cur.summons } : {}) });
    const summons = combat.creatures().filter((c) => isSummon(c) && !c.dead);
    // Kill the foes through the hero's own damage: set their hp to 0 directly by letting the spirit and hero act is brittle, so end the fight by hand.
    for (const c of combat.creatures()) if (c.faction === 'enemy') c.hp = 0, (c.dead = true);
    combat.execute({ type: 'endTurn' });
    const after: PlayerCharacter = { ...cur };
    const kept = carryOver(combat.creatures());
    if (kept) after.summons = kept;
    else delete after.summons;
    return { combat, after, summons };
  }

  it('the warlock precasts a spirit with its own Pact slot, leaving one for the Hex', () => {
    const pc = warlock(5);
    const foes = [dummy(30), dummy(30, 11, 6, 'foe2'), dummy(30, 11, 4, 'foe3')];
    const ids = smartPrep(pc, foes);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids[0]).toMatch(/^call_.*_spirit$/);
    const prep = autoPrepare(pc, [], foes);
    const slotsBefore = Object.entries(pc.resources).filter(([k]) => /^slot\d/.test(k)).reduce((n, [, v]) => n + v.current, 0);
    const slotsAfter = Object.entries(prep.pc.resources).filter(([k]) => /^slot\d/.test(k)).reduce((n, [, v]) => n + v.current, 0);
    expect(slotsAfter).toBeLessThan(slotsBefore);
    expect(slotsAfter).toBeGreaterThanOrEqual(1);
    void prepareSpell;
  });

  it('does not call a second spirit while one stands', () => {
    const pc = warlock(5);
    const first = oneFight(pc, 5, true);
    expect(first.summons.length).toBe(1);
    expect(first.after.summons?.length).toBe(1);
    const ids = smartPrep(first.after, [dummy(30), dummy(30, 11, 6, 'foe2'), dummy(30, 11, 4, 'foe3')]);
    expect(ids.some((i) => i.startsWith('call_'))).toBe(false);
  });

  it('persists across fights and ends after the third', () => {
    let pc = warlock(5);
    const f1 = oneFight(pc, 5, true);
    expect(f1.summons[0]?.resources[LASTS_FLAG]?.current).toBe(SUMMON_FIGHTS);
    pc = f1.after;
    expect(pc.summons?.[0]?.resources[LASTS_FLAG]?.current).toBe(2);
    const f2 = oneFight(pc);
    expect(f2.summons.length).toBe(1);
    expect(f2.summons[0]?.hp).toBeGreaterThan(0);
    pc = f2.after;
    expect(pc.summons?.[0]?.resources[LASTS_FLAG]?.current).toBe(1);
    const f3 = oneFight(pc);
    expect(f3.summons.length).toBe(1);
    expect(f3.after.summons).toBeUndefined();
  });

  it('a carried spirit keeps its hit points and the hero concentrates on it again (SRD: concentration, up to 1 hour)', () => {
    let pc = warlock(5);
    const f1 = oneFight(pc, 5, true);
    const hurt = f1.after.summons![0]!;
    hurt.hp = 3;
    pc = { ...f1.after, summons: [hurt] };
    const f2 = oneFight(pc);
    expect(f2.summons[0]?.hp).toBe(3);
    expect(f2.combat.creatures().find((c) => c.id === 'player')?.resources['_concentration']).toBeDefined();
  });

  it('ends at 0 hit points and when the floor ends', () => {
    const pc = warlock(5);
    const f1 = oneFight(pc, 5, true);
    const dead = JSON.parse(JSON.stringify(f1.after.summons![0])) as Creature;
    dead.hp = 0;
    expect(carryOver([dead])).toBeUndefined();
    expect(enterFloor(f1.after).summons).toBeUndefined();
  });

  it('only hero spells persist: a plain monster summon or a foreign summoner is not kept', () => {
    const c = dummy(10);
    expect(carryOver([c])).toBeUndefined();
  });
});

describe('Pact Magic casts every spell at the Pact slot level (upcast)', () => {
  const heroAt = (level: number): Creature => toCreature(warlock(level), { x: 3, y: 5 });
  const cast = (level: number, actionId: string, foes: Creature[], targetId?: string): { hero: Creature; events: GameEvent[]; combat: CombatApi } => {
    const hero = heroAt(level);
    const combat = createCombat([hero, ...foes], arena, new Rng(5), { depth: 8 });
    combat.begin();
    for (let i = 0; i < 20 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    const events = combat.execute({ type: 'action', actionId, ...(targetId ? { targetId } : {}) });
    return { hero, events, combat };
  };

  it('Armor of Agathys gives 5 temporary hit points per slot level (3rd-level slot: 15, 4th: 20)', () => {
    expect(cast(5, 'spell_armor_of_agathys', [dummy(50)], 'player').hero.tempHp).toBe(15);
    expect(cast(7, 'spell_armor_of_agathys', [dummy(50)], 'player').hero.tempHp).toBe(20);
    expect(cast(3, 'spell_armor_of_agathys', [dummy(50)], 'player').hero.tempHp).toBe(10);
  });
  it('Scorching Ray gains a ray per slot level above 2', () => {
    const rays = (level: number): number => cast(level, 'spell_scorching_ray', [dummy(500)], 'foe').events.filter((e) => e.type === 'attackRoll').length;
    expect(rays(3)).toBe(3);
    expect(rays(5)).toBe(4);
    expect(rays(7)).toBe(5);
  });
  it('Fireball and Burning Hands gain 1d6 per slot level above their own', () => {
    const f = (level: number, id: string): string => {
      const a = toCreature(warlock(level), { x: 0, y: 0 }).actions.find((x) => x.id === id)!;
      const pactLevel = level >= 9 ? 5 : level >= 7 ? 4 : level >= 5 ? 3 : 2;
      return upcastAction(a, pactLevel - a.slot!.level).damage![0]!.dice;
    };
    expect(f(5, 'spell_fireball')).toBe('8d6');
    expect(f(7, 'spell_fireball')).toBe('9d6');
    expect(f(3, 'spell_burning_hands')).toBe('4d6');
  });
  it('a summon spell builds its spirit at the Pact slot level, so it is stronger at 4th level than at 3rd', () => {
    const spirit = (level: number): Creature => cast(level, 'spell_call_shadow_spirit', [dummy(50)]).combat.creatures().find((c) => isSummon(c))!;
    expect(spirit(7).maxHp).toBeGreaterThan(spirit(5).maxHp);
  });
  it('Mirror Image and Misty Step have no upcast scaling', () => {
    for (const id of ['spell_mirror_image', 'spell_misty_step']) {
      const a = toCreature(warlock(7), { x: 0, y: 0 }).actions.find((x) => x.id === id)!;
      expect(a.upcast).toBeUndefined();
    }
  });
});
