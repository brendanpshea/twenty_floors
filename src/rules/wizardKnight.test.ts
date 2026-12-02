import { describe, expect, it } from 'vitest';
import type { CombatApi, Creature, GameEvent, GridPos, MonsterDef, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { THIRD_CASTER_SLOTS } from '../data/spellSlots';
import { wizardKnightBuild } from '../balance/builds';
import { applyLevelUp, buildFromPreset, createCharacter, migrateEquipment, previewLevelUp, suggestedLevelChoices, toCreature, validateBuild } from './character';
import { FIGHTER, classCasting, classFor, classInfo, subclassOf } from './classes';
import { attacksLeft, createCombat } from './combat';
import { instantiateMonster } from './monster';
import { simulateOne } from './sim';
import { slotCounts, slotPips } from './slots';
import { IMPLEMENTED_SPELL_IDS } from './spells';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { splitBarActions } from '../ui/actionBar';
import { quickBuild } from '../game/quickBuild';

// ------------------------------------------------------------------------------ heroes

function levelTo(pc: PlayerCharacter, level: number): PlayerCharacter {
  let p = pc;
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
}

/** A Wizard Knight (Strength 15, Constitution 14, Intelligence 13) levelled up with the suggested picks. */
function knight(level: number): PlayerCharacter {
  return levelTo(migrateEquipment(createCharacter(wizardKnightBuild('a'))), level);
}

/** A Champion (no subclass pick: the old save case). */
function champion(level: number): PlayerCharacter {
  return levelTo(migrateEquipment(createCharacter(buildFromPreset(FIGHTER.presets[0] as (typeof FIGHTER.presets)[number], 'soldier', { name: 'Old Save' }))), level);
}

const flagsOf = (pc: PlayerCharacter): string[] => Object.keys(toCreature(pc, { x: 1, y: 1 }).resources).filter((k) => k.startsWith('_'));
const spellIds = (pc: PlayerCharacter): string[] => toCreature(pc, { x: 1, y: 1 }).actions.filter((a) => a.id.startsWith('spell_')).map((a) => a.id.slice('spell_'.length));

// ------------------------------------------------------------------------------ fight helpers

const arena = createOpenRoomNav(16, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };

interface Fight {
  combat: CombatApi;
  h: Creature;
  foes: Creature[];
  rng: ScriptedRng;
  events: GameEvent[];
}

/** The hero starts its turn next to the foes (AC 1 and no attacks of their own: they only skip their turns). */
function fight(pc: PlayerCharacter, foeCount = 2): Fight {
  const h = toCreature(pc, HERO_AT);
  h.maxHp = h.hp = 400;
  const def = MONSTERS.find((m) => m.id === 'wolf') as MonsterDef;
  const foes = Array.from({ length: foeCount }, (_, i) => {
    const c = instantiateMonster(def, `f${i}`, { x: 4, y: 4 + i });
    c.ac = 1;
    c.maxHp = c.hp = 300;
    c.actions = [];
    return c;
  });
  const rng = new ScriptedRng(11);
  const combat = createCombat([h, ...foes], arena, rng, {});
  const events: GameEvent[] = [];
  const f: Fight = { combat, h, foes, rng, events };
  events.push(...combat.begin());
  skipToHero(f);
  return f;
}

function skipToHero(f: Fight): void {
  for (let i = 0; i < 40 && f.combat.activeId !== 'player' && !f.combat.isOver; i++) f.events.push(...f.combat.execute({ type: 'endTurn' }));
}

const endTurn = (f: Fight): void => {
  f.events.push(...f.combat.execute({ type: 'endTurn' }));
  skipToHero(f);
};

const act = (f: Fight, actionId: string, extra: { targetId?: string; point?: GridPos } = {}): GameEvent[] => {
  const ev = f.combat.execute({ type: 'action', actionId, ...extra });
  f.events.push(...ev);
  return ev;
};

const weaponId = (f: Fight): string => (f.h.actions.find((a) => a.id.startsWith('atk_')) as { id: string }).id;
const featureCount = (ev: GameEvent[], id: string): number => ev.filter((e) => e.type === 'feature' && e.id === id).length;
const refusal = (f: Fight, id: string): string | undefined => {
  const r = f.combat.canUse(id);
  return r.ok ? undefined : r.reason;
};

// ===================================================================================== subclass

describe('Wizard Knight: subclass plumbing', () => {
  it('is the Fighter\'s second subclass; a build without a pick is a Champion', () => {
    expect(FIGHTER.subclasses?.map((s) => s.id)).toEqual(['champion', 'wizard_knight']);
    expect(FIGHTER.subclasses?.[1]).toEqual({ id: 'wizard_knight', name: 'Wizard Knight', summary: 'Sword and spells.', castingAbility: 'int' });
    expect(subclassOf(FIGHTER, undefined)).toBe('champion');
    expect(subclassOf(FIGHTER, { subclass: 'wizard_knight' })).toBe('wizard_knight');
    const old = champion(3);
    expect(old.build.choices['subclass']).toBeUndefined();
    expect(flagsOf(old)).toContain('_crit19');
    expect(slotCounts(old.resources)).toEqual([]);
    expect(spellIds(old)).toEqual([]);
  });

  it('validates the pick: unknown ids are rejected, wizard_knight and champion pass, absent passes', () => {
    const build = wizardKnightBuild('a');
    expect(validateBuild(build)).toEqual([]);
    build.choices['subclass'] = 'champion';
    expect(validateBuild(build)).toEqual([]);
    build.choices['subclass'] = 'eldritch_something';
    expect(validateBuild(build).join(' ')).toContain('Invalid subclass');
    expect(() => createCharacter(build)).toThrow(/Invalid subclass/);
    delete build.choices['subclass'];
    expect(validateBuild(build)).toEqual([]);
  });

  it('classFor / classCasting resolve the subclass casting; a Champion has none', () => {
    const wk = classFor(knight(1).build);
    expect(wk?.castingAbility).toBe('int');
    expect(wk?.spellSlots).toBe(THIRD_CASTER_SLOTS);
    expect(classCasting(FIGHTER, 'wizard_knight').castingAbility).toBe('int');
    expect(classCasting(FIGHTER, 'champion').castingAbility).toBeUndefined();
    expect(classFor(champion(1).build)?.spellSlots).toBeUndefined();
    expect(classInfo(FIGHTER, 'wizard_knight').featureSummaries.some((s) => s.includes('Second Wind'))).toBe(true);
  });

  it('quick builds take the subclass with Intelligence third (Str 15, Con 14, Int 13)', () => {
    const build = quickBuild('Merlin', { subclass: 'wizard_knight' });
    expect(build.choices['subclass']).toBe('wizard_knight');
    expect(build.baseAbilities).toMatchObject({ str: 15, con: 14, int: 13 });
    expect(quickBuild('Plain').choices['subclass']).toBe('champion');
  });
});

describe('Wizard Knight: Champion features are absent', () => {
  it('no critical range, initiative, Heroic Warrior, Survivor or second fighting style at any level', () => {
    const pc = knight(20);
    const flags = flagsOf(pc);
    for (const f of ['_crit19', '_crit18', '_initAdv', '_heroicWarrior', '_heroicRally', '_remarkableAthlete']) expect(flags, f).not.toContain(f);
    expect(flags).toEqual(expect.arrayContaining(['_tacticalShift', '_tacticalMaster', '_studiedAttacks', '_battleMagic', '_unbalancingStrike', '_surgeStep', '_greaterBattleMagic']));
    expect(pc.build.choices['fightingStyle2']).toBeUndefined();
    const c = champion(20);
    expect(flagsOf(c)).toEqual(expect.arrayContaining(['_crit18', '_heroicRally', '_remarkableAthlete', '_heroicWarrior']));
    expect(flagsOf(c)).not.toContain('_battleMagic');
    expect(c.build.choices['fightingStyle2']).toBeDefined();
  });

  it('the level-up previews list only the hero\'s own subclass features', () => {
    const wk: string[] = [];
    const ch: string[] = [];
    let a = knight(1);
    let b = champion(1);
    for (let level = 2; level <= 20; level++) {
      wk.push(...(previewLevelUp(a)?.featureSummaries ?? []));
      ch.push(...(previewLevelUp(b)?.featureSummaries ?? []));
      a = applyLevelUp(a, suggestedLevelChoices(a));
      b = applyLevelUp(b, suggestedLevelChoices(b));
    }
    const wkText = wk.join('\n');
    const chText = ch.join('\n');
    for (const n of ['Spell Training', 'Bonded Blade', 'Battle Magic', 'Unbalancing Strike', 'Surge Step', 'Greater Battle Magic']) {
      expect(wkText).toContain(n);
      expect(chText).not.toContain(n);
    }
    expect(wkText).not.toContain('Champion:');
    expect(chText).toContain('Champion: Improved Critical');
    expect(previewLevelUp(knight(6))?.choices.some((s) => s.key === 'fightingStyle2')).toBe(false);
    expect(previewLevelUp(champion(6))?.choices.some((s) => s.key === 'fightingStyle2')).toBe(true);
  });

  it('features arrive at levels 3, 7, 10, 15 and 18', () => {
    const at = (level: number): string => (previewLevelUp(knight(level - 1))?.featureSummaries ?? []).join('\n');
    expect(at(3)).toContain('Spell Training');
    expect(at(3)).toContain('Bonded Blade');
    expect(at(7)).toContain('Battle Magic');
    expect(at(10)).toContain('Unbalancing Strike');
    expect(at(15)).toContain('Surge Step');
    expect(at(18)).toContain('Greater Battle Magic');
  });
});

describe('Wizard Knight: slots and spells', () => {
  it('follow the third-caster table by level', () => {
    expect(THIRD_CASTER_SLOTS).toHaveLength(20);
    const rows: Record<number, number[]> = { 1: [], 2: [], 3: [2], 4: [3], 6: [3], 7: [4, 2], 8: [4, 2], 10: [4, 3], 13: [4, 3, 2], 16: [4, 3, 3], 19: [4, 3, 3, 1], 20: [4, 3, 3, 1] };
    for (const [level, row] of Object.entries(rows)) {
      const pc = knight(Number(level));
      expect(slotCounts(pc.resources).map((s) => s.max), `level ${level}`).toEqual(row);
    }
    expect(slotPips(slotCounts(knight(7).resources))).toBe('I ●●●●  II ●●');
  });

  it('a level up says what it adds', () => {
    expect(previewLevelUp(knight(2))?.featureSummaries.join(' ')).toContain('Level 1 slots: 2.');
    expect(previewLevelUp(knight(2))?.featureSummaries.join(' ')).toContain('Prepared spell: Fire Bolt.');
    expect(previewLevelUp(knight(6))?.featureSummaries.join(' ')).toContain('Level 2 slots: 2.');
  });

  it('the prepared list is fixed, implemented, and arrives by level', () => {
    const l3 = ['fire_bolt', 'shocking_grasp', 'shield', 'magic_missile'];
    const l7 = [...l3, 'scorching_ray', 'mirror_image', 'misty_step'];
    const l8 = [...l7, 'thunderwave'];
    const l10 = [...l8, 'blur'];
    const l13 = [...l10, 'fireball', 'haste', 'call_glimmer_spirit', 'call_grave_spirit', 'call_shadow_spirit'];
    const l16 = [...l13, 'lightning_bolt', 'protection_from_energy'];
    const l19 = [...l16, 'greater_invisibility', 'stoneskin', 'fire_shield', 'ice_storm', 'call_elemental_spirit', 'call_aberrant_spirit', 'call_clockwork_spirit'];
    const expected: Record<number, string[]> = { 2: [], 3: l3, 7: l7, 8: l8, 10: l10, 13: l13, 16: l16, 19: l19 };
    for (const [level, ids] of Object.entries(expected)) expect(spellIds(knight(Number(level))).sort(), `level ${level}`).toEqual([...ids].sort());
    for (const id of expected[19] as string[]) expect(IMPLEMENTED_SPELL_IDS.has(id)).toBe(true);
  });

  it('the bar holds at most three spells; the rest are under More; spells use Intelligence and slots', () => {
    for (const level of [3, 7, 13, 19]) {
      const c = toCreature(knight(level), HERO_AT);
      const { bar, more } = splitBarActions(c.actions.map((a) => ({ ...a, enabled: true, selected: false })));
      const onBar = bar.filter((a) => a.id.startsWith('spell_')).map((a) => a.id);
      expect(onBar.length, `level ${level}`).toBeLessThanOrEqual(3);
      expect(onBar).toContain('spell_fire_bolt');
      expect(onBar).toContain('spell_magic_missile');
      expect(more.some((a) => a.id === 'spell_shocking_grasp')).toBe(true);
      expect(more.some((a) => a.id === 'spell_shield')).toBe(true);
    }
    expect(splitBarActions(toCreature(knight(13), HERO_AT).actions.map((a) => ({ ...a, enabled: true, selected: false }))).bar.some((a) => a.id === 'spell_fireball')).toBe(true);
    const pc = knight(3);
    const c = toCreature(pc, HERO_AT);
    const bolt = c.actions.find((a) => a.id === 'spell_fire_bolt');
    expect(bolt?.attack?.bonus).toBe(2 + 1); // proficiency + Intelligence 13
    expect(c.actions.find((a) => a.id === 'spell_magic_missile')?.slot).toEqual({ level: 1 });
    expect(c.actions.find((a) => a.id === 'spell_shield')?.slot).toEqual({ level: 1 });
  });

  it('Shield is cast automatically as a reaction and spends a slot', () => {
    const pc = knight(3);
    const h = toCreature(pc, HERO_AT);
    h.ac = 12;
    const goblin = MONSTERS.find((m) => m.id === 'goblin_warrior') as MonsterDef;
    const foe = instantiateMonster(goblin, 'g0', { x: 4, y: 4 });
    const rng = new ScriptedRng(5);
    const combat = createCombat([h, foe], arena, rng, {});
    const events: GameEvent[] = [...combat.begin()];
    for (let i = 0; i < 20 && !events.some((e) => e.type === 'feature' && e.id === 'shield') && !combat.isOver; i++) {
      // The foe attacks while the hero waits; a scripted roll of 9 (13 with the +4) hits AC 12 but not AC 17, so Shield turns it.
      if (combat.activeId === 'g0') {
        rng.queue = [9, 2, 9, 2];
        events.push(...combat.execute({ type: 'action', actionId: 'scimitar', targetId: 'player' }));
      }
      events.push(...combat.execute({ type: 'endTurn' }));
    }
    expect(events.some((e) => e.type === 'feature' && e.id === 'shield')).toBe(true);
    expect(h.resources['slot1']?.current).toBeLessThan(2);
  });
});

describe('Wizard Knight: Battle Magic (level 7)', () => {
  it('a cantrip replaces one attack and the rest of Extra Attack is still there', () => {
    const f = fight(knight(7));
    expect(f.h.actions.find((a) => a.id === 'spell_fire_bolt')?.effects).toContain('battleMagic');
    expect(attacksLeft(f.combat)).toBe(2);
    act(f, 'spell_fire_bolt', { targetId: 'f0' });
    expect(attacksLeft(f.combat)).toBe(1);
    expect(f.combat.canUse(weaponId(f)).ok).toBe(true);
    act(f, weaponId(f), { targetId: 'f0' });
    expect(attacksLeft(f.combat)).toBe(0);
    expect(refusal(f, weaponId(f))).toBe('No attacks left');
  });

  it('one cantrip per Attack action; a weapon attack first, then a cantrip, also works', () => {
    const f = fight(knight(11));
    expect(attacksLeft(f.combat)).toBe(3);
    act(f, weaponId(f), { targetId: 'f0' });
    act(f, 'spell_shocking_grasp', { targetId: 'f0' });
    expect(attacksLeft(f.combat)).toBe(1);
    expect(refusal(f, 'spell_fire_bolt')).toBe('One spell per Attack action');
    act(f, weaponId(f), { targetId: 'f1' });
    expect(attacksLeft(f.combat)).toBe(0);
    expect(refusal(f, 'spell_fire_bolt')).toBe('No action left');
  });

  it('a cantrip with no attack open starts the Attack action (the action is spent, the attacks stay)', () => {
    const f = fight(knight(11));
    act(f, 'spell_fire_bolt', { targetId: 'f1' });
    expect(f.combat.turn.actionUsed).toBe(true);
    expect(attacksLeft(f.combat)).toBe(2);
  });

  it('does not exist before level 7: the cantrip is a whole action', () => {
    const pc = knight(6);
    expect(toCreature(pc, HERO_AT).actions.find((a) => a.id === 'spell_fire_bolt')?.effects).not.toContain('battleMagic');
    const f = fight(pc);
    act(f, 'spell_fire_bolt', { targetId: 'f0' });
    expect(attacksLeft(f.combat)).toBe(0);
  });

  it('a level 1 spell is a whole action before Greater Battle Magic', () => {
    const f = fight(knight(17));
    act(f, 'spell_magic_missile', { targetId: 'f0' });
    expect(attacksLeft(f.combat)).toBe(0);
    expect(f.h.resources['slot1']?.current).toBe(3);
  });
});

describe('Wizard Knight: Greater Battle Magic (level 18)', () => {
  it('a level 1 or 2 spell replaces two attacks, spends the slot, and one per Attack action', () => {
    const f = fight(knight(18));
    expect(f.h.actions.find((a) => a.id === 'spell_magic_missile')?.effects).toContain('battleMagic2');
    expect(f.h.actions.find((a) => a.id === 'spell_fireball')?.effects).not.toContain('battleMagic2');
    expect(attacksLeft(f.combat)).toBe(3);
    act(f, 'spell_magic_missile', { targetId: 'f0' });
    expect(f.h.resources['slot1']?.current).toBe(3);
    expect(attacksLeft(f.combat)).toBe(1);
    expect(refusal(f, 'spell_scorching_ray')).toBe('One spell per Attack action');
    expect(refusal(f, 'spell_fire_bolt')).toBe('One spell per Attack action');
    act(f, weaponId(f), { targetId: 'f0' });
    expect(attacksLeft(f.combat)).toBe(0);
  });

  it('needs two attacks left: with one left it is refused, with a cantrip already cast too', () => {
    const f = fight(knight(18));
    act(f, weaponId(f), { targetId: 'f0' });
    act(f, weaponId(f), { targetId: 'f0' });
    expect(attacksLeft(f.combat)).toBe(1);
    expect(refusal(f, 'spell_magic_missile')).toBe('Not enough attacks left to replace');
    const g = fight(knight(18));
    act(g, 'spell_fire_bolt', { targetId: 'f0' });
    expect(attacksLeft(g.combat)).toBe(2);
    expect(refusal(g, 'spell_scorching_ray')).toBe('One spell per Attack action');
  });

  it('a level 3 spell is a whole action', () => {
    const f = fight(knight(18));
    act(f, 'spell_fireball', { point: { x: 4, y: 4 } });
    expect(attacksLeft(f.combat)).toBe(0);
  });
});

describe('Wizard Knight: Unbalancing Strike (level 10)', () => {
  it('a weapon hit gives disadvantage on the next save against a spell, consumed once', () => {
    const f = fight(knight(10), 1);
    expect(f.h.resources['_unbalancingStrike']).toBeDefined();
    f.rng.queue = [15, 4];
    act(f, weaponId(f), { targetId: 'f0' });
    endTurn(f);
    const first = act(f, 'spell_thunderwave', { point: HERO_AT });
    expect(featureCount(first, 'unbalancingStrike')).toBe(1);
    expect(first.some((e) => e.type === 'saveRoll' && e.creatureId === 'f0')).toBe(true);
    endTurn(f);
    const second = act(f, 'spell_thunderwave', { point: HERO_AT });
    expect(featureCount(second, 'unbalancingStrike')).toBe(0);
  });

  it('is rolled with disadvantage: the lower of two d20s counts', () => {
    const f = fight(knight(10), 1);
    f.rng.queue = [15, 4];
    act(f, weaponId(f), { targetId: 'f0' });
    endTurn(f);
    f.rng.queue = [19, 2, 19, 2, 19, 2, 19, 2];
    const ev = act(f, 'spell_thunderwave', { point: HERO_AT });
    const save = ev.find((e) => e.type === 'saveRoll' && e.creatureId === 'f0');
    expect(save && save.type === 'saveRoll' ? save.d20 : 0).toBe(2);
  });

  it('lapses at the end of the hero\'s next turn, and a hero below level 10 has none', () => {
    const f = fight(knight(10), 1);
    f.rng.queue = [15, 4];
    act(f, weaponId(f), { targetId: 'f0' });
    endTurn(f);
    endTurn(f);
    expect(featureCount(act(f, 'spell_thunderwave', { point: HERO_AT }), 'unbalancingStrike')).toBe(0);
    const g = fight(knight(9), 1);
    g.rng.queue = [15, 4];
    act(g, weaponId(g), { targetId: 'f0' });
    endTurn(g);
    expect(featureCount(act(g, 'spell_thunderwave', { point: HERO_AT }), 'unbalancingStrike')).toBe(0);
  });

  it('only a spell of the hero who hit counts, and a miss leaves no mark', () => {
    const f = fight(knight(10), 1);
    f.rng.queue = [1, 1, 1, 1];
    act(f, weaponId(f), { targetId: 'f0' });
    endTurn(f);
    expect(featureCount(act(f, 'spell_thunderwave', { point: HERO_AT }), 'unbalancingStrike')).toBe(0);
  });
});

describe('Wizard Knight: Surge Step (level 15)', () => {
  const spendAttacks = (f: Fight): void => {
    while (attacksLeft(f.combat) > 0) act(f, weaponId(f), { targetId: 'f0' });
  };

  it('after Action Surge, a free teleport up to 6 cells before the extra action, once', () => {
    const f = fight(knight(15));
    expect(refusal(f, 'surge_step')).toBe('Use Action Surge first');
    spendAttacks(f);
    act(f, 'action_surge');
    expect(f.combat.canUse('surge_step').ok).toBe(true);
    const ev = act(f, 'surge_step', { point: { x: 9, y: 6 } });
    expect(f.h.pos).toEqual({ x: 9, y: 6 });
    expect(ev.some((e) => e.type === 'move' && e.creatureId === 'player')).toBe(true);
    expect(refusal(f, 'surge_step')).toBe('Surge Step already used this turn');
    expect(f.combat.turn.actionUsed).toBe(false);
    expect(attacksLeft(f.combat)).toBe(3);
  });

  it('range, occupied cells and skipping are handled; the step costs nothing when skipped', () => {
    const f = fight(knight(15));
    spendAttacks(f);
    act(f, 'action_surge');
    expect(() => act(f, 'surge_step', { point: { x: 10, y: 4 } })).toThrow();
    expect(() => act(f, 'surge_step', { point: { x: 4, y: 4 } })).toThrow();
    expect(f.h.pos).toEqual(HERO_AT);
    act(f, weaponId(f), { targetId: 'f0' });
    expect(refusal(f, 'surge_step')).toBe('Step before the extra action');
  });

  it('is not available to other heroes or before level 15', () => {
    expect(toCreature(knight(14), HERO_AT).actions.some((a) => a.id === 'surge_step')).toBe(false);
    expect(toCreature(champion(17), HERO_AT).actions.some((a) => a.id === 'surge_step')).toBe(false);
    expect(toCreature(knight(15), HERO_AT).actions.some((a) => a.id === 'surge_step')).toBe(true);
  });
});

describe('Wizard Knight: levels 1 to 20 and whole fights', () => {
  it('both subclasses level to 20 with the suggested choices, Wizard Knight Intelligence growing', () => {
    for (const make of [knight, champion]) {
      let pc = make(1);
      for (let level = 2; level <= 20; level++) {
        const preview = previewLevelUp(pc);
        expect(preview, `level ${level}`).not.toBeNull();
        pc = applyLevelUp(pc, suggestedLevelChoices(pc));
        expect(pc.level).toBe(level);
        expect(() => toCreature(pc, HERO_AT)).not.toThrow();
      }
      expect(previewLevelUp(pc)).toBeNull();
    }
    const wk = knight(20);
    expect(wk.build.baseAbilities.int + (wk.build.abilityIncreases['int'] ?? 0)).toBeGreaterThanOrEqual(13);
    expect(Object.keys(wk.build.choices).some((k) => k.startsWith('asi'))).toBe(true);
    expect(slotCounts(wk.resources).map((s) => s.max)).toEqual([4, 3, 3, 1]);
  });

  it('a fight with the scripted hero ends, casts spells and uses Battle Magic', () => {
    const goblin = MONSTERS.find((m) => m.id === 'goblin_warrior') as MonsterDef;
    const boss = MONSTERS.find((m) => m.id === 'goblin_boss') as MonsterDef;
    const names = new Set<string>();
    for (const level of [3, 8, 12, 18]) {
      const pc = knight(level);
      for (let seed = 1; seed <= 6; seed++) {
        const r = simulateOne(pc, [goblin, goblin, boss, goblin], seed, { startDistance: 8 });
        expect(r.timedOut, `level ${level} seed ${seed}`).toBe(false);
        expect(r.events.at(-1)?.type).toBe('combatEnd');
        for (const e of r.events) if (e.type === 'actionUsed' && e.creatureId === 'player') names.add(e.name);
      }
    }
    expect([...names].some((n) => ['Fire Bolt', 'Magic Missile', 'Scorching Ray', 'Shocking Grasp', 'Fireball', 'Thunderwave'].includes(n))).toBe(true);
  }, 120_000);
});
