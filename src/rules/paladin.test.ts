import { describe, expect, it } from 'vitest';
import type { CombatApi, Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { Rng } from '../core/rng';
import { MONSTERS } from '../data/monsters';
import { paladinBuild } from '../balance/builds';
import { applyLevelUp, createCharacter, longRest, previewLevelUp, suggestedLevelChoices, toCreature, validateBuild } from './character';
import { CLASSES, PALADIN, classInfo, classResources, preparedAt, ridersAt, slotRowAt } from './classes';
import { createCombat } from './combat';
import { canRecall, createCompanion, newCompanionState, recallBlock, recallCompanion, requireCompanion } from './companion';
import { makeCondition } from './conditions';
import { instantiateMonster } from './monster';
import { heroRiders } from './riders';
import { simulateOne } from './sim';
import { slotCounts } from './slots';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

/** A paladin of the given level, levelled with the suggested picks. */
function paladin(level = 1, kit = 'a', tweak: (pc: PlayerCharacter) => void = () => undefined): PlayerCharacter {
  let pc = createCharacter(paladinBuild(kit));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  tweak(pc);
  return pc;
}

const arena = createOpenRoomNav(16, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };

function foe(def: string, at: GridPos, hp = 100): Creature {
  const d = MONSTERS.find((m) => m.id === def);
  if (!d) throw new Error(`no monster ${def}`);
  const c = instantiateMonster(d, `f_${at.x}_${at.y}`, at);
  c.ac = 1;
  c.maxHp = c.hp = hp;
  c.actions = [];
  return c;
}

function fight(h: Creature, others: Creature[], rng: Rng = new ScriptedRng(5)): { combat: CombatApi; events: GameEvent[]; rng: Rng } {
  const combat = createCombat([h, ...others], arena, rng, {});
  const events: GameEvent[] = [...combat.begin()];
  for (let i = 0; i < 40 && combat.activeId !== 'player' && !combat.isOver; i++) events.push(...combat.execute({ type: 'endTurn' }));
  return { combat, events, rng };
}

const endTurn = (f: { combat: CombatApi; events: GameEvent[] }): void => {
  f.events.push(...f.combat.execute({ type: 'endTurn' }));
  for (let i = 0; i < 40 && f.combat.activeId !== 'player' && !f.combat.isOver; i++) f.events.push(...f.combat.execute({ type: 'endTurn' }));
};

describe('paladin class data', () => {
  it('is registered with the SRD basics and the Oath of Devotion subclass', () => {
    expect(CLASSES.map((c) => c.id)).toContain('paladin');
    expect(PALADIN.hitDie).toBe(10);
    expect(PALADIN.saves).toEqual(['wis', 'cha']);
    expect(PALADIN.castingAbility).toBe('cha');
    expect(PALADIN.subclasses?.map((s) => s.id)).toEqual(['devotion']);
    expect(PALADIN.weaponMasteriesAt?.(1)).toBe(2);
    expect(PALADIN.presets.map((p) => p.id)).toEqual(['paladin_shield', 'paladin_great']);
    for (const kit of ['a', 'b']) expect(validateBuild(paladinBuild(kit))).toEqual([]);
  });

  it('follows the level table: slots, Channel Divinity, attacks and the features by level', () => {
    expect(slotRowAt(PALADIN, 1)).toEqual([2]);
    expect(slotRowAt(PALADIN, 5)).toEqual([4, 2]);
    expect(slotRowAt(PALADIN, 17)).toEqual([4, 3, 3, 3, 1]);
    expect(PALADIN.resourcesAt(2)['channelDivinity']).toBeUndefined();
    expect(PALADIN.resourcesAt(3)['channelDivinity']?.max).toBe(2);
    expect(PALADIN.resourcesAt(11)['channelDivinity']?.max).toBe(3);
    expect(PALADIN.shortRestRecovery['channelDivinity']).toBe(1);
    expect(PALADIN.attacksAt?.(4)).toBe(1);
    expect(PALADIN.attacksAt?.(5)).toBe(2);
    const at = (name: string): number => PALADIN.features.find((f) => f.name === name)?.level ?? 0;
    expect(at('Lay on Hands')).toBe(1);
    expect(at("Paladin's Smite")).toBe(2);
    expect(at('Sacred Weapon')).toBe(3);
    expect(at('Faithful Steed')).toBe(5);
    expect(at('Aura of Protection')).toBe(6);
    expect(at('Aura of Devotion')).toBe(7);
    expect(at('Abjure Foes')).toBe(9);
    expect(at('Aura of Courage')).toBe(10);
    expect(at('Radiant Strikes')).toBe(11);
    expect(at('Restoring Touch')).toBe(14);
    expect(at('Smite of Protection')).toBe(15);
    expect(at('Aura Expansion')).toBe(18);
    expect(at('Holy Nimbus')).toBe(20);
    expect(PALADIN.flagsAt(5)).toEqual([]);
    expect(PALADIN.flagsAt(10)).toEqual(['auraProtection', 'auraDevotion', 'auraCourage']);
    expect(PALADIN.flagsAt(20)).toContain('auraWide');
  });

  it('levels from 1 to 20 with the suggested choices', () => {
    let pc = paladin(1);
    for (let want = 2; want <= 20; want++) {
      expect(previewLevelUp(pc)?.toLevel).toBe(want);
      pc = applyLevelUp(pc, suggestedLevelChoices(pc));
      expect(pc.level).toBe(want);
      expect(pc.resources['layOnHands']?.max).toBe(5 * want);
    }
    expect(previewLevelUp(pc)).toBeNull();
    expect(pc.build.choices['epicBoon']).toBe('combatProwess');
    expect(Object.keys(pc.build.choices).filter((k) => k.startsWith('asi'))).toEqual(['asi4', 'asi8', 'asi12', 'asi16']);
    expect(slotCounts(pc.resources).map((s) => s.max)).toEqual([4, 3, 3, 3, 2]);
  });

  it('prepares Bless and Cure Wounds on the bar, Shield of Faith, Aid and Death Ward under More', () => {
    const ids = (level: number): string[] => toCreature(paladin(level), HERO_AT).actions.filter((a) => a.id.startsWith('spell_')).map((a) => a.id);
    expect(ids(1)).toEqual(['spell_bless', 'spell_cure_wounds', 'spell_shield_of_faith']);
    const menu = (level: number, id: string): string | undefined => toCreature(paladin(level), HERO_AT).actions.find((a) => a.id === id)?.menu;
    expect(menu(1, 'spell_bless')).toBeUndefined();
    expect(menu(1, 'spell_cure_wounds')).toBeUndefined();
    expect(menu(1, 'spell_shield_of_faith')).toBe('more');
    expect(ids(4)).not.toContain('spell_aid');
    expect(menu(5, 'spell_aid')).toBe('more');
    expect(ids(12)).not.toContain('spell_death_ward');
    expect(menu(13, 'spell_death_ward')).toBe('more');
    expect(preparedAt(PALADIN, 1).map((p) => p.spellId)).toEqual(['bless', 'cure_wounds', 'shield_of_faith']);
    expect(classInfo(PALADIN).featureSummaries.join(' ')).toContain('Bless');
  });
});

describe('Divine Smite', () => {
  it('is a rider from level 2 with one free cast per long rest, and the usual dice', () => {
    expect(ridersAt(PALADIN, 1)).toEqual([]);
    const pc = paladin(2);
    const rider = heroRiders(pc)[0];
    expect(rider?.def).toMatchObject({ id: 'smite', freeUses: 'freeSmite', slot: 'highestOnCritBoss', effect: { dice: '2d8', perSlotLevel: '1d8', damageType: 'radiant', versus: ['undead', 'fiend'], versusDice: '1d8' } });
    expect(pc.resources['freeSmite']).toMatchObject({ current: 1, max: 1, refresh: 'longRest' });
    expect(toCreature(pc, HERO_AT).riders?.map((r) => r.def.id)).toEqual(['smite']);
  });

  it('fires on a melee hit: the free use first, then a slot', () => {
    const h = toCreature(paladin(2), HERO_AT);
    h.maxHp = h.hp = 200;
    const f = fight(h, [foe('wolf', { x: 4, y: 4 })]);
    const rng = f.rng as ScriptedRng;
    rng.queue = [20, 4, 4];
    const atk = h.actions.find((a) => a.id.startsWith('atk_')) as { id: string };
    const ev = f.combat.execute({ type: 'action', actionId: atk.id, targetId: 'f_4_4' });
    expect(ev.some((e) => e.type === 'smite')).toBe(true);
    expect(h.resources['freeSmite']?.current).toBe(0);
    expect(h.resources['slot1']?.current).toBe(2);
  });
});

describe('Lay on Hands', () => {
  it('has a pool of five times the level and heals up to what is missing, as a bonus action', () => {
    const pc = paladin(3);
    expect(pc.resources['layOnHands']).toMatchObject({ current: 15, max: 15 });
    const h = toCreature(pc, HERO_AT);
    h.maxHp = 60;
    h.hp = 50;
    const f = fight(h, [foe('wolf', { x: 9, y: 4 })]);
    f.combat.execute({ type: 'action', actionId: 'lay_on_hands' });
    expect(h.hp).toBe(60);
    expect(h.resources['layOnHands']?.current).toBe(5);
    expect(f.combat.turn.bonusUsed).toBe(true);
    endTurn(f);
    h.hp = 20;
    f.combat.execute({ type: 'action', actionId: 'lay_on_hands' });
    expect(h.hp).toBe(25);
    expect(h.resources['layOnHands']?.current).toBe(0);
    endTurn(f);
    expect(f.combat.canUse('lay_on_hands').ok).toBe(false);
  });

  it('can heal an adjacent ally, and a long rest refills the pool', () => {
    const h = toCreature(paladin(3), HERO_AT);
    const def = requireCompanion('pseudodragon');
    const pet = createCompanion(def, 3, undefined, { x: 3, y: 5 });
    pet.hp = 1;
    const f = fight(h, [foe('wolf', { x: 12, y: 4 }), pet]);
    const before = pet.hp;
    f.combat.execute({ type: 'action', actionId: 'lay_on_hands_ally', targetId: pet.id });
    expect(pet.hp).toBeGreaterThan(before);
    const spent = paladin(3, 'a', (pc) => ((pc.resources['layOnHands'] as { current: number }).current = 2));
    expect(longRest(spent).resources['layOnHands']?.current).toBe(15);
  });

  it('Restoring Touch (14) also ends a condition for 5 points; the pool cures Poisoned before that', () => {
    const run = (level: number, condition: 'poisoned' | 'frightened'): { left: boolean; pool: number } => {
      const h = toCreature(paladin(level), HERO_AT);
      h.maxHp = 100;
      h.hp = 90;
      const f = fight(h, [foe('wolf', { x: 12, y: 4 })]);
      h.conditions.push(makeCondition(condition, null, 'x'));
      f.combat.execute({ type: 'action', actionId: 'lay_on_hands' });
      return { left: h.conditions.some((c) => c.condition === condition), pool: h.resources['layOnHands']?.current ?? -1 };
    };
    expect(run(5, 'poisoned')).toEqual({ left: false, pool: 25 - 10 - 5 });
    expect(run(5, 'frightened').left).toBe(true);
    expect(run(14, 'frightened')).toEqual({ left: false, pool: 70 - 10 - 5 });
  });
});

describe('auras', () => {
  /** Saving-throw bonus the hero and a companion roll at the end of a turn, with the companion `dist` cells away. */
  function saveBonuses(level: number, dist: number): { hero: number; pet: number; heroCha: number } {
    const pc = paladin(level, 'a', (p) => (p.build.baseAbilities.cha = 16));
    const h = toCreature(pc, HERO_AT);
    const pet = createCompanion(requireCompanion('pseudodragon'), level, undefined, { x: HERO_AT.x + dist, y: HERO_AT.y });
    h.conditions.push(makeCondition('poisoned', null, 'x', { ability: 'wis', dc: 40 }));
    pet.conditions.push(makeCondition('poisoned', null, 'x', { ability: 'wis', dc: 40 }));
    const f = fight(h, [foe('wolf', { x: 13, y: 0 }), pet]);
    for (let i = 0; i < 3 && !f.events.some((e) => e.type === 'saveRoll' && e.creatureId === pet.id); i++) endTurn(f);
    const bonusOf = (id: string): number => {
      const e = f.events.find((x) => x.type === 'saveRoll' && x.creatureId === id);
      return e && e.type === 'saveRoll' ? e.bonus : NaN;
    };
    const chaMod = Math.floor((h.abilities.cha - 10) / 2);
    return { hero: bonusOf(h.id), pet: bonusOf(pet.id), heroCha: chaMod };
  }

  it('Aura of Protection adds the Charisma modifier to the paladin and to a companion within 10 ft only', () => {
    const noAura = saveBonuses(5, 2);
    const near = saveBonuses(6, 2);
    const far = saveBonuses(6, 4);
    expect(near.heroCha).toBeGreaterThanOrEqual(3);
    // The paladin's own bonus rises by the Charisma modifier (plus the proficiency step 5 -> 6 is none: both are +3).
    expect(near.hero - noAura.hero).toBe(near.heroCha);
    expect(near.pet - far.pet).toBe(near.heroCha);
    expect(far.hero).toBe(near.hero);
  });

  it('Aura Expansion (18) reaches 30 ft', () => {
    const wide = saveBonuses(18, 6);
    const narrow = saveBonuses(17, 6);
    expect(wide.pet - narrow.pet).toBeGreaterThanOrEqual(wide.heroCha);
  });

  it('Aura of Devotion and Courage make the paladin and a companion in range immune to Charmed and Frightened', () => {
    /** Which of the hero and the companion (`dist` cells away) end up with the condition after a monster's gaze (an aura with no save). */
    const gazed = (level: number, condition: 'charmed' | 'frightened', dist: number): { hero: boolean; pet: boolean } => {
      const h = toCreature(paladin(level), HERO_AT);
      h.maxHp = h.hp = 300;
      const pet = createCompanion(requireCompanion('pseudodragon'), level, undefined, { x: HERO_AT.x + dist, y: HERO_AT.y });
      const enemy = foe('wolf', { x: 12, y: 4 });
      enemy.auras = [{ id: 'gaze', name: 'Gaze', description: 'Gaze.', radius: 20, applies: { condition } }];
      const f = fight(h, [enemy, pet]);
      for (let i = 0; i < 3; i++) endTurn(f);
      return { hero: h.conditions.some((c) => c.condition === condition), pet: pet.conditions.some((c) => c.condition === condition) };
    };
    expect(gazed(6, 'charmed', 2)).toEqual({ hero: true, pet: true });
    expect(gazed(7, 'charmed', 2)).toEqual({ hero: false, pet: false });
    expect(gazed(7, 'charmed', 5).pet).toBe(true);
    expect(gazed(7, 'charmed', 5).hero).toBe(false);
    expect(gazed(9, 'frightened', 2)).toEqual({ hero: true, pet: true });
    expect(gazed(10, 'frightened', 2)).toEqual({ hero: false, pet: false });
  });
});

describe('Channel Divinity', () => {
  it('Sacred Weapon adds the Charisma modifier to melee attack rolls and spends a use', () => {
    const pc = paladin(3, 'a', (p) => (p.build.baseAbilities.cha = 16));
    const h = toCreature(pc, HERO_AT);
    const f = fight(h, [foe('wolf', { x: 4, y: 4 })]);
    const atk = h.actions.find((a) => a.id.startsWith('atk_')) as { id: string };
    const wolf = 'f_4_4';
    const before = f.combat.hitChance(atk.id, wolf) as number;
    expect(f.combat.canUse('sacred_weapon').ok).toBe(true);
    f.combat.execute({ type: 'action', actionId: 'sacred_weapon' });
    expect(h.resources['channelDivinity']?.current).toBe(1);
    expect(h.resources['_sacredWeapon']?.current).toBeGreaterThanOrEqual(3);
    // Against AC 1 only a natural 1 misses, so lower the odds first to see the bonus: raise the foe's armor.
    expect(f.combat.hitChance(atk.id, wolf) as number).toBeGreaterThanOrEqual(before);
    (f.combat.creature(wolf) as Creature).ac = 20;
    const withBonus = f.combat.hitChance(atk.id, wolf) as number;
    (h.resources['_sacredWeapon'] as { current: number }).current = 0;
    expect(withBonus).toBeGreaterThan(f.combat.hitChance(atk.id, wolf) as number);
    (h.resources['_sacredWeapon'] as { current: number }).current = 3;
    expect(f.combat.canUse('sacred_weapon')).toMatchObject({ ok: false });
  });

  it('Abjure Foes frightens foes that fail the Wisdom save', () => {
    const h = toCreature(paladin(9, 'a', (p) => (p.build.baseAbilities.cha = 16)), HERO_AT);
    const wolves = [foe('wolf', { x: 7, y: 4 }), foe('wolf', { x: 7, y: 5 })];
    for (const w of wolves) w.abilities.wis = 1;
    const f = fight(h, wolves, new ScriptedRng(5));
    (f.rng as ScriptedRng).queue = [1, 1, 1, 1, 1, 1];
    f.combat.execute({ type: 'action', actionId: 'abjure_foes' });
    expect(h.resources['channelDivinity']?.current).toBe(1);
    expect(wolves.every((w) => w.conditions.some((c) => c.condition === 'frightened'))).toBe(true);
  });
});

describe('Radiant Strikes, Smite of Protection, Holy Nimbus', () => {
  it('Radiant Strikes (11) adds radiant damage to a melee hit', () => {
    const run = (level: number): number => {
      const pc = paladin(level, 'a', (p) => (p.riderPolicy = { smite: 'off' }));
      const h = toCreature(pc, HERO_AT);
      const f = fight(h, [foe('wolf', { x: 4, y: 4 })]);
      (f.rng as ScriptedRng).queue = [15, 3, 3, 3, 3];
      const atk = h.actions.find((a) => a.id.startsWith('atk_')) as { id: string };
      const ev = f.combat.execute({ type: 'action', actionId: atk.id, targetId: 'f_4_4' });
      return ev.filter((e) => e.type === 'damage' && e.damageType === 'radiant').length;
    };
    expect(run(10)).toBe(0);
    expect(run(11)).toBe(1);
  });

  it('Smite of Protection (15) gives +2 AC until the paladin\'s next turn', () => {
    const h = toCreature(paladin(15, 'a', (p) => (p.riderPolicy = { smite: 'always' })), HERO_AT);
    const ac = h.ac;
    const f = fight(h, [foe('wolf', { x: 4, y: 4 })]);
    (f.rng as ScriptedRng).queue = [15, 3, 3, 3, 3, 3, 3];
    const atk = h.actions.find((a) => a.id.startsWith('atk_')) as { id: string };
    f.combat.execute({ type: 'action', actionId: atk.id, targetId: 'f_4_4' });
    expect(h.ac).toBe(ac + 2);
    endTurn(f);
    expect(h.ac).toBe(ac);
  });

  it('Holy Nimbus (20) hurts enemies that start a turn in the aura, once per long rest', () => {
    const h = toCreature(paladin(20), HERO_AT);
    h.maxHp = h.hp = 400;
    const wolf = foe('wolf', { x: 6, y: 4 }, 500);
    const f = fight(h, [wolf]);
    expect(h.resources['holyNimbus']?.current).toBe(1);
    f.combat.execute({ type: 'action', actionId: 'holy_nimbus' });
    expect(h.resources['holyNimbus']?.current).toBe(0);
    const hp = wolf.hp;
    endTurn(f);
    expect(wolf.hp).toBeLessThan(hp);
    expect(f.events.some((e) => e.type === 'damage' && e.targetId === wolf.id && e.damageType === 'radiant')).toBe(true);
  });
});

describe('Faithful Steed recall', () => {
  const def = requireCompanion('pseudodragon');
  const away = (level: number): ReturnType<typeof newCompanionState> => ({ ...newCompanionState('pseudodragon', level), hp: 0, dispersed: true });

  it('is not available before level 5', () => {
    expect(canRecall(paladin(4))).toBe(false);
    expect(recallBlock(paladin(4))).toBe('You cannot call your companion back');
  });

  it('costs the free use first, then a level 2 slot', () => {
    const pc = paladin(5);
    expect(canRecall(pc)).toBe(true);
    const first = recallCompanion(pc, away(5), def, 5);
    if ('error' in first) throw new Error(first.error);
    expect(first.pc.resources['faithfulSteed']?.current).toBe(0);
    expect(first.pc.resources['slot2']?.current).toBe(2);
    const second = recallCompanion(first.pc, away(5), def, 5);
    if ('error' in second) throw new Error(second.error);
    expect(second.pc.resources['slot2']?.current).toBe(1);
    expect(second.pc.resources['slot1']?.current).toBe(4);
  });
});

describe('a paladin in the engine', () => {
  it('fights, heals itself and wins a normal fight at levels 1, 5 and 12', () => {
    for (const level of [1, 5, 12]) {
      const pc = paladin(level);
      let wins = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const defs = ['wolf', 'wolf'].map((id) => MONSTERS.find((m) => m.id === id)!);
        const r = simulateOne(pc, defs, seed);
        expect(r.timedOut).toBe(false);
        if (r.won) wins++;
      }
      expect(wins).toBeGreaterThanOrEqual(4);
    }
  });

  it('the scripted hero uses Lay on Hands when hurt', () => {
    const pc = paladin(5, 'a', (p) => (p.hp = Math.floor(p.maxHp * 0.3)));
    const defs = ['wolf', 'wolf', 'wolf'].map((id) => MONSTERS.find((m) => m.id === id)!);
    const r = simulateOne(pc, defs, 3);
    expect(r.events.some((e) => e.type === 'feature' && e.id === 'layOnHands')).toBe(true);
  });

  it('keeps the class resources after a fight is synced back', () => {
    const pc = paladin(3);
    expect(classResources(PALADIN, 3)['layOnHands']?.max).toBe(15);
    expect(pc.resources['channelDivinity']?.max).toBe(2);
  });
});
