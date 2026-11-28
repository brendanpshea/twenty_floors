import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CombatApi, Creature, GameEvent, GridPos, PlayerCharacter, RiderDef, RiderPolicy } from '../core/types';
import { HALF_CASTER_SLOTS } from '../data/spellSlots';
import { MONSTERS } from '../data/monsters';
import { applyLevelUp, buildFromPreset, createCharacter, longRest, migrateEquipment, previewLevelUp, suggestedLevelChoices, syncFromCreature, takeShortRest, toCreature } from './character';
import { CLASSES, FIGHTER, classInfo, type ClassDef } from './classes';
import { createCombat } from './combat';
import { newCompanionState, recallBlock, recallCompanion, canRecall, requireCompanion } from './companion';
import { instantiateMonster } from './monster';
import { heroPerks } from './perks';
import { markCast, riderPolicyOf, smiteCast, smiteDice, trivialFight, withRiderPolicy, heroRiders } from './riders';
import { highestSlot, lowestSlot, slotCounts, slotPips, slotsLeft, spendSlot } from './slots';
import { disarmBonus } from './traps';
import { heroStealthProfile, heroTrapSense } from './stealth';
import { effectiveAbilities } from './character';
import { Rng } from '../core/rng';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { MARK, SMITE, TEST_CLASS, registerTestClasses, testHero, unregisterTestClasses } from './testing/halfCasterClass';
import { splitBarActions } from '../ui/actionBar';
import { slotKey } from '../game/deps';
import { parseSave, writeSave } from '../game/save';
import { MemoryStorage } from '../game/testing/fakes';

const hero = testHero;

// ------------------------------------------------------------------------------ fight helpers

const arena = createOpenRoomNav(16, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };

interface Foe {
  def: string;
  at?: GridPos;
  hp?: number;
}

interface Fight {
  combat: CombatApi;
  h: Creature;
  foes: Creature[];
  rng: ScriptedRng;
  events: GameEvent[];
}

/** The hero starts its turn next to the foes (AC 1 and no attacks of their own: they only skip their turns). */
function fight(pc: PlayerCharacter, foes: Foe[], tweak: (h: Creature) => void = () => undefined): Fight {
  const h = toCreature(pc, HERO_AT);
  h.maxHp = h.hp = 300;
  tweak(h);
  const list = foes.map((f, i) => {
    const def = MONSTERS.find((m) => m.id === f.def);
    if (!def) throw new Error(`no monster ${f.def}`);
    const c = instantiateMonster(def, `f${i}`, f.at ?? { x: 4 + (i > 1 ? 1 : 0), y: 4 + (i % 2) });
    c.ac = 1;
    c.maxHp = c.hp = f.hp ?? 100;
    c.actions = [];
    return c;
  });
  const rng = new ScriptedRng(7);
  const combat = createCombat([h, ...list], arena, rng, {});
  const events: GameEvent[] = [];
  const f: Fight = { combat, h, foes: list, rng, events };
  events.push(...combat.begin());
  skipToHero(f);
  return f;
}

function skipToHero(f: Fight): void {
  for (let i = 0; i < 40 && f.combat.activeId !== 'player' && !f.combat.isOver; i++) f.events.push(...f.combat.execute({ type: 'endTurn' }));
}

