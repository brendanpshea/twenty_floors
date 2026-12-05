import { describe, expect, it } from 'vitest';
import { clericBuild } from '../balance/builds';
import { Rng } from '../core/rng';
import type { CombatApi, Creature, GameEvent, GridPos, MonsterDef, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { clericChannelUses, sparkDice } from '../data/cleric';
import { applyLevelUp, createCharacter, getCreationOptions, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { CLERIC, CLASSES, HIDDEN_CLASS_IDS, classFor, preparedAt, ridersAt } from './classes';
import { createCombat } from './combat';
import { attackAbility } from './lootFit';
import { canPrepare, smartPrep } from './prepare';
import { clericCommand } from './clericPolicy';
import { instantiateMonster } from './monster';
import { createPartyDriver } from './party';
import { playerPolicy } from './sim';
import { concentratingOn, getSpell } from './spells';
import { isSummon, summonerOf } from './summon';
import { createOpenRoomNav } from './testing/openRoomNav';
import { mon } from './testing/fixtures';

const arena = createOpenRoomNav(20, 12);
const levelTo = (pc: PlayerCharacter, level: number): PlayerCharacter => {
  let p = pc;
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
};
const cleric = (level: number, kit = 'a'): PlayerCharacter => levelTo(createCharacter(clericBuild(kit)), level);
const actionIds = (pc: PlayerCharacter): string[] => toCreature(pc, { x: 0, y: 0 }).actions.map((a) => a.id);
const dummy = (hp: number, id = 'foe', x = 10, y = 5): Creature => {
  const c = instantiateMonster(mon({ id, name: id, hp, ac: 10, actions: [] }), id, { x, y });
  c.maxHp = c.hp = hp;
  c.speed = 0;
  return c;
};
const summonsOf = (combat: CombatApi): Creature[] => combat.creatures().filter((c) => isSummon(c) && !c.dead);
function heroFight(pc: PlayerCharacter, foes: Creature[], seed = 5): { combat: CombatApi; hero: Creature } {
  const hero = toCreature(pc, { x: 3, y: 5 });
  hero.abilities.dex = 40;
  const combat = createCombat([hero, ...foes], arena, new Rng(seed), { depth: 10 });
  combat.begin();
  return { combat, hero };
}
const damageBy = (events: GameEvent[], sourceId: string): number => events.reduce((n, e) => (e.type === 'damage' && e.sourceId === sourceId ? n + e.amount : n), 0);

describe('Cleric class data', () => {
  it('has the SRD frame: d8, WIS casting, full-caster slots, Wisdom and Charisma saves, medium armor and shield kit', () => {
    expect(CLERIC.hitDie).toBe(8);
    expect(CLERIC.castingAbility).toBe('wis');
    expect(CLERIC.saves).toEqual(['wis', 'cha']);
    const pc = cleric(1);
    expect(pc.resources['slot1']?.max).toBe(2);
    expect(pc.equipped.armor).toBe('chain_mail');
    expect(createCharacter(clericBuild('b')).equipped).toMatchObject({ armor: 'chain_shirt', mainHand: 'mace', offHand: 'shield' });
    expect(cleric(9).resources['slot5']?.max).toBe(1);
    expect(cleric(5).resources['slot3']?.max).toBe(2);
  });

  it('gains its features at the SRD levels', () => {
    const at = (level: number): string[] => CLERIC.features.filter((f) => f.level === level && f.subclass === undefined).map((f) => f.name);
    expect(at(1)).toEqual(['Spellcasting', 'Rite of Readiness', 'True Strike', 'Divine Order']);
    expect(at(2)).toEqual(['Channel Divinity', 'Divine Spark', 'Turn Undead']);
    expect(at(5)).toEqual(['Sear Undead']);
    expect(at(7)).toEqual(['Blessed Strikes']);
    expect(at(14)).toEqual(['Improved Blessed Strikes']);
    const domain = classFor({ classId: 'cleric', choices: { subclass: 'dawnfire' } })!.features.filter((f) => f.subclass === 'dawnfire');
    expect(domain.map((f) => `${f.level} ${f.name}`)).toEqual(['3 Dawnfire Domain', '3 Warding Flare', '3 Dawnfire Burst', '6 Improved Warding Flare', '17 Dawn Wyrm Form', '17 Corona of Light']);
    expect(ridersAt(CLERIC, 20)).toEqual([]);
  });

  it('Channel Divinity uses and dice scale with level', () => {
    expect([1, 2, 5, 6, 17, 18].map(clericChannelUses)).toEqual([0, 2, 2, 3, 3, 4]);
    expect([1, 7, 13, 18].map(sparkDice)).toEqual([1, 2, 3, 4]);
    expect(cleric(1).resources['channelDivinity']).toBeUndefined();
    expect(cleric(2).resources['channelDivinity']?.max).toBe(2);
    expect(cleric(6).resources['channelDivinity']?.max).toBe(3);
  });

  it('has prepared spells by level (no picking), cantrips at will', () => {
    const has = (pc: PlayerCharacter, id: string): boolean => actionIds(pc).includes(`spell_${id}`);
    expect(has(cleric(1), 'sacred_flame')).toBe(true);
    expect(has(cleric(1), 'guiding_bolt')).toBe(true);
    expect(has(cleric(1), 'bless')).toBe(true);
    expect(has(cleric(2), 'spiritual_weapon')).toBe(false);
    expect(has(cleric(3), 'spiritual_weapon')).toBe(true);
    expect(has(cleric(4), 'spirit_guardians')).toBe(false);
    expect(has(cleric(5), 'spirit_guardians')).toBe(true);
    expect(has(cleric(9), 'mass_cure_wounds')).toBe(true);
    expect(preparedAt(classFor({ classId: 'cleric', choices: {} })!, 3).some((p) => p.spellId === 'spiritual_weapon')).toBe(true);
    for (const p of preparedAt(CLERIC, 20)) expect(getSpell(p.spellId), p.spellId).toBeDefined();
    expect(cleric(1).hp).toBeGreaterThan(0);
  });

  it('the Dawnfire Domain adds fire and healing spells at 3, 5, 7 and 9: Fireball at 5', () => {
    const has = (pc: PlayerCharacter, id: string): boolean => actionIds(pc).includes(`spell_${id}`);
    for (const id of ['burning_hands', 'faerie_fire', 'scorching_ray', 'aid']) expect(has(cleric(3), id), id).toBe(true);
    expect(has(cleric(4), 'fireball')).toBe(false);
    expect(has(cleric(5), 'fireball')).toBe(true);
    expect(has(cleric(5), 'mass_healing_word')).toBe(true);
    expect(has(cleric(6), 'fire_shield')).toBe(false);
    expect(has(cleric(7), 'fire_shield')).toBe(true);
    expect(has(cleric(7), 'aura_of_life')).toBe(true);
    expect(has(cleric(9), 'flame_strike')).toBe(true);
    expect(has(cleric(9), 'mass_cure_wounds')).toBe(true);
    expect(has(cleric(2), 'burning_hands')).toBe(false);
  });

  it('Divine Order: the Thaumaturge has the extra cantrip, the Protector the heavier kit', () => {
    expect(actionIds(cleric(1, 'b'))).toContain('spell_ray_of_frost');
    expect(actionIds(cleric(1, 'a'))).not.toContain('spell_ray_of_frost');
    expect(toCreature(cleric(1, 'a'), { x: 0, y: 0 }).ac).toBeGreaterThan(toCreature(cleric(1, 'b'), { x: 0, y: 0 }).ac);
    expect(CLERIC.choices.find((c) => c.key === 'fightingStyle')?.options.map((o) => o.id)).toEqual(['protector', 'thaumaturge']);
  });

  it('is hidden from the creation screen unless the dev flag is on', () => {
    expect(HIDDEN_CLASS_IDS).toContain('cleric');
    expect(CLASSES.some((c) => c.id === 'cleric')).toBe(true);
    expect(getCreationOptions().classes.map((c) => c.id)).not.toContain('cleric');
    const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
    env['ALL_CLASSES'] = '1';
    try {
      expect(getCreationOptions().classes.map((c) => c.id)).toContain('cleric');
    } finally {
      delete env['ALL_CLASSES'];
    }
  });

  it('has no paladin actions', () => {
    const ids = actionIds(cleric(9));
    for (const id of ['sacred_weapon', 'turn_the_unholy', 'abjure_foes', 'lay_on_hands']) expect(ids).not.toContain(id);
    expect(ids).toContain('turn_undead');
  });
});

describe('Dawnfire features in a fight', () => {
  it('Warding Flare: a reaction that makes a hit against the cleric roll twice (3 to 5 uses, short rest from level 6), with temporary hit points from level 6', () => {
    const goblin = MONSTERS.find((m) => m.id === 'goblin_warrior') as MonsterDef;
    const run = (level: number): { used: number; temp: number } => {
      let used = 0;
      let temp = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const g = instantiateMonster(goblin, 'g', { x: 4, y: 5 });
        const hero = toCreature(cleric(level), { x: 3, y: 5 });
        hero.ac = 5;
        hero.maxHp = hero.hp = 400;
        const combat = createCombat([hero, g], arena, new Rng(seed), {});
        combat.begin();
        for (let i = 0; i < 20 && !combat.isOver; i++) {
          if (combat.activeId === 'player') combat.execute({ type: 'endTurn' });
          else createPartyDriver('close').playTurn(combat, arena);
          temp = Math.max(temp, hero.tempHp);
        }
        used += (hero.resources['wardingFlare']?.max ?? 3) - (hero.resources['wardingFlare']?.current ?? 3);
        temp = Math.max(temp, hero.tempHp);
      }
      return { used, temp };
    };
    expect(cleric(2).resources['wardingFlare']).toBeUndefined();
    expect(cleric(3).resources['wardingFlare']?.max).toBe(3);
    expect(run(3).used).toBeGreaterThan(0);
    expect(run(3).temp).toBe(0);
    expect(run(6).temp).toBeGreaterThan(0);
    // Uses grow with Wisdom and come back on a short rest from level 6; the temp hit points grow with level (2d6 + WIS + level).
    expect([3, 6, 8, 12, 17].map((l) => cleric(l).resources['wardingFlare']?.max)).toEqual([3, 3, 4, 5, 5]);
    expect(cleric(5).resources['wardingFlare']?.refresh).toBe('longRest');
    expect(cleric(6).resources['wardingFlare']?.refresh).toBe('shortRest');
    expect(run(17).temp).toBeGreaterThan(run(6).temp);
    expect(run(17).temp).toBeGreaterThanOrEqual(17 + 2 + 3);
  });

  it('Dawnfire Burst is a Channel Divinity burst of fire that hurts foes only (30 ft, Constitution save); Corona of Light raises its DC', () => {
    const ally = dummy(100, 'friend', 5, 6);
    ally.faction = 'ally';
    const hero = toCreature(cleric(5), { x: 3, y: 5 });
    const combat = createCombat([hero, ally, dummy(500, 'a', 6, 5), dummy(500, 'b', 8, 7)], arena, new Rng(5), {});
    combat.begin();
    const ev = combat.execute({ type: 'action', actionId: 'dawn_burst', point: hero.pos });
    expect(ev.filter((e) => e.type === 'damage' && e.damageType === 'fire').length).toBe(2);
    expect(ally.hp).toBe(100);
    expect(hero.resources['channelDivinity']?.current).toBe(1);
    const dc = (level: number): number => toCreature(cleric(level), { x: 0, y: 0 }).actions.find((a) => a.id === 'dawn_burst')!.save!.dc;
    expect(dc(17) - dc(16)).toBeGreaterThanOrEqual(2);
  });

  it('Faerie Fire outlines foes in its area and the outline ends with concentration', () => {
    const { combat, hero } = heroFight(cleric(3), [dummy(500, 'a', 6, 5), dummy(500, 'b', 6, 6)]);
    combat.execute({ type: 'action', actionId: 'spell_faerie_fire', point: { x: 6, y: 5 } });
    const outlined = combat.creatures().filter((c) => c.conditions.some((x) => x.condition === 'outlined'));
    expect(outlined.length).toBeGreaterThan(0);
    expect(concentratingOn(hero)).toBe('Faerie Fire');
  });

  it('Turn Undead frightens undead and, from level 5, sears them', () => {
    const zombie = MONSTERS.find((m) => m.type === 'undead' && m.cr <= 1) as MonsterDef;
    const z = instantiateMonster(zombie, 'z', { x: 5, y: 5 });
    z.maxHp = z.hp = 400;
    z.abilities.wis = 1;
    const f = heroFight(cleric(5), [z]);
    const out = f.combat.execute({ type: 'action', actionId: 'turn_undead' });
    expect(out.some((e) => e.type === 'conditionAdded' && e.condition === 'frightened')).toBe(true);
    expect(out.some((e) => e.type === 'damage' && e.damageType === 'radiant')).toBe(true);
    expect(actionIds(cleric(2))).toContain('divine_spark_heal');
  });

  it('HOUSE RULE: every cleric knows Fire Bolt at level 1, and cantrip damage gains Wisdom from level 1 (scaling 5/11/17)', () => {
    const dice = (lvl: number, id: string): string => toCreature(cleric(lvl), { x: 0, y: 0 }).actions.find((a) => a.id === id)!.damage![0]!.dice;
    expect(dice(1, 'spell_fire_bolt')).toMatch(/^1d10\+\d$/);
    expect(dice(1, 'spell_sacred_flame')).toMatch(/^1d8\+\d$/);
    expect(dice(5, 'spell_fire_bolt')).toMatch(/^2d10\+\d$/);
    expect(dice(11, 'spell_fire_bolt')).toMatch(/^3d10\+\d$/);
    expect(dice(17, 'spell_fire_bolt')).toMatch(/^4d10\+\d$/);
  });

  it('HOUSE RULE: True Strike is automatic: weapon attack and damage use Wisdom, radiant', () => {
    const pc = cleric(1);
    const c = toCreature(pc, { x: 0, y: 0 });
    const wisMod = Math.floor((c.abilities.wis - 10) / 2);
    const strMod = Math.floor((c.abilities.str - 10) / 2);
    expect(wisMod).toBeGreaterThan(strMod);
    const atk = c.actions.find((a) => a.id === 'atk_warhammer')!;
    expect(atk.attack!.bonus).toBe(wisMod + 2);
    expect(atk.damage![0]!.dice).toBe(`1d8+${wisMod}`);
    expect(atk.damage![0]!.type).toBe('radiant');
  });

  it('HOUSE RULE: True Strike adds 1d6/2d6/3d6 radiant at 5/11/17; the attack ability for gear is Wisdom', () => {
    const extra = (lvl: number): string | undefined => toCreature(cleric(lvl), { x: 0, y: 0 }).actions.find((a) => a.id.startsWith('atk_'))!.damage![1]?.dice;
    expect(extra(1)).toBeUndefined();
    expect(extra(5)).toBe('1d6');
    expect(extra(11)).toBe('2d6');
    expect(extra(17)).toBe('3d6');
    expect(attackAbility(cleric(5))).toBe('wis');
  });

  it('Blessed Strikes (7): weapon hits add fire damage', () => {
    const { combat } = heroFight(cleric(7), [dummy(500, 'a', 4, 5)]);
    let fire = 0;
    for (let i = 0; i < 12 && fire === 0; i++) {
      const ev = combat.execute({ type: 'action', actionId: 'atk_warhammer', targetId: 'a' });
      fire += ev.filter((e) => e.type === 'damage' && e.damageType === 'fire').length;
      if (fire === 0) {
        combat.execute({ type: 'endTurn' });
        for (let j = 0; j < 4 && combat.activeId !== 'player'; j++) combat.execute({ type: 'endTurn' });
      }
    }
    expect(fire).toBeGreaterThan(0);
  });
});

describe('Rite of Readiness: pre-fight casting with the cleric\'s own slots', () => {
  const foes = (n: number, boss = false): Creature[] =>
    Array.from({ length: n }, (_, i) => {
      const c = dummy(60, `f${i}`, 12, 5 + i);
      if (boss && i === 0) c.resources['_boss'] = { name: 'Boss', current: 1, max: 1, refresh: 'longRest' };
      return c;
    });
  it('every cleric can prepare; a trivial lone foe is not worth a slot below level 9', () => {
    expect(canPrepare(cleric(1))).toBe(true);
    expect(smartPrep(cleric(3), [dummy(5, 'a')])).toEqual([]);
  });
  it('a boss draws Bless at level 1, Aid and Bless at 3', () => {
    expect(smartPrep(cleric(1), foes(1, true))).toEqual(['bless']);
    const p3 = smartPrep(cleric(3), foes(1, true));
    expect(p3).toContain('bless');
    expect(p3).toContain('aid');
  });
  it('a group at 5+ opens with Spirit Guardians, and Freedom of Movement and Death Ward come at 7 against a boss', () => {
    expect(smartPrep(cleric(5), foes(3, true))[0]).toBe('spirit_guardians');
    expect(smartPrep(cleric(7), foes(3, true))).toContain('death_ward');
    expect(smartPrep(cleric(9), foes(3, true))).toContain('freedom_of_movement');
    expect(smartPrep(cleric(5), foes(3, true))).not.toContain('death_ward');
  });
  it('from level 9 any group of two casts at least one buff; never all the slots', () => {
    const p = smartPrep(cleric(9), foes(2).map((f) => ((f.maxHp = f.hp = 5), f)));
    expect(p.length).toBeGreaterThan(0);
    const c = cleric(9);
    const total = Object.entries(c.resources).filter(([k]) => /^slot\d/.test(k)).reduce((n, [, v]) => n + v.current, 0);
    expect(p.length).toBeLessThan(total);
  });
});

describe('Spiritual Weapon: a summon that fights on its own', () => {
  const driver = createPartyDriver('close');
  const enemyTurns = (combat: CombatApi): GameEvent[] => {
    const out: GameEvent[] = [];
    for (let i = 0; i < 12 && combat.activeId !== 'player' && !combat.isOver; i++) out.push(...driver.playTurn(combat, arena));
    return out;
  };

  it('is cast with the bonus action as a concentration summon on your side', () => {
    const { combat, hero } = heroFight(cleric(3), [dummy(500, 'a', 6, 5)]);
    expect(combat.canUse('spell_spiritual_weapon').ok).toBe(true);
    combat.execute({ type: 'action', actionId: 'spell_spiritual_weapon' });
    const s = summonsOf(combat);
    expect(s).toHaveLength(1);
    expect(s[0]!.name).toBe('Spiritual Weapon');
    expect(summonerOf(s[0]!)).toBe('player');
    expect(concentratingOn(hero)).toBe('Spiritual Weapon');
    expect(hero.resources['slot2']?.current).toBe(1);
    // A bonus action: the action is still free.
    expect(combat.turn.bonusUsed).toBe(true);
    expect(combat.turn.actionUsed).toBe(false);
  });

  it('strikes on its own on every later turn without another bonus action, and moves to reach a distant foe', () => {
    const { combat } = heroFight(cleric(3), [dummy(5000, 'a', 14, 5)]);
    combat.execute({ type: 'action', actionId: 'spell_spiritual_weapon' });
    const weapon = summonsOf(combat)[0]!;
    let strikes = 0;
    for (let round = 0; round < 4; round++) {
      // The hero's own turn: nothing is spent on the weapon; end it at once.
      const ev = [...combat.execute({ type: 'endTurn' }), ...enemyTurns(combat)];
      strikes += ev.filter((e) => e.type === 'actionUsed' && e.creatureId === weapon.id).length;
    }
    expect(strikes).toBeGreaterThanOrEqual(3);
    expect(weapon.pos.x).toBeGreaterThan(8);
    expect(weapon.hp).toBeGreaterThan(0);
  });

  it('hits for 1d8 + Wisdom modifier force damage, one more d8 per two slot levels', () => {
    const f = heroFight(cleric(3), [dummy(5000, 'a', 5, 5)]);
    f.combat.execute({ type: 'action', actionId: 'spell_spiritual_weapon' });
    const w = summonsOf(f.combat)[0]!;
    const atk = w.actions.find((a) => a.id === 'summon_attack')!;
    expect(atk.damage![0]!.dice).toBe('1d8+3');
    expect(atk.damage![0]!.type).toBe('force');
    f.hero.resources['slot2']!.current = 0;
    f.combat.execute({ type: 'endTurn' });
    enemyTurns(f.combat);
    const g = heroFight(cleric(7), [dummy(5000, 'a', 5, 5)]);
    g.hero.resources['slot2']!.current = 0;
    g.hero.resources['slot3']!.current = 0;
    g.combat.execute({ type: 'action', actionId: 'spell_spiritual_weapon' });
    expect(summonsOf(g.combat)[0]!.actions.find((a) => a.id === 'summon_attack')!.damage![0]!.dice).toBe('2d8+3');
  });

  it('retargets when its foe dies', () => {
    const near = dummy(1, 'weak', 6, 5);
    const far = dummy(5000, 'strong', 6, 8);
    const { combat } = heroFight(cleric(3), [near, far]);
    combat.execute({ type: 'action', actionId: 'spell_spiritual_weapon' });
    const weapon = summonsOf(combat)[0]!;
    const hits: string[] = [];
    for (let round = 0; round < 4; round++) {
      const ev = [...combat.execute({ type: 'endTurn' }), ...enemyTurns(combat)];
      for (const e of ev) if (e.type === 'actionUsed' && e.creatureId === weapon.id && e.targetId) hits.push(e.targetId);
    }
    expect(hits).toContain('weak');
    expect(near.hp).toBe(0);
    expect(hits[hits.length - 1]).toBe('strong');
  });

  it('ends when concentration breaks, when another concentration spell is cast, and when the hero falls', () => {
    const a = heroFight(cleric(5), [dummy(5000)]);
    a.combat.execute({ type: 'action', actionId: 'spell_spiritual_weapon' });
    expect(summonsOf(a.combat)).toHaveLength(1);
    a.combat.execute({ type: 'action', actionId: 'spell_spirit_guardians' });
    expect(summonsOf(a.combat)).toHaveLength(0);

    const b = heroFight(cleric(3), [dummy(5000)]);
    b.combat.execute({ type: 'action', actionId: 'spell_spiritual_weapon' });
    b.hero.hp = 0;
    b.hero.dead = true;
    b.combat.execute({ type: 'endTurn' });
    expect(summonsOf(b.combat)).toHaveLength(0);
  });

  it('lasts ten rounds at most', () => {
    const { combat, hero } = heroFight(cleric(3), [dummy(5000, 'a', 6, 5)]);
    combat.execute({ type: 'action', actionId: 'spell_spiritual_weapon' });
    for (let round = 0; round < 14 && concentratingOn(hero) !== null; round++) {
      combat.execute({ type: 'endTurn' });
      enemyTurns(combat);
    }
    expect(concentratingOn(hero)).toBeNull();
    expect(summonsOf(combat)).toHaveLength(0);
  });

  it('cannot be targeted by enemies', () => {
    const foe = instantiateMonster(MONSTERS.find((m) => m.id === 'goblin_warrior') as MonsterDef, 'g', { x: 5, y: 5 });
    const { combat } = heroFight(cleric(3), [foe]);
    combat.execute({ type: 'action', actionId: 'spell_spiritual_weapon' });
    const weapon = summonsOf(combat)[0]!;
    weapon.pos = { x: 4, y: 5 };
    for (const a of foe.actions) {
      if (a.targeting.kind !== 'creature') continue;
      const ok = combat.validTargets(a.id);
      expect(ok).not.toContain(weapon.id);
    }
  });

  it('the bot casts it in a fight worth it, once, and Spirit Guardians first against a crowd (level 5)', () => {
    const f1 = heroFight(cleric(3), [dummy(500, 'a', 8, 5), dummy(500, 'b', 8, 6)]);
    expect(clericCommand(f1.combat, f1.hero)).toEqual({ type: 'action', actionId: 'spell_spiritual_weapon' });
    f1.combat.execute({ type: 'action', actionId: 'spell_spiritual_weapon' });
    expect((clericCommand(f1.combat, f1.hero) as { actionId?: string } | null)?.actionId).not.toBe('spell_spiritual_weapon');
    const f2 = heroFight(cleric(5), [dummy(500, 'a', 6, 5), dummy(500, 'b', 6, 6)]);
    expect(clericCommand(f2.combat, f2.hero)).toEqual({ type: 'action', actionId: 'spell_spirit_guardians' });
  });
});

describe('Cleric bot', () => {
  it('plays a floor-1 fight and wins most of them', () => {
    let wins = 0;
    for (let i = 0; i < 6; i++) {
      const hero = toCreature(cleric(3), { x: 3, y: 5 });
      const foes = [instantiateMonster(MONSTERS.find((m) => m.id === 'goblin_warrior') as MonsterDef, 'g1', { x: 9, y: 5 }), instantiateMonster(MONSTERS.find((m) => m.id === 'goblin_warrior') as MonsterDef, 'g2', { x: 9, y: 6 })];
      const combat = createCombat([hero, ...foes], arena, new Rng(40 + i), {});
      combat.begin();
      const driver = createPartyDriver('close', playerPolicy);
      for (let guard = 0; guard < 400 && !combat.isOver; guard++) driver.playTurn(combat, arena);
      if (combat.winner === 'player') wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(5);
  });
});

describe('unused imports guard', () => {
  it('keeps helper exports referenced', () => {
    expect([damageBy, ({} as GridPos | undefined) === undefined].length).toBe(2);
  });
});
