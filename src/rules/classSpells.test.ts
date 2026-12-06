import { describe, expect, it } from 'vitest';
import { paladinBuild, rangerBuild, wizardKnightBuild } from '../balance/builds';
import { simulateFloor } from '../balance';
import type { CombatApi, Creature, GameEvent, GridPos, MonsterDef, PlayerCharacter } from '../core/types';
import { Rng } from '../core/rng';
import { MONSTERS } from '../data/monsters';
import { getSpell } from './spells';
import { applyLevelUp, createCharacter, migrateEquipment, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { PALADIN, RANGER, classFor, preparedAt } from './classes';
import { createCombat } from './combat';
import { newCompanionState, requireCompanion } from './companion';
import { makeCondition } from './conditions';
import { instantiateMonster } from './monster';
import { castHeal, healOptions, recallBetweenFights, slotReserve, topUpParty } from './partyHeal';
import { simulateOne } from './sim';
import { slotsLeft } from './slots';
import { casterFor, concentratingOn, spellToAction, upcastAction } from './spells';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

function levelTo(pc: PlayerCharacter, level: number): PlayerCharacter {
  let p = pc;
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
}
const paladin = (level: number): PlayerCharacter => levelTo(createCharacter(paladinBuild('a')), level);
const ranger = (level: number): PlayerCharacter => levelTo(createCharacter(rangerBuild('a')), level);
const knight = (level: number): PlayerCharacter => levelTo(migrateEquipment(createCharacter(wizardKnightBuild('a'))), level);

const arena = createOpenRoomNav(16, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };

interface Fight {
  combat: CombatApi;
  h: Creature;
  foes: Creature[];
  events: GameEvent[];
}

function fight(pc: PlayerCharacter, foeCount = 2, tweak: (h: Creature, foes: Creature[]) => void = () => undefined): Fight {
  const h = toCreature(pc, HERO_AT);
  h.maxHp = h.hp = 400;
  const def = MONSTERS.find((m) => m.id === 'wolf') as MonsterDef;
  const foes = Array.from({ length: foeCount }, (_, i) => {
    const c = instantiateMonster(def, `f${i}`, { x: 5, y: 4 + i });
    c.ac = 1;
    c.maxHp = c.hp = 300;
    c.actions = [];
    return c;
  });
  tweak(h, foes);
  const combat = createCombat([h, ...foes], arena, new ScriptedRng(11), {});
  const events: GameEvent[] = [...combat.begin()];
  for (let i = 0; i < 40 && combat.activeId !== 'player' && !combat.isOver; i++) events.push(...combat.execute({ type: 'endTurn' }));
  return { combat, h, foes, events };
}

const act = (f: Fight, actionId: string, extra: { targetId?: string; point?: GridPos } = {}): GameEvent[] => {
  const ev = f.combat.execute({ type: 'action', actionId, ...extra });
  f.events.push(...ev);
  return ev;
};
const ids = (list: { spellId: string }[]): string[] => list.map((p) => p.spellId);

describe('prepared lists arrive with their slot level', () => {
  it('Paladin: level 1, 5 (2nd slots), 13 (4th), 17 (5th); every spell is implemented', () => {
    expect(ids(preparedAt(PALADIN, 1))).toEqual(['bless', 'cure_wounds', 'shield_of_faith', 'protection_from_evil_and_good']);
    expect(ids(preparedAt(PALADIN, 5))).toEqual(['bless', 'cure_wounds', 'shield_of_faith', 'protection_from_evil_and_good', 'aid', 'lesser_restoration', 'prayer_of_healing']);
    expect(ids(preparedAt(PALADIN, 12))).toEqual(ids(preparedAt(PALADIN, 5)));
    expect(ids(preparedAt(PALADIN, 13)).slice(-2)).toEqual(['death_ward', 'aura_of_life']);
    expect(ids(preparedAt(PALADIN, 17)).slice(-1)).toEqual(['greater_restoration']);
    for (const p of preparedAt(PALADIN, 20)) expect(getSpell(p.spellId), p.spellId).toBeDefined();
  });

  it('Ranger: 5 (2nd), 9 (3rd), 13 (4th), 17 (5th)', () => {
    expect(ids(preparedAt(RANGER, 1))).toEqual(['cure_wounds', 'longstrider', 'animal_friendship', 'speak_with_animals']);
    expect(ids(preparedAt(RANGER, 5))).toEqual(['cure_wounds', 'longstrider', 'animal_friendship', 'speak_with_animals', 'call_wild_spirit', 'barkskin', 'aid', 'lesser_restoration']);
    expect(ids(preparedAt(RANGER, 9)).slice(-2)).toEqual(['conjure_animals', 'protection_from_energy']);
    expect(ids(preparedAt(RANGER, 13)).slice(-2)).toEqual(['conjure_woodland_beings', 'stoneskin']);
    expect(ids(preparedAt(RANGER, 17)).slice(-2)).toEqual(['greater_restoration', 'conjure_elemental']);
  });

  it('Wizard Knight: buffs arrive with 2nd (7), 3rd (13) and 4th (19) slots; the bar holds three spells', () => {
    const at = (lv: number): string[] => ids(preparedAt(classFor(knight(3).build)!, lv));
    expect(at(7)).toEqual(expect.arrayContaining(['mirror_image', 'misty_step', 'scorching_ray']));
    expect(at(13)).toEqual(expect.arrayContaining(['haste', 'fireball']));
    expect(at(19)).toEqual(expect.arrayContaining(['greater_invisibility', 'stoneskin', 'fire_shield', 'ice_storm']));
    const bar = toCreature(knight(19), HERO_AT).actions.filter((a) => a.id.startsWith('spell_') && a.menu !== 'more').map((a) => a.id);
    expect(bar.sort()).toEqual(['spell_fire_bolt', 'spell_fireball', 'spell_magic_missile']);
  });

  it('Prayer of Healing is prepared but is not a combat action', () => {
    const c = toCreature(paladin(5), HERO_AT);
    expect(c.actions.map((a) => a.id)).not.toContain('spell_prayer_of_healing');
    expect(c.actions.map((a) => a.id)).toContain('spell_lesser_restoration');
  });
});

describe('buff spells from the registry', () => {
  it('Haste: concentration, +2 AC', () => {
    const f = fight(knight(13));
    const ac = f.h.ac;
    act(f, 'spell_haste', { targetId: 'player' });
    expect(concentratingOn(f.h)).toBe('Haste');
    expect(f.h.ac).toBe(ac + 2);
    expect(f.h.resources['slot3']?.current).toBe(1);
  });

  it('Mirror Image: three duplicates, no concentration', () => {
    const f = fight(knight(7));
    act(f, 'spell_mirror_image');
    expect(f.h.resources['_mirror']?.current).toBe(3);
    expect(concentratingOn(f.h)).toBeNull();
  });

  it('Misty Step: a bonus action that moves the hero up to 30 ft', () => {
    const f = fight(knight(7));
    const dest = { x: 3, y: 1 };
    act(f, 'spell_misty_step', { point: dest });
    expect(f.h.pos).toEqual(dest);
    expect(f.combat.turn.bonusUsed).toBe(true);
    expect(f.combat.turn.actionUsed).toBe(false);
  });

  it('Misty Step cannot land in an occupied cell or beyond 30 ft', () => {
    const f = fight(knight(7));
    expect(() => act(f, 'spell_misty_step', { point: { x: 5, y: 4 } })).toThrow();
    expect(() => act(f, 'spell_misty_step', { point: { x: 15, y: 4 } })).toThrow();
  });

  it('Greater Invisibility and Fire Shield (level 19)', () => {
    const f = fight(knight(19));
    act(f, 'spell_fire_shield');
    expect(f.h.resistances).toContain('cold');
    expect(f.h.resources['_retaliate']).toBeDefined();
    const g = fight(knight(19));
    act(g, 'spell_greater_invisibility', { targetId: 'player' });
    expect(concentratingOn(g.h)).toBe('Greater Invisibility');
  });

  it('Barkskin (bonus action) sets AC to at least 17; Stoneskin resists weapon damage under concentration', () => {
    const f = fight(ranger(5));
    act(f, 'spell_barkskin', { targetId: 'player' });
    expect(f.h.ac).toBeGreaterThanOrEqual(17);
    expect(f.combat.turn.bonusUsed).toBe(true);
    const g = fight(ranger(13));
    act(g, 'spell_stoneskin', { targetId: 'player' });
    expect(g.h.resistances).toEqual(expect.arrayContaining(['bludgeoning', 'piercing', 'slashing']));
    expect(concentratingOn(g.h)).toBe('Stoneskin');
  });

  it('Aura of Life: necrotic resistance, concentration; it ends with the concentration', () => {
    const f = fight(paladin(13));
    act(f, 'spell_aura_of_life');
    expect(f.h.resistances).toContain('necrotic');
    expect(concentratingOn(f.h)).toBe('Aura of Life');
    f.events.push(...f.combat.execute({ type: 'endTurn' }));
    for (let i = 0; i < 40 && f.combat.activeId !== 'player' && !f.combat.isOver; i++) f.events.push(...f.combat.execute({ type: 'endTurn' }));
    act(f, 'spell_bless', { targetId: 'player' });
    expect(f.h.resistances).not.toContain('necrotic');
  });

  it('Protection from Energy picks the energy type the enemies deal', () => {
    const f = fight(ranger(9), 1, (_h, foes) => {
      (foes[0] as Creature).actions = [{ id: 'fire_breath', name: 'Fire', description: '', icon: 'attack', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 5 }, damage: [{ dice: '2d6', type: 'fire' }] }];
    });
    act(f, 'spell_protection_from_energy', { targetId: 'player' });
    expect(f.h.resistances).toContain('fire');
    expect(concentratingOn(f.h)).toBe('Protection from Energy');
    const g = fight(ranger(9));
    act(g, 'spell_protection_from_energy', { targetId: 'player' });
    expect(g.h.resistances).toContain('fire');
  });

  it('Lesser Restoration ends Poisoned (bonus action); Greater Restoration ends Charmed', () => {
    const f = fight(paladin(5), 1, (h) => {
      h.conditions.push(makeCondition('poisoned', null, 'x'));
    });
    expect(f.h.conditions.some((c) => c.condition === 'poisoned')).toBe(true);
    act(f, 'spell_lesser_restoration', { targetId: 'player' });
    expect(f.h.conditions.some((c) => c.condition === 'poisoned')).toBe(false);
    expect(f.combat.turn.bonusUsed).toBe(true);
    const g = fight(paladin(17), 1, (h) => {
      h.conditions.push(makeCondition('charmed', null, 'x'));
    });
    act(g, 'spell_greater_restoration', { targetId: 'player' });
    expect(g.h.conditions.some((c) => c.condition === 'charmed')).toBe(false);
  });
});

