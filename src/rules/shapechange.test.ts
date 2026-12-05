import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { ActionDef, CombatApi, Creature, GameEvent, PlayerCharacter } from '../core/types';
import { clericBuild, warlockBuild } from '../balance/builds';
import { MONSTERS } from '../data/monsters';
import { FORMS, formDef } from '../data/shapeForms';
import { applyLevelUp, createCharacter, enterFloor, longRest, previewLevelUp, suggestedLevelChoices, syncFromCreature, takeShortRest, toCreature } from './character';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { preparedPlanner, prepareSpell, prepOptions, smartPrep, wearsForm } from './prepare';
import { clericCommand } from './clericPolicy';
import { warlockCommand } from './warlockPolicy';
import { timedEffects } from './passives';
import { mon } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

const arena = createOpenRoomNav(20, 12);
const levelTo = (pc: PlayerCharacter, level: number): PlayerCharacter => {
  let p = pc;
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
};
const warlock = (level: number): PlayerCharacter => levelTo(createCharacter(warlockBuild('a')), level);
const cleric = (level: number): PlayerCharacter => levelTo(createCharacter(clericBuild('a')), level);

const hit = (damage: string, bonus = 30): ActionDef => ({ id: 'smash', name: 'Smash', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus }, damage: [{ dice: damage, type: 'bludgeoning' }] });
function foe(hp = 900, at = { x: 8, y: 5 }, actions: ActionDef[] = [], id = 'foe'): Creature {
  const c = instantiateMonster(mon({ id: 'test_foe', name: 'Foe', hp, ac: 10, actions }), id, at);
  c.maxHp = c.hp = hp;
  c.speed = 0;
  return c;
}
const spellId = (pc: PlayerCharacter, id: string): string => `spell_${id}`;