/** Attack a foe with the hero's weapon; the first `queue` rolls are scripted (d20 first, then damage dice). */
function swing(f: Fight, foe: string, queue: number[]): GameEvent[] {
  const weapon = f.h.actions.find((a) => a.id.startsWith('atk_'));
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

/** Rider policies on the creature (the hero's own, set on the character). */
const withPolicy = (pc: PlayerCharacter, smite: RiderPolicy, mark: RiderPolicy = 'off'): PlayerCharacter => withRiderPolicy(withRiderPolicy(pc, 'smite', smite), 'mark', mark);

const noFree = (h: Creature): void => {
  (h.resources['freeSmite'] as { current: number }).current = 0;
};

// ===================================================================================== slots

beforeAll(registerTestClasses);
afterAll(unregisterTestClasses);

describe('spell slots', () => {
  it('follow the half-caster table by class level, as resource pools', () => {
    expect(HALF_CASTER_SLOTS).toHaveLength(20);
    for (const [level, row] of [[1, [2]], [3, [3]], [5, [4, 2]], [9, [4, 3, 2]], [13, [4, 3, 3, 1]], [17, [4, 3, 3, 3, 1]]] as const) {
      const pc = hero(level);
      expect(slotCounts(pc.resources).map((s) => s.max)).toEqual([...row]);
      expect(slotCounts(pc.resources).every((s) => s.current === s.max)).toBe(true);
    }
  });

  it('a level up adds the new slots, full, and says so; a class without slots has none', () => {
    const pc = hero(4);
    const preview = previewLevelUp(pc);
    expect(preview?.featureSummaries.join(' ')).toContain('Level 2 slots: 2.');
    const spent = JSON.parse(JSON.stringify(pc)) as PlayerCharacter;
    (spent.resources['slot1'] as { current: number }).current = 1;
    const up = applyLevelUp(spent, suggestedLevelChoices(spent));
    expect(up.resources['slot1']).toMatchObject({ current: 2, max: 4 });
    expect(up.resources['slot2']).toMatchObject({ current: 2, max: 2 });
    expect(slotCounts(createCharacter(buildFromPreset(FIGHTER.presets[0]!, 'criminal')).resources)).toEqual([]);
  });

  it('come back on a long rest and not on a short one', () => {
    const pc = hero(5);
    const spent = JSON.parse(JSON.stringify(pc)) as PlayerCharacter;
    spendSlot(spent.resources, 1);
    spendSlot(spent.resources, 2);
    const short = takeShortRest(spent, new Rng(3)).pc;
    expect(slotsLeft(short.resources)).toBe(slotsLeft(spent.resources));
    expect(slotsLeft(longRest(spent).resources)).toBe(6);
  });

  it('spending picks the lowest slot that fits, and the highest on request', () => {
    const pc = hero(5);
    expect(lowestSlot(pc.resources, 1)).toBe(1);
    expect(lowestSlot(pc.resources, 2)).toBe(2);
    expect(highestSlot(pc.resources, 1)).toBe(2);
    const r = JSON.parse(JSON.stringify(pc.resources)) as PlayerCharacter['resources'];
    (r['slot1'] as { current: number }).current = 0;
    expect(lowestSlot(r, 1)).toBe(2);
    expect(spendSlot(r, 1)).toBe(false);
    expect(slotPips(slotCounts(pc.resources))).toBe('I ●●●●  II ●●');
  });

  it('a slot spell spends the lowest slot of at least its level, upcasting only when the low ones are gone', () => {
    const f = fight(hero(5), [{ def: 'wolf' }], (h) => (h.hp = 100));
    const cure = f.h.actions.find((a) => a.id === 'spell_cure_wounds');
    expect(cure?.slot).toEqual({ level: 1 });
    expect(cure?.uses).toBeUndefined();
    f.combat.execute({ type: 'action', actionId: 'spell_cure_wounds', targetId: 'player' });
    expect(f.h.resources['slot1']?.current).toBe(3);
    expect(f.h.resources['slot2']?.current).toBe(2);
    endTurn(f);
    (f.h.resources['slot1'] as { current: number }).current = 0;
    expect(f.combat.canUse('spell_cure_wounds').ok).toBe(true);
    f.combat.execute({ type: 'action', actionId: 'spell_cure_wounds', targetId: 'player' });
    expect(f.h.resources['slot2']?.current).toBe(1);
    endTurn(f);
    (f.h.resources['slot2'] as { current: number }).current = 0;
    expect(f.combat.canUse('spell_cure_wounds')).toMatchObject({ ok: false, reason: 'No spell slots left' });
  });

  it('the fight gives the spent slots back to the saved hero', () => {
    const pc = hero(1);
    const f = fight(pc, [{ def: 'wolf' }], noFree);
    f.combat.execute({ type: 'action', actionId: 'spell_bless', targetId: 'player' });
    expect(syncFromCreature(pc, f.h).resources['slot1']?.current).toBe(1);
  });
});

describe('fixed prepared spells', () => {
  it('are prepared from their class level, cast with the class ability, and split between the bar and More', () => {
    const one = toCreature(hero(1), HERO_AT);
    const ids = one.actions.filter((a) => a.id.startsWith('spell_')).map((a) => a.id);
    expect(ids).toEqual(['spell_bless', 'spell_cure_wounds']);
    expect(toCreature(hero(3), HERO_AT).actions.some((a) => a.id === 'spell_shield_of_faith')).toBe(true);
    const asHud = one.actions.map((a) => ({ ...a, enabled: true, selected: false }));
    const { bar, more } = splitBarActions(asHud);
    expect(bar.some((a) => a.id === 'spell_bless')).toBe(true);
    expect(more.some((a) => a.id === 'spell_cure_wounds')).toBe(true);
    expect(bar.some((a) => a.id === 'spell_cure_wounds')).toBe(false);
  });

  it('use the casting ability for the spell attack and are paid with a slot', () => {
    const pc = hero(2);
    const bolt = toCreature(pc, HERO_AT).actions.find((a) => a.id === 'spell_guiding_bolt');
    const cha = Math.floor((effectiveAbilities(pc).cha - 10) / 2);
    expect(bolt?.attack?.bonus).toBe(2 + cha);
    expect(bolt?.slot).toEqual({ level: 1 });
    expect(bolt?.description).toContain('spell slot');
  });

  it('are listed briefly in the class summary of the creation screen and in the level-up preview', () => {
    expect(classInfo(TEST_CLASS).featureSummaries.join(' ')).toContain('Spells (Charisma): Bless, Cure Wounds.');
    const lu = previewLevelUp(hero(2));
    expect(lu?.featureSummaries.join(' ')).toContain('Prepared spell: Shield of Faith.');
  });
});

// ================================================================================= smite

describe('smite policy (pure decisions)', () => {
  const pool = (free: number, ...slots: number[]): PlayerCharacter['resources'] => {
    const r: PlayerCharacter['resources'] = { freeSmite: { name: 'Free', current: free, max: 1, refresh: 'longRest' } };
    slots.forEach((n, i) => (r[`slot${i + 1}`] = { name: `L${i + 1}`, current: n, max: n, refresh: 'longRest' }));
    return r;
  };
  const ctx = (over: Partial<Parameters<typeof smiteCast>[2]> = {}): Parameters<typeof smiteCast>[2] => ({ resources: pool(0, 3), crit: false, targetRole: 'standard', targetType: 'humanoid', targetHp: 50, ...over });

  it('smart: crits, bosses, elites, undead and fiends, or a likely kill; nothing on an ordinary hit', () => {
    expect(smiteCast(SMITE, 'smart', ctx())).toBeNull();
    expect(smiteCast(SMITE, 'smart', ctx({ crit: true }))).toEqual({ slotLevel: 1, free: false });
    expect(smiteCast(SMITE, 'smart', ctx({ targetRole: 'boss' }))).not.toBeNull();
    expect(smiteCast(SMITE, 'smart', ctx({ targetRole: 'elite' }))).not.toBeNull();
    expect(smiteCast(SMITE, 'smart', ctx({ targetType: 'undead' }))).not.toBeNull();
    expect(smiteCast(SMITE, 'smart', ctx({ targetType: 'fiend' }))).not.toBeNull();
    // 2d8 averages 9: it finishes a creature with 9 or less left, unless that creature is a minion.
    expect(smiteCast(SMITE, 'smart', ctx({ targetHp: 9 }))).not.toBeNull();
    expect(smiteCast(SMITE, 'smart', ctx({ targetHp: 10 }))).toBeNull();
    expect(smiteCast(SMITE, 'smart', ctx({ targetHp: 5, targetRole: 'minion' }))).toBeNull();
  });

  it('smart keeps the last slot unless it is a crit or a boss; always spends it', () => {
    const last = { resources: pool(0, 1) };
    expect(smiteCast(SMITE, 'smart', ctx({ ...last, targetType: 'undead' }))).toBeNull();
    expect(smiteCast(SMITE, 'smart', ctx({ ...last, crit: true }))).toEqual({ slotLevel: 1, free: false });
    expect(smiteCast(SMITE, 'smart', ctx({ ...last, targetRole: 'boss' }))).not.toBeNull();
    expect(smiteCast(SMITE, 'always', ctx(last))).toEqual({ slotLevel: 1, free: false });
    expect(smiteCast(SMITE, 'off', ctx({ crit: true }))).toBeNull();
    expect(smiteCast(SMITE, 'always', ctx({ resources: pool(0, 0) }))).toBeNull();
  });

  it('takes the free use first (and it needs no reserve), the lowest slot next, the highest on a crit against a boss', () => {
    expect(smiteCast(SMITE, 'smart', ctx({ resources: pool(1, 1), targetType: 'undead' }))).toEqual({ slotLevel: 1, free: true });
    expect(smiteCast(SMITE, 'always', ctx({ resources: pool(1, 3, 2) }))).toEqual({ slotLevel: 1, free: true });
    expect(smiteCast(SMITE, 'always', ctx({ resources: pool(0, 0, 2) }))).toEqual({ slotLevel: 2, free: false });
    expect(smiteCast(SMITE, 'smart', ctx({ resources: pool(1, 3, 2), crit: true, targetRole: 'boss' }))).toEqual({ slotLevel: 2, free: false });
    expect(smiteCast(SMITE, 'smart', ctx({ resources: pool(0, 3, 2), crit: true, targetRole: 'standard' }))).toEqual({ slotLevel: 1, free: false });
  });

  it('dice: 2d8, one more per slot level above 1, one more against undead and fiends', () => {
    const e = SMITE.effect as Extract<RiderDef['effect'], { kind: 'smiteDice' }>;
    expect(smiteDice(e, 1, 1, 'humanoid')).toBe('2d8');
    expect(smiteDice(e, 3, 1, 'humanoid')).toBe('4d8');
    expect(smiteDice(e, 1, 1, 'undead')).toBe('3d8');
    expect(smiteDice(e, 2, 1, 'fiend')).toBe('4d8');
  });
});

describe('Divine Smite in a fight', () => {
  it('on a critical hit the dice double, the lowest slot is spent and the bonus action is used', () => {
    const f = fight(withPolicy(hero(1), 'smart'), [{ def: 'wolf' }], noFree);
    // d20 20 (critical), weapon 2d8 as 8 8, smite 2d8 doubled as 8 8 8 8.
    const ev = swing(f, 'f0', [20, 8, 8, 8, 8, 8, 8]);
    const smite = ofType(ev, 'smite')[0];
    expect(smite).toMatchObject({ creatureId: 'player', targetId: 'f0', amount: 32, slotLevel: 1, crit: true });
    const smiteAt = ev.findIndex((e) => e.type === 'smite');
    const smiteDamageAt = ev.findIndex((e) => e.type === 'damage' && e.damageType === 'radiant');
    expect(smiteAt).toBeGreaterThanOrEqual(0);
    expect(smiteAt).toBeLessThan(smiteDamageAt);
    const radiant = ofType(ev, 'damage').find((d) => d.damageType === 'radiant');
    expect(radiant?.amount).toBe(32);
    expect(f.h.resources['slot1']?.current).toBe(1);
    expect(f.combat.turn.bonusUsed).toBe(true);
  });

  it('smart: not on an ordinary hit, yes against a boss, undead, and an elite', () => {
    for (const [def, expectSmite] of [['wolf', false], ['goblin_boss', true], ['skeleton', true], ['bugbear_warrior', true]] as const) {
      const f = fight(withPolicy(hero(1), 'smart'), [{ def }], noFree);
      const ev = swing(f, 'f0', [12, 4, 8, 8, 8]);
      expect(ofType(ev, 'smite').length > 0, def).toBe(expectSmite);
    }
  });

  it('undead take a third die; a free use is spent before any slot', () => {
    const f = fight(withPolicy(hero(1), 'smart'), [{ def: 'skeleton' }]);
    const ev = swing(f, 'f0', [12, 4, 8, 8, 8]);
    expect(ofType(ev, 'smite')[0]).toMatchObject({ amount: 24, slotLevel: 1, crit: false });
    expect(f.h.resources['freeSmite']?.current).toBe(0);
    expect(f.h.resources['slot1']?.current).toBe(2);
  });

  it('a crit against a boss takes the highest slot', () => {
    const f = fight(withPolicy(hero(5), 'smart'), [{ def: 'goblin_boss', hp: 200 }], noFree);
    const ev = swing(f, 'f0', [20, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8]);
    expect(ofType(ev, 'smite')[0]).toMatchObject({ slotLevel: 2, crit: true });
    expect(f.h.resources['slot2']?.current).toBe(1);
    expect(f.h.resources['slot1']?.current).toBe(4);
  });

  it('smart keeps the last slot; always spends it; off never smites; never twice in a turn', () => {
    const lastSlot = (h: Creature): void => {
      noFree(h);
      (h.resources['slot1'] as { current: number }).current = 1;
    };
    const keep = fight(withPolicy(hero(1), 'smart'), [{ def: 'skeleton' }], lastSlot);
    expect(ofType(swing(keep, 'f0', [12, 4, 8, 8, 8]), 'smite')).toHaveLength(0);
    const all = fight(withPolicy(hero(1), 'always'), [{ def: 'wolf' }], lastSlot);
    expect(ofType(swing(all, 'f0', [12, 4, 8, 8, 8]), 'smite')).toHaveLength(1);
    expect(all.h.resources['slot1']?.current).toBe(0);
    const off = fight(withPolicy(hero(1), 'off'), [{ def: 'goblin_boss' }]);
    expect(ofType(swing(off, 'f0', [20, 4, 4, 8, 8, 8, 8]), 'smite')).toHaveLength(0);
    // Extra attacks after the smite cannot smite again: the bonus action is spent.
    const two = fight(withPolicy(hero(5), 'always'), [{ def: 'wolf' }]);
    const first = swing(two, 'f0', [12, 4, 8, 8, 8]);
    const second = swing(two, 'f0', [12, 4, 8, 8, 8]);
    expect(ofType(first, 'smite')).toHaveLength(1);
    expect(ofType(second, 'smite')).toHaveLength(0);
  });

  it('never follows a ranged attack, and the policy defaults to smart', () => {
    expect(riderPolicyOf(hero(1), 'smite')).toBe('smart');
    expect(heroRiders(hero(1)).map((r) => [r.def.id, r.policy])).toEqual([['smite', 'smart'], ['mark', 'smart']]);
    const f = fight(withPolicy(hero(1), 'always'), [{ def: 'skeleton' }]);
    f.h.actions.push({ id: 'throw_test', name: 'Throw', description: '', cost: 'action', targeting: { kind: 'creature', melee: false, range: 6 }, attack: { bonus: 9 }, damage: [{ dice: '1d6', type: 'piercing' }] });
    f.rng.queue = [15, 3];
    const ev = f.combat.execute({ type: 'action', actionId: 'throw_test', targetId: 'f0' });
    expect(ofType(ev, 'smite')).toHaveLength(0);
  });
});

// ================================================================================== mark

describe("Hunter's Mark in a fight", () => {
  it('the first attack marks the target (a bonus action and a slot) and the hit gains the extra die', () => {
    const f = fight(withPolicy(hero(1), 'off', 'smart'), [{ def: 'wolf' }]);
    // d20 15, weapon 1d8 as 5, mark 1d6 as 6.
    const ev = swing(f, 'f0', [15, 5, 6]);
    const marks = ofType(ev, 'mark');
    expect(marks.map((m) => m.state)).toEqual(['set', 'hit']);
    expect(marks[1]?.amount).toBe(6);
    expect(ofType(ev, 'damage').find((d) => d.damageType === 'force')?.amount).toBe(6);
    expect(f.h.resources['slot1']?.current).toBe(1);
    expect(f.h.resources['_concentration']?.name).toBe("Hunter's Mark");
    expect(f.combat.turn.bonusUsed).toBe(true);
    // Doubled on a critical hit, and no second cast while the mark holds.
    endTurn(f);
    const crit = swing(f, 'f0', [20, 4, 4, 3, 3]);
    expect(ofType(crit, 'mark').map((m) => m.state)).toEqual(['hit']);
    expect(ofType(crit, 'damage').find((d) => d.damageType === 'force')?.amount).toBe(6);
    expect(f.h.resources['slot1']?.current).toBe(1);
  });

  it('the mark moves to a new target when the marked one is dead, for a bonus action and no new cast', () => {
    const f = fight(withPolicy(hero(1), 'off', 'smart'), [{ def: 'wolf', hp: 1 }, { def: 'wolf' }, { def: 'scout', at: { x: 2, y: 4 } }]);
    const first = swing(f, 'f0', [15, 5, 6]);
    expect(ofType(first, 'mark').map((m) => m.state)).toEqual(['set', 'hit', 'end']);
    expect(f.foes[0]?.dead).toBe(true);
    endTurn(f);
    const slotsBefore = slotsLeft(f.h.resources);
    // The move comes before the roll, so this very hit already carries the die.
    const second = swing(f, 'f1', [15, 5, 4]);
    expect(ofType(second, 'mark')).toMatchObject([{ state: 'move', fromId: 'f0', targetId: 'f1' }, { state: 'hit', targetId: 'f1', amount: 4 }]);
    expect(slotsLeft(f.h.resources)).toBe(slotsBefore);
    expect(f.combat.turn.bonusUsed).toBe(true);
    expect(f.h.resources['_concentration']?.name).toBe("Hunter's Mark");
    // The next hit on the new quarry carries the die.
    endTurn(f);
    expect(ofType(swing(f, 'f1', [15, 5, 4]), 'mark').map((m) => m.state)).toEqual(['hit']);
    // A hit on somebody else does not.
    endTurn(f);
    expect(ofType(swing(f, 'f2', [15, 5, 4]), 'mark')).toHaveLength(0);
  });

  it('smart skips an easy fight (only minions) and a fight where another concentration runs; always marks anyway', () => {
    const easy = fight(withPolicy(hero(1), 'off', 'smart'), [{ def: 'giant_rat' }, { def: 'goblin_minion' }]);
    expect(ofType(swing(easy, 'f0', [15, 5]), 'mark')).toHaveLength(0);
    const always = fight(withPolicy(hero(1), 'off', 'always'), [{ def: 'giant_rat' }]);
    expect(ofType(swing(always, 'f0', [15, 5, 6]), 'mark').map((m) => m.state)).toEqual(['set', 'hit']);
    const blessed = fight(withPolicy(hero(1), 'off', 'smart'), [{ def: 'wolf' }]);
    blessed.combat.execute({ type: 'action', actionId: 'spell_bless', targetId: 'player' });
    expect(blessed.h.resources['_concentration']?.name).toBe('Bless');
    endTurn(blessed);
    expect(ofType(swing(blessed, 'f0', [15, 5]), 'mark')).toHaveLength(0);
    expect(blessed.h.resources['_concentration']?.name).toBe('Bless');
    const off = fight(withPolicy(hero(1), 'off', 'off'), [{ def: 'wolf' }]);
    expect(ofType(swing(off, 'f0', [15, 5]), 'mark')).toHaveLength(0);
  });

  it('a trivial fight is one of minions or one the hero ends within a round', () => {
    expect(trivialFight([], 10)).toBe(true);
    expect(trivialFight([{ role: 'minion', hp: 50 }], 1)).toBe(true);
    expect(trivialFight([{ role: 'standard', hp: 50 }], 12)).toBe(false);
    expect(trivialFight([{ role: 'standard', hp: 8 }], 12)).toBe(true);
    expect(markCast(MARK, 'smart', { resources: { slot1: { name: 'L1', current: 1, max: 2, refresh: 'longRest' } }, trivialFight: false, concentratingOther: false })).toEqual({ slotLevel: 1, free: false });
    expect(markCast(MARK, 'smart', { resources: {}, trivialFight: false, concentratingOther: false })).toBeNull();
  });

  /** An enemy swing that hits the hero for a critical hit, and the hero fails its Constitution save (the d20 is 1). */
  function hitHero(f: Fight): void {
    const foe = f.foes[0] as Creature;
    foe.actions = [{ id: 'club', name: 'Club', description: '', cost: 'action', targeting: { kind: 'creature', melee: true, range: 1 }, attack: { bonus: 20 }, damage: [{ dice: '1d6+2', type: 'bludgeoning' }] }];
    f.combat.execute({ type: 'endTurn' });
    expect(f.combat.activeId).toBe('f0');
    f.rng.queue = [20, 4, 4, 1];
    f.events.push(...f.combat.execute({ type: 'action', actionId: 'club', targetId: 'player' }));
  }

  it('damage can break the concentration (a failed save), which ends the mark', () => {
    const f = fight(withPolicy(hero(1), 'off', 'smart'), [{ def: 'wolf' }]);
    swing(f, 'f0', [15, 5, 6]);
    hitHero(f);
    expect(f.h.resources['_concentration']).toBeUndefined();
    expect(ofType(f.events, 'mark').map((m) => m.state)).toContain('end');
    skipToHero(f);
    // With the mark gone and no slot spent on it, the next attack casts it again.
    expect(ofType(swing(f, 'f0', [15, 5, 6]), 'mark').map((m) => m.state)).toEqual(['set', 'hit']);
  });

  it('the `markUnbreakable` hook keeps the concentration through damage', () => {
    const f = fight(withPolicy(hero(1), 'off', 'smart'), [{ def: 'wolf' }], (h) => {
      h.resources['_markUnbreakable'] = { name: 'markUnbreakable', current: 0, max: 0, refresh: 'longRest' };
    });
    swing(f, 'f0', [15, 5, 6]);
    hitHero(f);
    expect(f.h.resources['_concentration']?.name).toBe("Hunter's Mark");
    expect(ofType(f.events, 'mark').map((m) => m.state)).not.toContain('end');
  });

  it('a later feature can replace the rider (a bigger die)', () => {
    const bigger: ClassDef = {
      ...TEST_CLASS,
      id: 'testbigger',
      features: [...TEST_CLASS.features, { level: 2, name: 'Bigger Mark', summary: 'd10.', rider: { ...MARK, effect: { kind: 'mark', dice: '1d10', damageType: 'force' } } }],
    };
    CLASSES.push(bigger);
    try {
      const dice = (level: number): string => {
        const e = heroRiders(hero(level, 'testbigger')).find((r) => r.def.id === 'mark')?.def.effect;
        return e && e.kind === 'mark' ? e.dice : '';
      };
      expect([dice(1), dice(2)]).toEqual(['1d6', '1d10']);
    } finally {
      CLASSES.splice(CLASSES.indexOf(bigger), 1);
    }
  });
});

// ============================================================================== persistence

describe('rider policy on the character', () => {
  it('is saved with the hero and read back', () => {
    const pc = withRiderPolicy(withRiderPolicy(hero(3), 'smite', 'off'), 'mark', 'always');
    const storage = new MemoryStorage();
    writeSave(storage, { slot: 1, runSeed: 5, depth: 2, pc, shortRestsLeft: 2 });
    const back = parseSave(storage.get(slotKey(1)));
    expect(back?.character.riderPolicy).toEqual({ smite: 'off', mark: 'always' });
    expect(riderPolicyOf(back?.character as PlayerCharacter, 'smite')).toBe('off');
    const creature = toCreature(back?.character as PlayerCharacter, HERO_AT);
    expect(creature.riders?.map((r) => [r.def.id, r.policy])).toEqual([['smite', 'off'], ['mark', 'always']]);
  });

  it('a hero with no riders gets none, and a level-up keeps the choice', () => {
    expect(toCreature(createCharacter(buildFromPreset(FIGHTER.presets[0]!, 'criminal')), HERO_AT).riders).toBeUndefined();
    const up = applyLevelUp(withRiderPolicy(hero(1), 'smite', 'off'), suggestedLevelChoices(hero(1)));
    expect(up.riderPolicy).toEqual({ smite: 'off' });
  });
});

// =================================================================================== expertise

describe('expertise', () => {
  const plain = (level: number, bg = 'criminal'): PlayerCharacter => hero(level, 'fighter', bg);

  it('doubles the proficiency in Stealth and passive Perception, for trained skills only', () => {
    const base = heroStealthProfile(plain(2));
    const expert = heroStealthProfile(hero(2));
    expect(expert.stealthBonus - base.stealthBonus).toBe(2);
    expect(expert.passivePerception - base.passivePerception).toBe(2);
    // Not yet at level 1.
    expect(heroStealthProfile(hero(1)).stealthBonus).toBe(heroStealthProfile(plain(1)).stealthBonus);
  });

  it('counts for trap sense and the disarm bonus', () => {
    const base = heroTrapSense(plain(2));
    const expert = heroTrapSense(hero(2));
    // Perception is trained (the preset picks it), Investigation is not: expertise needs training.
    expect(expert.passive - base.passive).toBe(2);
    const sleight: ClassDef = { ...TEST_CLASS, id: 'testsleight', features: [{ level: 1, name: 'E', summary: '', expertise: ['sleightOfHand', 'persuasion'] }] };
    CLASSES.push(sleight);
    try {
      expect(disarmBonus(hero(1, 'testsleight')) - disarmBonus(plain(1))).toBe(2);
    } finally {
      CLASSES.splice(CLASSES.indexOf(sleight), 1);
    }
  });

  it('counts for Haggling and the Intimidation DC (soldiers are trained in Intimidation)', () => {
    const base = heroPerks(plain(2, 'soldier'), effectiveAbilities(plain(2, 'soldier')));
    const expertPc = hero(2, 'testcaster', 'soldier');
    const expert = heroPerks(expertPc, effectiveAbilities(expertPc));
    expect(expert.intimidationDc - base.intimidationDc).toBe(2);
    expect(expert.haggle.discount).toBeGreaterThan(base.haggle.discount);
    // An untrained hero gains nothing from a feature naming Intimidation.
    const rogueish = heroPerks(hero(2, 'testcaster', 'sage'), effectiveAbilities(hero(2, 'testcaster', 'sage')));
    const rogueBase = heroPerks(plain(2, 'sage'), effectiveAbilities(plain(2, 'sage')));
    expect(rogueish.intimidationDc).toBe(rogueBase.intimidationDc);
  });
});

// ======================================================================================= recall

describe('companion recall', () => {
  const def = requireCompanion('pseudodragon');
  const away = (heroLevel: number): ReturnType<typeof newCompanionState> => ({ ...newCompanionState('pseudodragon', heroLevel), hp: 0, dispersed: true });

  it('is not possible without a class feature', () => {
    const pc = hero(1);
    expect(canRecall(pc)).toBe(false);
    expect(recallBlock(pc)).toBe('You cannot call your companion back');
    expect(canRecall(plainFighter())).toBe(false);
  });

  it('with a slot feature: returns the companion at full health and spends the lowest slot', () => {
    const pc = hero(4);
    expect(canRecall(pc)).toBe(true);
    const r = recallCompanion(pc, away(4), def, 4);
    if ('error' in r) throw new Error(r.error);
    expect(r.state.dispersed).toBeUndefined();
    expect(r.state.hp).toBeGreaterThan(5);
    expect(r.pc.resources['slot1']?.current).toBe(2);
    expect(r.log).toContain('level 1 spell slot');
    expect(r.state.resources).toEqual(away(4).resources);
  });

  it('is refused with no slot, and for a companion that is still here', () => {
    const pc = hero(4);
    const empty = JSON.parse(JSON.stringify(pc)) as PlayerCharacter;
    (empty.resources['slot1'] as { current: number }).current = 0;
    expect(canRecall(empty)).toBe(false);
    expect(recallCompanion(empty, away(4), def, 4)).toEqual({ error: 'No spell slot left' });
    expect(recallCompanion(pc, newCompanionState('pseudodragon', 4), def, 4)).toMatchObject({ error: expect.stringContaining('already with you') });
  });

  it('with a uses-pool feature: spends a use, then needs a rest', () => {
    const pc = hero(2, 'testpool');
    expect(canRecall(pc)).toBe(true);
    const r = recallCompanion(pc, away(2), def, 2);
    if ('error' in r) throw new Error(r.error);
    expect(r.pc.resources['freeSmite']?.current).toBe(0);
    expect(canRecall(r.pc)).toBe(false);
    expect(recallBlock(r.pc)).toContain('No uses left');
  });
});

function plainFighter(): PlayerCharacter {
  return hero(2, 'fighter');
}