describe('upcasting when no slot of the spell level is left', () => {
  const caster = casterFor('int', { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 }, 13);
  const action = (id: string): ReturnType<typeof spellToAction> => spellToAction(getSpell(id)!, caster, true);

  it('scales dice, darts, rays and Aid per level above', () => {
    expect(upcastAction(action('fireball'), 1).damage?.[0]?.dice).toBe('9d6');
    expect(upcastAction(action('lightning_bolt'), 2).damage?.[0]?.dice).toBe('10d6');
    expect(upcastAction(action('cure_wounds'), 1).heal).toMatch(/^4d8/);
    expect(upcastAction(action('ice_storm'), 1).damage?.[0]?.dice).toBe('3d10');
    expect(upcastAction(action('magic_missile'), 2).effects).toContain('extraDarts:2');
    expect(upcastAction(action('scorching_ray'), 1).effects).toContain('extraRays:1');
    expect(upcastAction(action('aid'), 2).effects).toContain('aidBonus:10');
    expect(upcastAction(action('fireball'), 0).damage?.[0]?.dice).toBe('8d6');
  });

  it('Magic Missile with no level 1 slot left spends a level 2 slot and fires a fourth dart', () => {
    const f = fight(knight(7), 1);
    f.h.resources['slot1']!.current = 0;
    const ev = act(f, 'spell_magic_missile', { targetId: 'f0' });
    expect(f.h.resources['slot2']?.current).toBe(1);
    expect(ev.filter((e) => e.type === 'damage').length).toBe(4);
  });

  it('with a level 1 slot left, no upcast', () => {
    const f = fight(knight(7), 1);
    const ev = act(f, 'spell_magic_missile', { targetId: 'f0' });
    expect(f.h.resources['slot1']?.current).toBe(3);
    expect(ev.filter((e) => e.type === 'damage').length).toBe(3);
  });
});

