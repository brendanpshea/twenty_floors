import { describe, expect, it } from 'vitest';
import { paladinBuild, rangerBuild, wizardKnightBuild } from '../balance/builds';
import { Rng } from '../core/rng';
import type { CombatApi, Creature, MonsterDef, PlayerCharacter } from '../core/types';
import { SPELLS } from '../data/spells';
import { applyLevelUp, createCharacter, migrateEquipment, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { runAiTurn } from './ai';
import { createCombat } from './combat';
import { CAST_POLICY, isSummonSpell, powerWordCommand, summonSpellCommand } from './castPolicy';
import { instantiateMonster } from './monster';
import { MONSTER_CASTABLE_SPELLS, monsterSpellAction } from './monsterSpells';
import { smartPrep } from './prepare';
import { casterFor, getSpell, spellToAction, upcastAction } from './spells';
import { TEMPLATES, castSpec, getSummonSpec, isSummon, planSummon, scaledDef, summonerOf, type TemplateId } from './summon';
import { createPartyDriver } from './party';
import { createOpenRoomNav } from './testing/openRoomNav';
import { mon } from './testing/fixtures';
import { MONSTERS } from '../data/monsters';

const arena = createOpenRoomNav(20, 12);
const levelTo = (pc: PlayerCharacter, level: number): PlayerCharacter => {
  let p = pc;
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
};
const ranger = (level: number): PlayerCharacter => levelTo(migrateEquipment(createCharacter(rangerBuild('b'))), level);
const paladin = (level: number): PlayerCharacter => levelTo(migrateEquipment(createCharacter(paladinBuild('a'))), level);
const knight = (level: number): PlayerCharacter => levelTo(migrateEquipment(createCharacter(wizardKnightBuild('a'))), level);
const dummy = (hp: number, id = 'foe', x = 10): Creature => {
  const c = instantiateMonster(mon({ id, name: id, hp, ac: 10, actions: [] }), id, { x, y: 5 });
  c.maxHp = c.hp = hp;
  c.speed = 0;
  return c;
};
const summonsOf = (combat: CombatApi): Creature[] => combat.creatures().filter((c) => isSummon(c) && !c.dead);
function heroFight(pc: PlayerCharacter, foes: Creature[]): { combat: CombatApi; hero: Creature } {
  const hero = toCreature(pc, { x: 3, y: 5 });
  hero.abilities.dex = 40;
  const combat = createCombat([hero, ...foes], arena, new Rng(5), { depth: 10 });
  combat.begin();
  return { combat, hero };
}

const SUMMON_IDS = SPELLS.filter((s) => s.id.startsWith('call_') && s.id.endsWith('_spirit')).map((s) => s.id);

describe('summon spell data', () => {
  it('has a spell for every template family, concentration, 1 action, upcast', () => {
    expect(SUMMON_IDS.length).toBe(11);
    for (const id of SUMMON_IDS) {
      const s = getSpell(id)!;
      expect(s.concentration, id).toBe(true);
      expect(s.castingTime, id).toBe('action');
      expect(s.upcast?.summon, id).toBe(1);
      expect(s.effects?.[0], id).toMatch(new RegExp(`^summon:cast:[a-z_]+:${s.level}$`));
      expect(getSummonSpec(s.effects![0]!.slice('summon:'.length)), id).toBeDefined();
    }
  });

  it('puts each spell on the 2024-style lists at 2024-style levels', () => {
    const at = (id: string): [number, string[]] => [getSpell(id)!.level, [...getSpell(id)!.lists].sort()];
    expect(at('call_wild_spirit')).toEqual([2, ['druid', 'ranger']]);
    expect(at('call_glimmer_spirit')).toEqual([3, ['druid', 'ranger', 'warlock', 'wizard']]);
    expect(at('call_grave_spirit')).toEqual([3, ['warlock', 'wizard']]);
    expect(at('call_elemental_spirit')).toEqual([4, ['druid', 'ranger', 'wizard']]);
    expect(at('call_celestial_spirit')).toEqual([5, ['cleric', 'paladin']]);
    expect(at('call_clockwork_spirit')).toEqual([4, ['wizard']]);
    expect(at('call_cinder_spirit')).toEqual([6, ['warlock', 'wizard']]);
    expect(at('call_drake_spirit')).toEqual([5, ['wizard']]);
    expect(at('call_aberrant_spirit')).toEqual([4, ['warlock', 'wizard']]);
    expect(at('power_word_stun')).toEqual([8, ['bard', 'sorcerer', 'warlock', 'wizard']]);
    expect(at('power_word_kill')).toEqual([9, ['bard', 'sorcerer', 'warlock', 'wizard']]);
  });

  it('upcasting raises the level of the spirit', () => {
    const a = spellToAction(getSpell('call_wild_spirit')!, casterFor('wis', { str: 10, dex: 10, con: 10, int: 10, wis: 16, cha: 10 }, 9), true);
    expect(a.effects).toContain('summon:cast:wild:2');
    expect(upcastAction(a, 2).effects).toContain('summon:cast:wild:4');
    expect(a.slot).toEqual({ level: 2 });
  });
});

describe('new templates', () => {
  const caster = { attack: 7, dc: 15 };
  const def = (t: TemplateId, level: number): MonsterDef => scaledDef({ mode: 'scaled', id: 't', label: 't', template: t, level, concentration: true }, level, caster);

  it('give each exactly one special', () => {
    expect(def('celestial', 5).actions.find((a) => a.id === 'healing_light')?.heal).toBe('1d8+5');
    expect(def('celestial', 5).type).toBe('celestial');
    const breath = def('dragon', 5).actions.find((a) => a.id === 'drake_breath');
    expect(breath?.recharge).toBe(5);
    expect(breath?.save?.dc).toBe(15);
    expect(def('dragon', 5).type).toBe('dragon');
    expect(def('thicket', 3).actions.find((a) => a.id === 'summon_attack')?.applies?.condition).toBe('restrained');
    expect(def('aberrant', 4).actions.find((a) => a.id === 'summon_attack')?.damage?.map((d) => d.type)).toEqual(['slashing', 'psychic']);
    expect(def('shadow', 3).actions.some((a) => a.id === 'blink')).toBe(true);
    expect(def('shadow', 3).resistances).toContain('necrotic');
  });

  it('follow the level formulas (AC = base + level, damage = die + level)', () => {
    const d = def('celestial', 7);
    expect(d.ac).toBe(TEMPLATES.celestial.acBase + 7);
    expect(d.actions.find((a) => a.id === 'summon_attack')?.damage?.[0]?.dice).toBe('1d8+7');
    expect(d.actions.find((a) => a.id === 'multiattack')?.multiattack?.length).toBe(3);
  });

  it('cast specs are not capped by the depth, and Call Elemental Spirit draws an element', () => {
    const spec = castSpec('wild', 5)!;
    expect(planSummon(spec, 1, 3, 0, caster).defs[0]?.scaledLevel).toBe(5);
    const el = castSpec('element', 4)!;
    const names = [0, 1, 2, 3].map((r) => planSummon(el, 10, 3, r, caster).defs[0]?.def.name);
    expect(names).toEqual(['Air Spirit', 'Earth Spirit', 'Fire Spirit', 'Water Spirit']);
  });
});

describe('player summon spells in the engine', () => {
  it('a ranger 5 casts Call Wild Spirit: a level 2 beast, held by concentration, gone when it breaks', () => {
    const { combat, hero } = heroFight(ranger(5), [dummy(500)]);
    expect(combat.canUse('spell_call_wild_spirit').ok).toBe(true);
    combat.execute({ type: 'action', actionId: 'spell_call_wild_spirit' });
    const s = summonsOf(combat);
    expect(s).toHaveLength(1);
    expect(summonerOf(s[0]!)).toBe('player');
    expect(s[0]!.ac).toBe(13);
    expect(hero.resources['_concentration']?.name).toBe('Call Wild Spirit');
    expect(hero.resources['slot2']?.current).toBe(1);
  });

  it('a second spell replaces the first spirit (concentration), and the cap of three holds', () => {
    const { combat } = heroFight(ranger(9), [dummy(500)]);
    combat.execute({ type: 'action', actionId: 'spell_call_wild_spirit' });
    combat.execute({ type: 'endTurn' });
    for (let i = 0; i < 6 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    combat.execute({ type: 'action', actionId: 'spell_call_glimmer_spirit' });
    const names = summonsOf(combat).map((c) => c.name);
    expect(names).toEqual(['Glimmer Spirit']);
  });

  it('a higher slot scales the spirit when the spell level is spent', () => {
    const { combat, hero } = heroFight(ranger(9), [dummy(500)]);
    hero.resources['slot2']!.current = 0;
    combat.execute({ type: 'action', actionId: 'spell_call_wild_spirit' });
    expect(summonsOf(combat)[0]!.ac).toBe(11 + 3);
  });

  it('a paladin 17 has Call Celestial Spirit with a 5th-level slot and not before', () => {
    expect(toCreature(paladin(16), { x: 0, y: 0 }).actions.some((a) => a.id === 'spell_call_celestial_spirit')).toBe(false);
    const { combat } = heroFight(paladin(17), [dummy(500)]);
    combat.execute({ type: 'action', actionId: 'spell_call_celestial_spirit' });
    const s = summonsOf(combat)[0]!;
    expect(s.name).toBe('Celestial Spirit');
    expect(s.ac).toBe(16);
    expect(s.actions.some((a) => a.id === 'healing_light')).toBe(true);
  });

  it('the celestial spirit heals a hurt hero with Healing Light (ally AI, bonus action)', () => {
    const { combat, hero } = heroFight(paladin(17), [dummy(500)]);
    combat.execute({ type: 'action', actionId: 'spell_call_celestial_spirit' });
    hero.hp = Math.floor(hero.maxHp * 0.3);
    const before = hero.hp;
    combat.execute({ type: 'endTurn' });
    const s = summonsOf(combat)[0]!;
    expect(combat.activeId).toBe(s.id);
    s.pos = { x: hero.pos.x + 1, y: hero.pos.y };
    const ev = createPartyDriver('close').playTurn(combat, arena);
    expect(ev.some((e) => e.type === 'heal')).toBe(true);
    expect(hero.hp).toBeGreaterThan(before);
  });

  it('half-casters get each spell with the slot: ranger 5 / 9 / 13, no spell before', () => {
    const has = (pc: PlayerCharacter, id: string): boolean => toCreature(pc, { x: 0, y: 0 }).actions.some((a) => a.id === `spell_${id}`);
    expect(has(ranger(4), 'call_wild_spirit')).toBe(false);
    expect(has(ranger(5), 'call_wild_spirit')).toBe(true);
    expect(has(ranger(8), 'call_glimmer_spirit')).toBe(false);
    expect(has(ranger(9), 'call_glimmer_spirit')).toBe(true);
    expect(has(ranger(9), 'call_thicket_spirit')).toBe(true);
    expect(has(ranger(12), 'call_elemental_spirit')).toBe(false);
    expect(has(ranger(13), 'call_elemental_spirit')).toBe(true);
    expect(has(knight(19), 'call_clockwork_spirit')).toBe(true);
  });

  it('the bot casts a summon spell in a hard fight, once, and the prep picks one before the fight', () => {
    const { combat, hero } = heroFight(ranger(5), [dummy(500, 'a'), dummy(500, 'b', 11)]);
    const cmd = summonSpellCommand(combat, hero, combat.creatures().filter((c) => c.faction === 'enemy'));
    expect(cmd).toEqual({ type: 'action', actionId: 'spell_call_wild_spirit' });
    const foes = [dummy(80, 'a'), dummy(80, 'b'), dummy(80, 'c')];
    expect(smartPrep(ranger(5), foes)[0]).toBe('call_wild_spirit');
    expect(smartPrep(paladin(17), foes)[0]).toBe('call_celestial_spirit');
    expect(smartPrep(paladin(13), foes)).not.toContain('call_celestial_spirit');
    CAST_POLICY.summons = false;
    expect(summonSpellCommand(combat, hero, combat.creatures().filter((c) => c.faction === 'enemy'))).toBeNull();
    CAST_POLICY.summons = true;
  });
});

describe('monster casters', () => {
  const caster = (actions: ReturnType<typeof monsterSpellAction>[], hp = 200): Creature => {
    const c = instantiateMonster(mon({ id: 'archmage', name: 'Archmage', hp, abilities: { str: 10, dex: 12, con: 14, int: 20, wis: 12, cha: 14 }, proficiencyBonus: 4, actions }), 'archmage', { x: 10, y: 5 });
    c.maxHp = c.hp = hp;
    return c;
  };
  const hero = (hp: number): Creature => {
    const h = toCreature(levelTo(migrateEquipment(createCharacter(wizardKnightBuild('a'))), 3), { x: 3, y: 5 });
    h.maxHp = h.hp = hp;
    h.abilities.dex = 1;
    delete h.resources['lastStand'];
    return h;
  };
  const run = (c: Creature, h: Creature): CombatApi => {
    c.abilities.dex = 40;
    const combat = createCombat([h, c], arena, new Rng(2), { depth: 12 });
    combat.begin();
    return combat;
  };

  it('every castable spell makes a monster action with no slot and a use count', () => {
    for (const id of MONSTER_CASTABLE_SPELLS) {
      const a = monsterSpellAction(id, { uses: 2 });
      expect(a.slot, id).toBeUndefined();
      expect(a.uses, id).toEqual({ resource: getSpell(id)!.name, amount: 2 });
    }
    expect(MONSTER_CASTABLE_SPELLS.filter((id) => isSummonSpell(monsterSpellAction(id))).length).toBe(11);
  });

  it('a monster with Call Shadow Spirit calls it at the start of a fight with its own numbers; only the late bosses of lateBosses.ts have one', () => {
    const c = caster([monsterSpellAction('call_shadow_spirit', { level: 5 })]);
    const combat = run(c, hero(100));
    expect(combat.activeId).toBe('archmage');
    runAiTurn(combat, arena);
    const s = summonsOf(combat);
    expect(s).toHaveLength(1);
    expect(s[0]!.faction).toBe('enemy');
    expect(s[0]!.ac).toBe(12 + 5);
    expect(s[0]!.actions.find((a) => a.id === 'summon_attack')?.attack?.bonus).toBe(4 + 5);
    expect(MONSTERS.filter((m) => m.actions.some((a) => a.id.startsWith('monster_call_') || a.id.startsWith('monster_power_word'))).map((m) => m.id).sort()).toEqual(['archmage', 'balor', 'erinyes', 'marilith', 'rakshasa']);
  });

  it('Power Word Kill kills a foe under 100 hit points and only then; it hurts a bigger one if forced', () => {
    const c = caster([monsterSpellAction('power_word_kill')]);
    const small = hero(90);
    const combat = run(c, small);
    expect(powerWordCommand(combat, c, [small])).toEqual({ type: 'action', actionId: 'monster_power_word_kill', targetId: 'player' });
    combat.execute({ type: 'action', actionId: 'monster_power_word_kill', targetId: 'player' });
    expect(small.hp).toBe(0);
    const big = hero(300);
    const c2 = caster([monsterSpellAction('power_word_kill')]);
    const combat2 = run(c2, big);
    expect(powerWordCommand(combat2, c2, [big])).toBeNull();
    combat2.execute({ type: 'action', actionId: 'monster_power_word_kill', targetId: 'player' });
    expect(big.hp).toBeLessThan(300);
    expect(big.hp).toBeGreaterThan(300 - 12 * 12);
  });

  it('Power Word Stun stuns up to 150 hit points (save each turn) and only holds a bigger foe', () => {
    const c = caster([monsterSpellAction('power_word_stun', { dc: 19 })]);
    const h = hero(120);
    const combat = run(c, h);
    expect(powerWordCommand(combat, c, [h])).toEqual({ type: 'action', actionId: 'monster_power_word_stun', targetId: 'player' });
    combat.execute({ type: 'action', actionId: 'monster_power_word_stun', targetId: 'player' });
    const st = h.conditions.find((x) => x.condition === 'stunned');
    expect(st?.saveEnds).toEqual({ ability: 'con', dc: 19 });
    const c2 = caster([monsterSpellAction('power_word_stun')]);
    const h2 = hero(400);
    const combat2 = run(c2, h2);
    expect(powerWordCommand(combat2, c2, [h2])).toBeNull();
    combat2.execute({ type: 'action', actionId: 'monster_power_word_stun', targetId: 'player' });
    expect(h2.conditions.some((x) => x.condition === 'stunned')).toBe(false);
    combat2.execute({ type: 'endTurn' });
    expect(combat2.activeId).toBe('player');
    expect(combat2.turn.movementLeft).toBe(0);
  });

  it('Power Word Heal restores everything and ends fear', () => {
    const h = hero(100);
    h.hp = 5;
    h.conditions.push({ condition: 'frightened', rounds: 3, sourceId: 'x' } as never);
    const c = caster([monsterSpellAction('power_word_heal')]);
    const combat = run(c, h);
    expect(combat.validTargets('monster_power_word_heal')).toContain('archmage');
    c.hp = 5;
    c.conditions.push({ condition: 'frightened', rounds: 3, sourceId: 'x' } as never);
    combat.execute({ type: 'action', actionId: 'monster_power_word_heal', targetId: 'archmage' });
    expect(c.hp).toBe(c.maxHp);
    expect(c.conditions.some((x) => x.condition === 'frightened')).toBe(false);
  });
});