/** A fight with the hero at (3,5); the hero's turn is current. */
function fight(pc: PlayerCharacter, foes: Creature[] = [foe()], seed = 1): { combat: CombatApi; h: Creature } {
  const h = toCreature(pc, { x: 3, y: 5 });
  const combat = createCombat([h, ...foes], arena, new Rng(seed), {});
  combat.begin();
  for (let i = 0; i < 30 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
  return { combat, h };
}
const cast = (combat: CombatApi, pc: PlayerCharacter, id: string): GameEvent[] => combat.execute({ type: 'action', actionId: spellId(pc, id) });
/** Ends the hero's turn and plays on until it is the hero's again. */
function nextTurn(combat: CombatApi): void {
  combat.execute({ type: 'endTurn' });
  for (let i = 0; i < 30 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
}
const features = (ev: GameEvent[], id: string): GameEvent[] => ev.filter((e) => e.type === 'feature' && e.id === id);

describe('Mystic Arcanum: Shapechange for the Warlock (HOUSE RULE)', () => {
  it('is not there before level 17, and from 17 gives one use a long rest and the Death Knight spell', () => {
    const w16 = warlock(16);
    expect(toCreature(w16, { x: 0, y: 0 }).actions.some((a) => a.id.startsWith('spell_shapechange'))).toBe(false);
    expect(w16.resources['arcanum9']).toBeUndefined();
    const w17 = warlock(17);
    expect(w17.resources['arcanum9']).toMatchObject({ current: 1, max: 1, refresh: 'longRest' });
    const acts = toCreature(w17, { x: 0, y: 0 }).actions;
    const dk = acts.find((a) => a.id === 'spell_shapechange_death_knight');
    expect(dk).toBeDefined();
    expect(dk?.slot).toBeUndefined();
    expect(dk?.uses).toEqual({ resource: 'arcanum9', amount: 1 });
    expect(acts.some((a) => a.id === 'spell_shapechange_balor')).toBe(false);
    // The forms unlock with the level: CR at most the Warlock level.
    expect(toCreature(warlock(19), { x: 0, y: 0 }).actions.some((a) => a.id === 'spell_shapechange_balor')).toBe(true);
    expect(toCreature(warlock(20), { x: 0, y: 0 }).actions.some((a) => a.id === 'spell_shapechange_pit_fiend')).toBe(true);
    for (const [lvl, id] of [[17, 'death_knight'], [19, 'balor'], [20, 'pit_fiend']] as const) expect((MONSTERS.find((m) => m.id === id)?.cr ?? 99) <= lvl).toBe(true);
  });

  it('swaps the stat block: Armor Class, Str/Dex/Con, speed, attacks, visual, temporary hit points; keeps Int/Wis/Cha and own hit points', () => {
    const pc = warlock(17);
    const own = toCreature(pc, { x: 3, y: 5 });
    const dk = MONSTERS.find((m) => m.id === 'death_knight')!;
    const { combat, h } = fight(pc);
    const ev = cast(combat, pc, 'shapechange_death_knight');
    expect(features(ev, 'polymorph')).toHaveLength(1);
    expect(h.ac).toBe(dk.ac);
    expect(h.abilities.str).toBe(dk.abilities.str);
    expect(h.abilities.dex).toBe(dk.abilities.dex);
    expect(h.abilities.con).toBe(dk.abilities.con);
    expect(h.abilities.int).toBe(own.abilities.int);
    expect(h.abilities.wis).toBe(own.abilities.wis);
    expect(h.abilities.cha).toBe(own.abilities.cha);
    expect(h.proficiencyBonus).toBe(Math.max(own.proficiencyBonus, dk.proficiencyBonus));
    for (const s of own.saveProficiencies) expect(h.saveProficiencies).toContain(s);
    expect(h.speed).toBe(dk.speedFt / 5);
    expect(h.hp).toBe(own.hp);
    expect(h.maxHp).toBe(own.maxHp);
    expect(h.tempHp).toBe(dk.hp);
    expect(h.visual.model).toBe(dk.visual.model);
    expect(h.name).toBe(own.name);
    // The form's actions: multiattack and the blade; no spells.
    expect(h.actions.some((a) => a.id === 'multiattack')).toBe(true);
    expect(h.actions.some((a) => a.id === 'soulreaver_blade')).toBe(true);
    expect(h.actions.some((a) => a.id.startsWith('spell_'))).toBe(false);
    expect(h.riders?.some((r) => r.def.spell) ?? false).toBe(false);
    // The Arcanum is spent, and the hero concentrates on the form.
    expect(h.resources['arcanum9']?.current).toBe(0);
    expect(h.resources['_concentration']).toBeDefined();
    // Resistances of the form and the hero's own add up.
    for (const r of dk.resistances) expect(h.resistances).toContain(r);
  });

  it('cannot cast a spell while transformed, and the form fights with its own attacks', () => {
    const pc = warlock(17);
    const { combat, h } = fight(pc);
    cast(combat, pc, 'shapechange_death_knight');
    nextTurn(combat);
    expect(combat.canUse('spell_eldritch_blast').ok).toBe(false);
    expect(combat.canUse('spell_scorching_ray').ok).toBe(false);
    // Walk to the foe and cut it down with the form's attacks.
    const foeC = combat.creature('foe') as Creature;
    foeC.pos = { x: 4, y: 5 };
    const before = foeC.hp;
    combat.execute({ type: 'action', actionId: 'multiattack', targetId: 'foe' });
    expect(foeC.hp).toBeLessThan(before);
    expect(h.actions.some((a) => a.id === 'soulreaver_blade')).toBe(true);
  });

  it('ends when its temporary hit points are gone: own form, the rest of the blow on own hit points, concentration over', () => {
    const pc = warlock(17);
    const own = toCreature(pc, { x: 3, y: 5 });
    const f = foe(900, { x: 4, y: 5 }, [hit('8d10')]);
    const { combat, h } = fight(pc, [f]);
    cast(combat, pc, 'shapechange_death_knight');
    h.tempHp = 5;
    for (let i = 0; i < 30; i++) {
      if (combat.activeId === 'foe') break;
      combat.execute({ type: 'endTurn' });
    }
    const ev = combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
    expect(features(ev, 'polymorphEnd').length).toBe(1);
    expect(h.ac).toBe(own.ac);
    expect(h.abilities.str).toBe(own.abilities.str);
    expect(h.hp).toBeLessThan(own.hp);
    expect(h.actions.some((a) => a.id === 'spell_eldritch_blast')).toBe(true);
    expect(h.visual.model).toBe(own.visual.model);
    expect(h.resources['_concentration']).toBeUndefined();
    expect(h.resources['_polymorph']).toBeUndefined();
    expect(h.resources['_formMind']).toBeUndefined();
    // Spent for the fight: the timed form is gone after it.
    expect(timedEffects(syncFromCreature(pc, h)).some((t) => t.id.startsWith('shapechange'))).toBe(false);
  });

  it('ends when concentration is lost (a failed Constitution save on a hit), and gives the true form back', () => {
    const pc = warlock(17);
    const own = toCreature(pc, { x: 3, y: 5 });
    const { combat, h } = fight(pc, [foe(900, { x: 4, y: 5 }, [hit('4d8')])]);
    cast(combat, pc, 'shapechange_death_knight');
    // Hit it hard enough that no roll saves it (DC 10 or half of the damage) by taking the save away: no Constitution bonus, form saves broken.
    h.abilities.con = 1;
    h.saveProficiencies = [];
    h.proficiencyBonus = 0;
    h.tempHp = 400;
    let ended = false;
    for (let round = 0; round < 40 && !ended; round++) {
      if (combat.activeId === 'foe') {
        const ev = combat.execute({ type: 'action', actionId: 'smash', targetId: 'player' });
        ended = features(ev, 'polymorphEnd').length > 0;
      } else combat.execute({ type: 'endTurn' });
    }
    expect(ended).toBe(true);
    expect(h.ac).toBe(own.ac);
    expect(h.tempHp).toBeGreaterThan(0);
    expect(h.resources['_polymorph']).toBeUndefined();
  });

  it('runs out after 3 fights: it carries over (concentrating again), with the temporary hit points that are left', () => {
    let pc = warlock(17);
    const dk = MONSTERS.find((m) => m.id === 'death_knight')!;
    let h: Creature;
    {
      const r = fight(pc);
      h = r.h;
      cast(r.combat, pc, 'shapechange_death_knight');
      h.tempHp = 100;
    }
    pc = syncFromCreature(pc, h);
    expect(timedEffects(pc).find((t) => t.id === 'shapechange_death_knight')?.fightsLeft).toBe(2);
    expect(pc.resources['_tempHp']?.current).toBe(100);
    expect(wearsForm(pc)).toBe(true);
    // Fight two: the hero begins in the form, concentrating, and no spell can be prepared.
    for (const left of [1, 0]) {
      const r = fight(pc);
      expect(r.h.resources['_polymorph']?.name).toBe('death_knight');
      expect(r.h.ac).toBe(dk.ac);
      expect(r.h.tempHp).toBe(100);
      expect(r.h.resources['_concentration']).toBeDefined();
      expect(r.h.actions.some((a) => a.id === 'soulreaver_blade')).toBe(true);
      pc = syncFromCreature(pc, r.h);
      if (left > 0) expect(timedEffects(pc).find((t) => t.id === 'shapechange_death_knight')?.fightsLeft).toBe(left);
    }
    expect(wearsForm(pc)).toBe(false);
    const after = fight(pc).h;
    expect(after.resources['_polymorph']).toBeUndefined();
    expect(after.ac).toBe(toCreature(warlock(17), { x: 0, y: 0 }).ac);
  });

  it('a rest, a short rest or a new floor ends the form, and the long rest gives the Arcanum back', () => {
    const base = warlock(17);
    const r = fight(base);
    cast(r.combat, base, 'shapechange_death_knight');
    const worn = syncFromCreature(base, r.h);
    expect(wearsForm(worn)).toBe(true);
    expect(worn.resources['arcanum9']?.current).toBe(0);
    expect(wearsForm(takeShortRest(worn, new Rng(1)).pc)).toBe(false);
    expect(wearsForm(enterFloor(worn))).toBe(false);
    const rested = longRest(worn);
    expect(wearsForm(rested)).toBe(false);
    expect(rested.resources['arcanum9']?.current).toBe(1);
    expect(rested.resources['_tempHp']?.current ?? 0).toBe(0);
  });

  it('can be prepared before a fight (no slot, once), taking effect as the fight starts, after the other wards', () => {
    const pc = warlock(17);
    const opts = prepOptions(pc, []);
    const dk = opts.find((o) => o.spellId === 'shapechange_death_knight');
    expect(dk?.enabled).toBe(true);
    expect(dk?.cost).toBe('Mystic Arcanum');
    const slotsBefore = pc.resources['slot5']?.current;
    const done = prepareSpell(pc, [], 'shapechange_death_knight');
    if ('error' in done || 'confirm' in done) throw new Error('prepare failed');
    expect(done.pc.resources['arcanum9']?.current).toBe(0);
    expect(done.pc.resources['slot5']?.current).toBe(slotsBefore);
    expect(prepOptions(done.pc, done.prepared).find((o) => o.spellId === 'shapechange_death_knight')?.enabled).toBe(false);
    // A second form is no longer possible (the one Arcanum is used).
    expect('error' in prepareSpell(done.pc, [], 'shapechange_death_knight')).toBe(true);
    // Played as the fight starts: Mirror Image first, then the form.
    const m = prepareSpell(done.pc, done.prepared, 'mirror_image');
    if ('error' in m || 'confirm' in m) throw new Error('prepare failed');
    const h = toCreature(m.pc, { x: 3, y: 5 });
    const combat = createCombat([h, foe()], arena, new Rng(1), {});
    combat.begin({ precast: preparedPlanner(m.prepared) });
    expect(h.resources['_polymorph']?.name).toBe('death_knight');
    expect(h.resources['_mirror']?.current).toBe(3);
    expect(h.tempHp).toBeGreaterThanOrEqual(238);
  });

  it('the bot prepares the form for a boss fight at level 17 (with the wards first), and not in an easy fight', () => {
    const pc = warlock(17);
    const boss = instantiateMonster(MONSTERS.find((m) => m.id === 'pit_fiend')!, 'boss', { x: 8, y: 5 });
    boss.resources['_boss'] = { name: 'boss', current: 1, max: 0, refresh: 'longRest' };
    const picks = smartPrep(pc, [boss]);
    expect(picks[picks.length - 1]).toBe('shapechange_death_knight');
    expect(picks).not.toContain('call_shadow_spirit');
    const rat = instantiateMonster(MONSTERS.find((m) => m.id === 'giant_rat')!, 'rat', { x: 8, y: 5 });
    expect(smartPrep(pc, [rat]).includes('shapechange_death_knight')).toBe(false);
    // At level 19 the best form is the Balor.
    expect(smartPrep(warlock(19), [boss]).pop()).toBe('shapechange_balor');
  });

  it('without a prepared form, the bot opens a boss fight with it as its action; with the form on, it plays the form (no spell)', () => {
    const pc = warlock(17);
    const boss = instantiateMonster(MONSTERS.find((m) => m.id === 'pit_fiend')!, 'boss', { x: 8, y: 5 });
    boss.resources['_boss'] = { name: 'boss', current: 1, max: 0, refresh: 'longRest' };
    const h = toCreature(pc, { x: 3, y: 5 });
    const combat = createCombat([h, boss], arena, new Rng(2), {});
    combat.begin();
    for (let i = 0; i < 30 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    const cmd = warlockCommand(combat, h, arena);
    expect(cmd).toMatchObject({ type: 'action', actionId: 'spell_shapechange_death_knight' });
    combat.execute(cmd!);
    expect(h.resources['_polymorph']?.name).toBe('death_knight');
    // In the form the warlock policy has nothing to cast.
    nextTurn(combat);
    expect(warlockCommand(combat, h, arena)).toBeNull();
  });
});

describe('Dawn Wyrm Form: the Dawnfire Cleric (HOUSE RULE)', () => {
  it('is a 9th-level spell from level 17 that takes the 9th-level slot, and not before', () => {
    const c16 = cleric(16);
    expect(toCreature(c16, { x: 0, y: 0 }).actions.some((a) => a.id === 'spell_dawn_wyrm_form')).toBe(false);
    const c17 = cleric(17);
    expect(c17.resources['slot9']?.max).toBe(1);
    const a = toCreature(c17, { x: 0, y: 0 }).actions.find((x) => x.id === 'spell_dawn_wyrm_form');
    expect(a?.slot).toEqual({ level: 9 });
  });

  it('turns the cleric into an adult gold dragon: fire breath, claws, fire immunity, temporary hit points; keeps Wisdom and Channel Divinity', () => {
    const pc = cleric(17);
    const own = toCreature(pc, { x: 3, y: 5 });
    const dragon = FORMS['adult_gold_dragon']!;
    expect(dragon.cr).toBe(17);
    expect(dragon.immunities).toContain('fire');
    const { combat, h } = fight(pc);
    cast(combat, pc, 'dawn_wyrm_form');
    expect(h.visual.model).toBe('dragon_gold');
    expect(h.ac).toBe(dragon.ac);
    expect(h.abilities.str).toBe(dragon.abilities.str);
    expect(h.abilities.wis).toBe(own.abilities.wis);
    expect(h.tempHp).toBe(dragon.hp);
    expect(h.immunities).toContain('fire');
    expect(h.actions.some((a) => a.id === 'fire_breath' && a.save?.ability === 'dex')).toBe(true);
    expect(h.actions.some((a) => a.id === 'multiattack')).toBe(true);
    expect(h.actions.some((a) => a.id === 'spell_healing_word')).toBe(false);
    expect(h.actions.some((a) => a.id === 'dawn_burst')).toBe(true);
    expect(h.resources['wardingFlare']).toBeDefined();
    expect(h.resources['slot9']?.current).toBe(0);
    expect(formDef('adult_gold_dragon')).toBe(dragon);
    // The breath burns the foe.
    const foeC = combat.creature('foe') as Creature;
    foeC.pos = { x: 6, y: 5 };
    nextTurn(combat);
    const before = foeC.hp;
    combat.execute({ type: 'action', actionId: 'fire_breath', point: { x: 6, y: 5 } });
    expect(foeC.hp).toBeLessThan(before);
  });

  it('the bot prepares it for a boss fight in place of Spirit Guardians or Bless, and the form is cast after the other wards', () => {
    const pc = cleric(17);
    const boss = instantiateMonster(MONSTERS.find((m) => m.id === 'pit_fiend')!, 'boss', { x: 8, y: 5 });
    boss.resources['_boss'] = { name: 'boss', current: 1, max: 0, refresh: 'longRest' };
    const picks = smartPrep(pc, [boss]);
    expect(picks).toContain('dawn_wyrm_form');
    expect(picks.indexOf('dawn_wyrm_form')).toBe(0);
    expect(picks).not.toContain('bless');
    expect(picks).not.toContain('spirit_guardians');
    const rat = instantiateMonster(MONSTERS.find((m) => m.id === 'giant_rat')!, 'rat', { x: 8, y: 5 });
    expect(smartPrep(pc, [rat])).not.toContain('dawn_wyrm_form');
    // Prepared with Aid: Aid goes on first, the form last, and the fight starts in the dragon form.
    let cur = pc;
    let list: ReturnType<typeof prepareSpell> extends infer R ? (R extends { prepared: infer P } ? P : never) : never = [] as never;
    for (const id of picks) {
      const r = prepareSpell(cur, list, id, { replace: true });
      if ('error' in r || 'confirm' in r) throw new Error(`prepare ${id} failed`);
      cur = r.pc;
      list = r.prepared;
    }
    const h = toCreature(cur, { x: 3, y: 5 });
    const combat = createCombat([h, foe()], arena, new Rng(1), {});
    combat.begin({ precast: preparedPlanner(list) });
    expect(h.resources['_polymorph']?.name).toBe('adult_gold_dragon');
    expect(h.maxHp).toBe(cur.maxHp + 5);
  });

  it('opens a boss fight with the form when it was not prepared, and the cleric policy plays on in the form', () => {
    const pc = cleric(17);
    const boss = instantiateMonster(MONSTERS.find((m) => m.id === 'pit_fiend')!, 'boss', { x: 8, y: 5 });
    boss.resources['_boss'] = { name: 'boss', current: 1, max: 0, refresh: 'longRest' };
    const h = toCreature(pc, { x: 3, y: 5 });
    const combat = createCombat([h, boss], arena, new Rng(2), {});
    combat.begin();
    for (let i = 0; i < 30 && combat.activeId !== 'player'; i++) combat.execute({ type: 'endTurn' });
    const cmd = clericCommand(combat, h);
    expect(cmd).toMatchObject({ type: 'action', actionId: 'spell_dawn_wyrm_form' });
    combat.execute(cmd!);
    expect(h.resources['_polymorph']?.name).toBe('adult_gold_dragon');
    nextTurn(combat);
    const next = clericCommand(combat, h);
    expect(next === null || (next.type === 'action' && next.actionId !== 'spell_dawn_wyrm_form')).toBe(true);
  });
});

describe('Shapechange: no spells in a form (actions)', () => {
  it('a Balor form hides its own Call Cinder Spirit and Power Word Kill; the bot cannot use them either', () => {
    const pc = warlock(19);
    const { combat, h } = fight(pc);
    const ev = cast(combat, pc, 'shapechange_balor');
    expect(features(ev, 'polymorph').length).toBe(1);
    const ids = h.actions.map((a) => a.id);
    expect(ids.some((id) => id.startsWith('monster_') || id.startsWith('spell_'))).toBe(false);
    expect(h.actions.some((a) => a.effects?.includes('spell'))).toBe(false);
    expect(combat.availableActions().some((a) => a.effects?.includes('spell'))).toBe(false);
    expect(combat.canUse('monster_call_cinder_spirit').ok).toBe(false);
    expect(combat.canUse('monster_power_word_kill').ok).toBe(false);
    expect(combat.availableActions().length).toBeGreaterThan(0);
  });

  it('the concentration on a form counts fights, not hundreds of rounds', () => {
    const pc = warlock(17);
    const { combat, h } = fight(pc);
    cast(combat, pc, 'shapechange_death_knight');
    expect(h.resources['_concentration']?.current).toBeGreaterThanOrEqual(100);
    expect(h.resources['_concentration']?.name).toBe('Death Knight Form');
  });
});