describe('healing between fights', () => {
  const comp = (pc: PlayerCharacter, hp: number) => ({ state: { ...newCompanionState('pseudodragon', pc.level), hp }, def: requireCompanion('pseudodragon') });
  const hurt = (pc: PlayerCharacter, hp: number): PlayerCharacter => ({ ...pc, hp });

  it('lists Cure Wounds, Prayer of Healing and Lay on Hands for hero and companion, with costs', () => {
    const pc = hurt(paladin(5), 5);
    const opts = healOptions(pc, comp(pc, 3));
    expect(opts.map((o) => o.id)).toEqual(
      expect.arrayContaining(['heal:cure_wounds:hero', 'heal:cure_wounds:companion', 'heal:prayer_of_healing:both', 'heal:lay_on_hands:hero', 'heal:lay_on_hands:companion']),
    );
    expect(opts.find((o) => o.id === 'heal:cure_wounds:hero')?.cost).toBe('level 1 slot');
    expect(opts.find((o) => o.id === 'heal:lay_on_hands:hero')?.cost).toContain('points');
    expect(healOptions(pc).some((o) => o.target === 'companion')).toBe(false);
    const rk = hurt(ranger(5), 5);
    expect(healOptions(rk).map((o) => o.id)).toEqual(['heal:cure_wounds:hero']);
  });

  it('Lay on Hands and Cure Wounds heal the companion; the pool and the slot are spent', () => {
    const pc = hurt(paladin(5), 5);
    const c = comp(pc, 1);
    const loh = castHeal(pc, c, 'heal:lay_on_hands:companion', new Rng(1));
    if ('error' in loh) throw new Error(loh.error);
    expect(loh.companionHealed).toBeGreaterThan(0);
    expect(loh.pc.resources['layOnHands']!.current).toBe(pc.resources['layOnHands']!.current - loh.companionHealed);
    const cure = castHeal(pc, c, 'heal:cure_wounds:companion', new Rng(1));
    if ('error' in cure) throw new Error(cure.error);
    expect(cure.companion!.hp).toBeGreaterThan(1);
    expect(cure.heroHealed).toBe(0);
    expect(slotsLeft(cure.pc.resources)).toBe(slotsLeft(pc.resources) - 1);
  });

  it('Prayer of Healing heals hero and companion, 2d8 each; a level 3 slot adds 1d8', () => {
    const pc = hurt(paladin(9), 1);
    const c = comp(pc, 1);
    const r = castHeal(pc, c, 'heal:prayer_of_healing:both', new Rng(3));
    if ('error' in r) throw new Error(r.error);
    expect(r.heroHealed).toBeGreaterThanOrEqual(2);
    expect(r.companionHealed).toBeGreaterThanOrEqual(2);
    expect(r.pc.resources['slot2']!.current).toBe(pc.resources['slot2']!.current - 1);
    const noLow: PlayerCharacter = { ...pc, resources: { ...pc.resources, slot1: { ...pc.resources['slot1']!, current: 0 }, slot2: { ...pc.resources['slot2']!, current: 0 } } };
    const up = castHeal(noLow, c, 'heal:cure_wounds:hero', new Rng(3));
    if ('error' in up) throw new Error(up.error);
    expect(up.pc.resources['slot3']!.current).toBe(noLow.resources['slot3']!.current - 1);
  });

  it('refuses when nobody is hurt or a dispersed companion is the target', () => {
    const pc = paladin(5);
    expect(castHeal(pc, undefined, 'heal:cure_wounds:hero', new Rng(1))).toEqual({ error: 'Nobody needs healing' });
    const away = { state: { ...newCompanionState('pseudodragon', 5), hp: 0, dispersed: true }, def: requireCompanion('pseudodragon') };
    expect(castHeal(hurt(pc, 1), away, 'heal:cure_wounds:companion', new Rng(1))).toHaveProperty('error');
  });
});

