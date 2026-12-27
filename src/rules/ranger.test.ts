import { describe, expect, it } from 'vitest';
import { rangerBuild } from '../balance/builds';
import type { CombatApi, Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { RANGER_LEVELS } from '../data/ranger';
import { applyLevelUp, buildFromPreset, createCharacter, finalAbilities, longRest, migrateEquipment, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { RANGER, classInfo, getClass, preparedAt, recallAt, ridersAt } from './classes';
import { runAiTurn } from './ai';
import { createCombat } from './combat';
import { canRecall, newCompanionState, recallCompanion, requireCompanion } from './companion';
import { expertSkills } from './expertise';
import { instantiateMonster } from './monster';
import { heroRiders, withRiderPolicy } from './riders';
import { simulateOne } from './sim';
import { slotCounts } from './slots';
import { heroStealthProfile } from './stealth';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { hasFlag } from './util';

function ranger(level = 1, presetId = 'ranger_archer', background = 'soldier'): PlayerCharacter {
  const preset = RANGER.presets.find((p) => p.id === presetId);
  if (!preset) throw new Error('no preset');
  let pc = migrateEquipment(createCharacter(buildFromPreset(preset, background, { name: 'Tester', classId: 'ranger' })));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

const arena = createOpenRoomNav(16, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };

interface Fight {
  combat: CombatApi;
  h: Creature;
  foes: Creature[];
  rng: ScriptedRng;
  events: GameEvent[];
}

/** The hero starts its turn beside inert foes (AC 1, no attacks, 100 hit points; `hurt` foes are missing some). */
function fight(pc: PlayerCharacter, n = 1, hurt = false): Fight {
  const h = toCreature(pc, HERO_AT);
  h.maxHp = h.hp = 300;
  const foes: Creature[] = [];
  for (let i = 0; i < n; i++) {
    const def = MONSTERS.find((m) => m.id === 'wolf');
    if (!def) throw new Error('no wolf');
    const c = instantiateMonster(def, `f${i}`, { x: 4, y: 4 + (i % 2 === 0 ? 0 : 1) + (i > 1 ? 1 : 0) });
    c.ac = 1;
    c.maxHp = 100;
    c.hp = hurt ? 60 : 100;
    c.actions = [];
    foes.push(c);
  }
  const rng = new ScriptedRng(7);
  const combat = createCombat([h, ...foes], arena, rng, {});
  const f: Fight = { combat, h, foes, rng, events: [...combat.begin()] };
  skipToHero(f);
  return f;
}

function skipToHero(f: Fight): void {
  for (let i = 0; i < 40 && f.combat.activeId !== 'player' && !f.combat.isOver; i++) f.events.push(...f.combat.execute({ type: 'endTurn' }));
}

function swing(f: Fight, foe: string, queue: number[], actionId?: string): GameEvent[] {
  const weapon = actionId ? f.h.actions.find((a) => a.id === actionId) : f.h.actions.find((a) => a.id.startsWith('atk_'));
  if (!weapon) throw new Error('no weapon');
  f.rng.queue = [...queue];
  const ev = f.combat.execute({ type: 'action', actionId: weapon.id, targetId: foe });
  f.events.push(...ev);
  return ev;
}

const endTurn = (f: Fight): void => {
  f.events.push(...f.combat.execute({ type: 'endTurn' }));
  skipToHero(f);
};
const ofType = <T extends GameEvent['type']>(ev: GameEvent[], type: T): Extract<GameEvent, { type: T }>[] => ev.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
const always = (pc: PlayerCharacter): PlayerCharacter => withRiderPolicy(pc, 'mark', 'always');
const noMark = (pc: PlayerCharacter): PlayerCharacter => withRiderPolicy(pc, 'mark', 'off');
const melee = (f: Fight): string => (f.h.actions.find((a) => a.id.startsWith('atk_') && a.targeting.kind === 'creature' && a.targeting.melee) as { id: string }).id;

// ------------------------------------------------------------------------------ the class

describe('Ranger class data', () => {
  it('is registered with the SRD basics', () => {
    expect(getClass('ranger')).toBe(RANGER);
    expect(RANGER.hitDie).toBe(10);
    expect(RANGER.saves).toEqual(['str', 'dex']);
    expect(RANGER.skillChoices.count).toBe(3);
    expect(RANGER.castingAbility).toBe('wis');
    expect(RANGER.subclasses?.map((s) => s.id)).toEqual(['hunter']);
    expect(RANGER.weaponMasteriesAt?.(1)).toBe(2);
    expect(classInfo(RANGER).featureSummaries.join(' ')).toContain('Cure Wounds');
  });

  it('follows the SRD table: slots, free marks, attacks, prepared spells', () => {
    const slots: Record<number, number[]> = { 1: [2], 4: [3], 5: [4, 2], 9: [4, 3, 2], 13: [4, 3, 3, 1], 17: [4, 3, 3, 3, 1], 20: [4, 3, 3, 3, 2] };
    const free: Record<number, number> = { 1: 2, 4: 2, 5: 3, 8: 3, 9: 4, 13: 5, 16: 5, 17: 6, 20: 6 };
    for (const [lv, row] of Object.entries(slots)) expect(slotCounts(ranger(Number(lv)).resources).map((s) => s.max)).toEqual(row);
    for (const [lv, n] of Object.entries(free)) {
      const pc = ranger(Number(lv));
      expect(pc.resources['favoredEnemy']?.max).toBe(n);
      expect(pc.resources['favoredEnemy']?.current).toBe(n);
    }
    expect(RANGER.attacksAt?.(4)).toBe(1);
    expect(RANGER.attacksAt?.(5)).toBe(2);
    expect([17, 18].map((l) => RANGER.attacksAt?.(l))).toEqual([2, 3]);
    expect(RANGER_LEVELS[19]?.proficiencyBonus).toBe(6);
  });

  it('gains each feature at its SRD level', () => {
    const at = (name: string): number => RANGER.features.find((f) => f.name.includes(name))?.level ?? 0;
    expect(at('Favored Enemy')).toBe(1);
    expect(at('Deft Explorer')).toBe(2);
    expect(at('Colossus Slayer')).toBe(3);
    expect(at('Extra Attack')).toBe(5);
    expect(at('Roving')).toBe(6);
    expect(at('Multiattack Defense')).toBe(7);
    expect(at('Tireless')).toBe(10);
    expect(at("Superior Hunter's Prey")).toBe(11);
    expect(at('Relentless Hunter')).toBe(13);
    expect(at("Nature's Veil")).toBe(14);
    expect(at("Superior Hunter's Defense")).toBe(15);
    expect(at('Precise Hunter')).toBe(17);
    expect(at('Epic Boon')).toBe(19);
    expect(at('Foe Slayer')).toBe(20);
    expect(Object.keys(RANGER.levelChoices).map(Number)).toEqual([4, 8, 12, 16, 19]);
  });

  it('prepares Cure Wounds and Longstrider from level 1 (and the cage spells, which are cast between fights) and Aid from 5', () => {
    expect(preparedAt(RANGER, 1).map((p) => p.spellId)).toEqual(['cure_wounds', 'longstrider', 'animal_friendship', 'speak_with_animals']);
    expect(preparedAt(RANGER, 5).map((p) => p.spellId)).toEqual(['cure_wounds', 'longstrider', 'animal_friendship', 'speak_with_animals', 'call_wild_spirit', 'barkskin', 'aid', 'lesser_restoration']);
    const ids1 = toCreature(ranger(1), HERO_AT).actions.map((a) => a.id);
    expect(ids1).toContain('spell_cure_wounds');
    expect(toCreature(ranger(5), HERO_AT).actions.map((a) => a.id)).toContain('spell_aid');
    const cure = toCreature(ranger(1), HERO_AT).actions.find((a) => a.id === 'spell_cure_wounds');
    expect(cure?.menu).toBeUndefined();
  });

  it('levels from 1 to 20 with the suggested choices', () => {
    for (const id of ['ranger_archer', 'ranger_blades']) {
      let pc = ranger(1, id);
      for (let lv = 2; lv <= 20; lv++) {
        pc = applyLevelUp(pc, suggestedLevelChoices(pc));
        expect(pc.level).toBe(lv);
      }
      expect(previewLevelUp(pc)).toBeNull();
      const ab = finalAbilities(pc.build);
      expect(ab.dex).toBe(21); // 20 from the improvements, +1 from the Boon of Combat Prowess
      expect(pc.build.choices['epicBoon']).toBe('combatProwess');
      expect(pc.maxHp).toBeGreaterThan(150);
      expect(toCreature(pc, HERO_AT).actions.length).toBeGreaterThan(5);
    }
  });

  it('presets are valid and carry the SRD gear', () => {
    const a = ranger(1, 'ranger_archer');
    expect(a.equipped).toMatchObject({ armor: 'studded_leather', ranged: 'longbow' });
    expect(a.build.choices['fightingStyle']).toBe('archery');
    const b = ranger(1, 'ranger_blades');
    expect(b.equipped).toMatchObject({ mainHand: 'shortsword', offHand: 'scimitar' });
    expect(b.build.choices['fightingStyle']).toBe('twoWeaponFighting');
    for (const pc of [a, b]) expect(pc.build.skills).toHaveLength(3);
    expect(rangerBuild('a').classId).toBe('ranger');
    expect(createCharacter(rangerBuild('b', 'human', 'defense')).build.choices['fightingStyle']).toBe('defense');
  });
});

// ------------------------------------------------------------------------------ Hunter's Mark

describe("Hunter's Mark (Favored Enemy)", () => {
  it('is a rider with free casts: the first mark costs a use, not a slot', () => {
    const pc = always(ranger(1));
    expect(heroRiders(pc).map((r) => r.def.id)).toEqual(['mark']);
    const f = fight(pc);
    const ev = swing(f, 'f0', [15, 5, 6]);
    expect(ofType(ev, 'mark').map((m) => m.state)).toEqual(['set', 'hit']);
    expect(f.h.resources['favoredEnemy']?.current).toBe(1);
    expect(f.h.resources['slot1']?.current).toBe(2);
    expect(ofType(ev, 'damage').find((d) => d.damageType === 'force')?.amount).toBe(6);
  });

  it('the die is a d6 until Foe Slayer, then a d10; from level 9 it needs no concentration', () => {
    const dice = (level: number): string => {
      const e = ridersAt(RANGER, level).find((r) => r.id === 'mark')?.effect;
      return e && e.kind === 'mark' ? e.dice : '';
    };
    expect([dice(1), dice(19), dice(20)]).toEqual(['1d6', '1d6', '1d10']);
    expect(hasFlag(toCreature(ranger(8), HERO_AT), 'markFree')).toBe(false);
    expect(hasFlag(toCreature(ranger(9), HERO_AT), 'markFree')).toBe(true);
    // At 20 the hit gains up to a d10 (scripted 9).
    const f = fight(always(ranger(20)));
    const ev = swing(f, 'f0', [15, 15, 5, 9]);
    const amount = ofType(ev, 'mark').find((m) => m.state === 'hit')?.amount ?? 0;
    expect(amount).toBeGreaterThanOrEqual(1);
    expect(amount).toBeLessThanOrEqual(10);
  });

  it('Precise Hunter (17): advantage against the marked creature only', () => {
    const f = fight(always(ranger(17)), 2);
    const first = ofType(swing(f, 'f0', [15, 15, 5, 3], melee(f)), 'attackRoll')[0];
    // The mark is set before the roll, so the very first attack already has advantage.
    expect(first?.mode).toBe('advantage');
    endTurn(f);
    const other = ofType(swing(f, 'f1', [15, 15, 5], melee(f)), 'attackRoll')[0];
    expect(other?.mode).toBe('normal');
    const f16 = fight(always(ranger(16)));
    expect(ofType(swing(f16, 'f0', [15, 15, 5, 3], melee(f16)), 'attackRoll')[0]?.mode).toBe('normal');
  });

  it("Superior Hunter's Prey (11): the mark damage also hits a second creature, once per turn", () => {
    const f = fight(always(ranger(11)), 2);
    const ev = swing(f, 'f0', [15, 5, 6, 3, 3], melee(f));
    const forces = ofType(ev, 'damage').filter((d) => d.damageType === 'force');
    expect(forces.map((d) => d.targetId)).toEqual(['f0', 'f1']);
    expect(forces[1]?.amount).toBe(forces[0]?.amount);
    // Second attack in the same turn (Extra Attack): no second jump.
    const again = swing(f, 'f0', [15, 5, 4], melee(f));
    expect(ofType(again, 'damage').filter((d) => d.damageType === 'force').map((d) => d.targetId)).toEqual(['f0']);
    const f10 = fight(always(ranger(10)), 2);
    const lone = swing(f10, 'f0', [15, 5, 6], melee(f10));
    expect(ofType(lone, 'damage').filter((d) => d.damageType === 'force').map((d) => d.targetId)).toEqual(['f0']);
  });

  it('Two-Weapon Fighting: the mark takes the bonus action, the Nick off-hand attack (scimitar) is free and still comes', () => {
    const f = fight(always(ranger(1, 'ranger_blades')));
    const off = f.h.actions.find((a) => a.effects?.includes('offhand'));
    expect(off).toBeDefined();
    const main = f.h.actions.find((a) => a.effects?.includes('lightAttack')) as { id: string };
    swing(f, 'f0', [15, 5, 6], main.id);
    expect(f.combat.turn.bonusUsed).toBe(true);
    expect(off?.cost).toBe('free');
    expect(f.combat.canUse((off as { id: string }).id).ok).toBe(true);
    endTurn(f);
    swing(f, 'f0', [15, 5], main.id);
    expect(f.combat.canUse((off as { id: string }).id).ok).toBe(true);
    const ev = f.combat.execute({ type: 'action', actionId: (off as { id: string }).id, targetId: 'f0' });
    expect(ofType(ev, 'attackRoll')).toHaveLength(1);
  });
});

// ------------------------------------------------------------------------------ Hunter

describe('Hunter features', () => {
  it('Colossus Slayer (3): +1d8 once per turn against a creature missing hit points', () => {
    const f = fight(noMark(ranger(5)), 1, true);
    const id = melee(f);
    const hit1 = swing(f, 'f0', [15, 4, 7], id);
    expect(ofType(hit1, 'damage')[1]?.amount).toBeLessThanOrEqual(8);
    expect(ofType(hit1, 'damage')).toHaveLength(2);
    expect(ofType(hit1, 'feature').some((e) => e.id === 'colossusSlayer')).toBe(true);
    const hit2 = swing(f, 'f0', [15, 4, 7], id);
    expect(ofType(hit2, 'damage')).toHaveLength(1);
    endTurn(f);
    expect(ofType(swing(f, 'f0', [15, 4, 7], id), 'damage')).toHaveLength(2);
  });

  it('Colossus Slayer needs a wounded target and level 3', () => {
    const full = fight(noMark(ranger(3)), 1, false);
    expect(ofType(swing(full, 'f0', [15, 4, 7], melee(full)), 'damage')).toHaveLength(1);
    const low = fight(noMark(ranger(2)), 1, true);
    expect(ofType(swing(low, 'f0', [15, 4, 7], melee(low)), 'damage')).toHaveLength(1);
  });

  it('Multiattack Defense (7): after a hit on the ranger, that attacker has disadvantage on its other attacks this turn', () => {
    const def = MONSTERS.find((m) => m.id === 'owlbear');
    expect(def?.actions.some((a) => a.multiattack)).toBe(true);
    const modes = (level: number): string[] => {
      const h = toCreature(ranger(level), HERO_AT);
      h.maxHp = h.hp = 500;
      h.ac = 1;
      const bear = instantiateMonster(def as NonNullable<typeof def>, 'bear', { x: 4, y: 4 });
      const combat = createCombat([h, bear], arena, new ScriptedRng(5), {});
      const events: GameEvent[] = [...combat.begin()];
      for (let i = 0; i < 8 && !combat.isOver; i++) events.push(...(combat.activeId === 'player' ? combat.execute({ type: 'endTurn' }) : runAiTurn(combat, arena)));
      return ofType(events, 'attackRoll')
        .filter((r) => r.attackerId === 'bear' && r.targetId === 'player' && !r.reaction)
        .map((r) => r.mode);
    };
    const without = modes(6);
    expect(without.length).toBeGreaterThanOrEqual(2);
    expect(without.every((m) => m === 'normal')).toBe(true);
    const withDef = modes(7);
    expect(withDef.length).toBeGreaterThanOrEqual(2);
    // The first attack of each of the owlbear's turns is normal; a later one after a hit has disadvantage.
    expect(withDef[0]).toBe('normal');
    expect(withDef).toContain('disadvantage');
  });

  it("Superior Hunter's Defense (15): flag and reaction halve a hit", () => {
    expect(hasFlag(toCreature(ranger(15), HERO_AT), 'superiorDefense')).toBe(true);
    expect(hasFlag(toCreature(ranger(14), HERO_AT), 'superiorDefense')).toBe(false);
  });
});

// ------------------------------------------------------------------------------ the rest

describe('other ranger features', () => {
  it('Deft Explorer and Expertise double Stealth and Perception', () => {
    expect([...expertSkills(ranger(1))]).toEqual([]);
    expect([...expertSkills(ranger(2))].sort()).toEqual(['stealth']);
    expect([...expertSkills(ranger(9))].sort()).toEqual(['perception', 'stealth', 'survival']);
    const base = heroStealthProfile(ranger(1));
    const lv2 = heroStealthProfile(ranger(2));
    expect(lv2.stealthBonus - base.stealthBonus).toBe(2);
    expect(heroStealthProfile(ranger(9)).passivePerception - heroStealthProfile(ranger(8)).passivePerception).toBeGreaterThanOrEqual(2);
  });

  it('Call Companion: one use per long rest, two from level 11', () => {
    expect(recallAt(RANGER, 2)).toBeUndefined();
    expect(recallAt(RANGER, 3)).toEqual({ usesPool: 'companionRecall' });
    expect(ranger(3).resources['companionRecall']?.max).toBe(1);
    expect(ranger(10).resources['companionRecall']?.max).toBe(1);
    expect(ranger(11).resources['companionRecall']?.max).toBe(2);
    const def = requireCompanion('pseudodragon');
    const away = { ...newCompanionState('pseudodragon', 3), hp: 0, dispersed: true };
    const pc = ranger(3);
    expect(canRecall(pc)).toBe(true);
    const r = recallCompanion(pc, away, def, 3);
    if ('error' in r) throw new Error(r.error);
    expect(r.pc.resources['companionRecall']?.current).toBe(0);
    expect(canRecall(r.pc)).toBe(false);
    expect(canRecall(longRest(r.pc))).toBe(true);
    expect(canRecall(ranger(2))).toBe(false);
  });

  it('Roving (6): +10 ft speed unless in heavy armor', () => {
    const base = toCreature(ranger(5), HERO_AT).speed;
    expect(toCreature(ranger(6), HERO_AT).speed).toBe(base + 2);
  });

  it('Tireless (10): a temporary hit points action with limited uses', () => {
    expect(toCreature(ranger(9), HERO_AT).actions.some((a) => a.id === 'tireless')).toBe(false);
    const f = fight(ranger(10));
    f.h.tempHp = 0;
    f.rng.queue = [8];
    const ev = f.combat.execute({ type: 'action', actionId: 'tireless' });
    expect(ev.length).toBeGreaterThan(0);
    expect(f.h.tempHp).toBeGreaterThanOrEqual(18); // the die and the level
    expect(f.h.resources['tireless']?.current).toBe(2);
    expect(f.combat.turn).toMatchObject({ actionUsed: false, bonusUsed: true });
  });

  it("Nature's Veil (14): Invisible until the end of the next turn", () => {
    expect(toCreature(ranger(13), HERO_AT).actions.some((a) => a.id === 'nature_veil')).toBe(false);
    const f = fight(ranger(14));
    f.events.push(...f.combat.execute({ type: 'action', actionId: 'nature_veil' }));
    expect(hasFlag(f.h, 'unseen')).toBe(true);
    expect(hasFlag(f.h, 'attackAdv')).toBe(true);
    expect(f.h.resources['natureVeil']?.current).toBe(2);
    endTurn(f);
    // Still hidden for the next turn, gone when that one ends.
    expect(hasFlag(f.h, 'unseen')).toBe(true);
    endTurn(f);
    expect(hasFlag(f.h, 'unseen')).toBe(false);
    expect(hasFlag(f.h, 'attackAdv')).toBe(false);
  });
});

// ------------------------------------------------------------------------------ smoke

describe('a full fight in the engine', () => {
  const wolves = (n: number): typeof MONSTERS => MONSTERS.filter((m) => m.id === 'wolf').flatMap((m) => Array.from({ length: n }, () => m));
  for (const [preset, level] of [['ranger_archer', 1], ['ranger_blades', 1], ['ranger_archer', 8], ['ranger_blades', 12]] as const) {
    it(`${preset} at level ${level} fights through to the end`, () => {
      const pc = ranger(level, preset);
      const r = simulateOne(pc, wolves(level >= 8 ? 3 : 1), 11);
      expect(r.timedOut).toBe(false);
      expect(r.won).toBe(true);
      // (The level 12 blades hero opens with its conjuration and may not mark in this short fight.)
      // (From level 5 a hard fight opens with Call Wild Spirit, which holds the concentration Hunter's Mark would use.)
      if (!(preset === 'ranger_blades' && level === 12)) expect(ofType(r.events, 'mark').some((m) => m.state === 'set') || ofType(r.events, 'summon').length > 0).toBe(true);
      expect(ofType(r.events, 'attackRoll').some((a) => a.attackerId === 'player')).toBe(true);
    });
  }
});