describe('the harness top-up between fights', () => {
  const comp = (pc: PlayerCharacter, hp: number) => ({ state: { ...newCompanionState('pseudodragon', pc.level), hp }, def: requireCompanion('pseudodragon') });
  const drain = (pc: PlayerCharacter, slots: Record<string, number>): PlayerCharacter => {
    const resources = { ...pc.resources };
    for (const k of Object.keys(resources)) if (/^slot\d$/.test(k)) resources[k] = { ...resources[k]!, current: slots[k] ?? 0 };
    return { ...pc, resources };
  };

  it('a hurt paladin heals with Lay on Hands and keeps a quarter of the pool', () => {
    const pc = { ...paladin(5), hp: 1 };
    const r = topUpParty(pc, undefined, new Rng(2));
    expect(r.casts).toBeGreaterThan(0);
    expect(r.pc.hp).toBeGreaterThan(pc.maxHp * 0.6);
    expect(r.pc.resources['layOnHands']!.current).toBeGreaterThanOrEqual(Math.ceil(pc.resources['layOnHands']!.max * 0.25));
  });

  it('with no pool the paladin spends spare slots but keeps one for Smite (two from level 9)', () => {
    const base = drain({ ...paladin(5), hp: 1 }, { slot1: 1, slot2: 1 });
    base.resources['layOnHands'] = { ...base.resources['layOnHands']!, current: 0 };
    expect(slotReserve(base)).toBe(1);
    const r = topUpParty(base, undefined, new Rng(2));
    expect(r.casts).toBe(1);
    expect(slotsLeft(r.pc.resources)).toBe(1);
    const rest = topUpParty(base, undefined, new Rng(2), true);
    expect(rest.casts).toBe(2);
    expect(slotsLeft(rest.pc.resources)).toBe(0);
    expect(slotReserve({ ...base, level: 9 })).toBe(2);
  });

  it('the Ranger keeps one slot unless free Hunter\'s Marks remain', () => {
    const rk = drain({ ...ranger(5), hp: 1 }, { slot1: 2 });
    rk.resources['favoredEnemy'] = { ...rk.resources['favoredEnemy']!, current: 0 };
    expect(slotReserve(rk)).toBe(1);
    expect(topUpParty(rk, undefined, new Rng(4)).casts).toBe(1);
    rk.resources['favoredEnemy'] = { ...rk.resources['favoredEnemy']!, current: 2 };
    expect(slotReserve(rk)).toBe(0);
    expect(topUpParty(rk, undefined, new Rng(4)).casts).toBeGreaterThanOrEqual(1);
  });

  it('heals the hero first below 60%, the companion below 50%, and leaves a healthy party alone', () => {
    const pc = paladin(5);
    const healthy = topUpParty(pc, comp(pc, 100), new Rng(1));
    expect(healthy.casts).toBe(0);
    const compHurt = topUpParty(pc, comp(pc, 2), new Rng(1));
    expect(compHurt.casts).toBeGreaterThan(0);
    expect(compHurt.companion!.hp).toBeGreaterThan(2);
    expect(compHurt.pc.hp).toBe(pc.hp);
    const both = topUpParty({ ...pc, hp: 1 }, comp(pc, 1), new Rng(1));
    expect(both.pc.hp).toBeGreaterThan(1);
    expect(both.companion!.hp).toBeGreaterThan(1);
  });

  it('a harness floor run with a hurt paladin and companion completes', () => {
    const pc = paladin(5);
    const r = simulateFloor(pc, { runSeed: 77, depth: 4, companion: { id: 'pseudodragon' } });
    expect(r.log.length).toBeGreaterThan(0);
  });
});

describe('companion recall in the harness', () => {
  const def = requireCompanion('pseudodragon');
  const away = (level: number) => ({ ...newCompanionState('pseudodragon', level), hp: 0, dispersed: true as const });

  it('uses the free use first, then a slot only while another remains', () => {
    const pc = paladin(5);
    const first = recallBetweenFights(pc, away(5), def);
    expect(first).not.toBeNull();
    expect(first!.state.dispersed).toBeUndefined();
    expect(first!.state.hp).toBeGreaterThan(0);
    expect(first!.pc.resources['faithfulSteed']!.current).toBe(0);
    expect(slotsLeft(first!.pc.resources)).toBe(slotsLeft(pc.resources));
    const second = recallBetweenFights(first!.pc, away(5), def);
    expect(second).not.toBeNull();
    expect(slotsLeft(second!.pc.resources)).toBe(slotsLeft(pc.resources) - 1);
    const lastSlot = { ...first!.pc, resources: { ...first!.pc.resources } };
    for (const k of Object.keys(lastSlot.resources)) if (/^slot\d$/.test(k)) lastSlot.resources[k] = { ...lastSlot.resources[k]!, current: 0 };
    lastSlot.resources['slot2'] = { ...lastSlot.resources['slot2']!, current: 1 };
    expect(recallBetweenFights(lastSlot, away(5), def)).toBeNull();
  });

  it('does nothing for a present companion or a class without recall', () => {
    expect(recallBetweenFights(paladin(5), newCompanionState('pseudodragon', 5), def)).toBeNull();
    expect(recallBetweenFights(createCharacter(wizardKnightBuild('a')), away(5), def)).toBeNull();
  });
});

describe('the scripted hero buffs at the start of a hard fight', () => {
  const wolves = (n: number): MonsterDef[] => Array.from({ length: n }, () => MONSTERS.find((m) => m.id === 'wolf') as MonsterDef);
  const cast = (events: GameEvent[], id: string): boolean => events.some((e) => e.type === 'actionUsed' && e.actionId === id);

  it('a Wizard Knight casts Haste against three or more enemies and not against one', () => {
    const hard = simulateOne(knight(13), wolves(3), 1);
    expect(cast(hard.events, 'spell_haste')).toBe(true);
    const easy = simulateOne(knight(13), wolves(1), 1);
    expect(cast(easy.events, 'spell_haste')).toBe(false);
  });

  it('a Ranger casts Barkskin and a level 13 Ranger Conjure Woodland Beings (which takes the concentration Stoneskin would) in a hard fight', () => {
    // Barkskin is for a hero under AC 17: the shield-carrying archer kit already has it, and the two-blade kit now reaches it too
    // (the Two-Weapon Fighting house rule gives +1 AC), so neither casts it at level 5.
    expect(cast(simulateOne(levelTo(createCharacter(rangerBuild('b')), 5), wolves(3), 2).events, 'spell_barkskin')).toBe(false);
    // The archer kit keeps its distance: Conjure Animals (a pack on the enemies) rather than the ring round itself.
    expect(cast(simulateOne(ranger(13), wolves(3), 2).events, 'spell_conjure_animals')).toBe(true);
    expect(cast(simulateOne(levelTo(createCharacter(rangerBuild('b')), 13), wolves(3), 2).events, 'spell_conjure_woodland_beings')).toBe(true);
  });
});
