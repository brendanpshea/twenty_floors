import { describe, expect, it } from 'vitest';
import type { CombatApi, Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { Rng } from '../core/rng';
import { MONSTERS } from '../data/monsters';
import { eldritchBlastBeams, hasInvocation, invocationsKnown, lessonId, pactSlots } from '../data/warlock';
import { warlockBuild } from '../balance/builds';
import { applyLevelUp, createCharacter, finalAbilities, previewLevelUp, suggestedLevelChoices, takeShortRest, toCreature, validateBuild } from './character';
import { CLASSES, WARLOCK, classOffered, classResources, preparedAt, showAllClasses } from './classes';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { slotCounts } from './slots';
import { hasFlag } from './util';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

function warlock(level = 1, kit = 'a', tweak: (pc: PlayerCharacter) => void = () => undefined): PlayerCharacter {
  let pc = createCharacter(warlockBuild(kit));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  tweak(pc);
  return pc;
}

const arena = createOpenRoomNav(16, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };

function foe(at: GridPos, hp = 100, def = 'wolf'): Creature {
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

const marks = (ev: GameEvent[]): Array<{ state: string; amount?: number; targetId?: string }> =>
  ev.filter((e) => e.type === 'mark') as unknown as Array<{ state: string; amount?: number; targetId?: string }>;

describe('warlock class data', () => {
  it('is registered with d8, Charisma and Wisdom saves and the Fiend subclass', () => {
    expect(CLASSES.map((c) => c.id)).toContain('warlock');
    expect(WARLOCK.hitDie).toBe(8);
    expect(WARLOCK.saves).toEqual(['wis', 'cha']);
    expect(WARLOCK.castingAbility).toBe('cha');
    expect(WARLOCK.subclasses?.map((s) => s.id)).toEqual(['fiend', 'bound_blade']);
    expect(WARLOCK.presets.length).toBe(3);
    for (const kit of ['a', 'b']) expect(validateBuild(warlockBuild(kit))).toEqual([]);
  });

  it('is hidden from the creation screen unless all classes are shown', () => {
    expect(classOffered('warlock')).toBe(false);
    expect(classOffered('fighter')).toBe(true);
    showAllClasses(true);
    expect(classOffered('warlock')).toBe(true);
    showAllClasses(false);
    expect(classOffered('warlock')).toBe(false);
  });

  it('Pact Magic: slots all at the highest level, back on a short rest', () => {
    expect(pactSlots(1)).toEqual({ slotLevel: 1, count: 1 });
    expect(pactSlots(2)).toEqual({ slotLevel: 1, count: 2 });
    expect(pactSlots(3)).toEqual({ slotLevel: 2, count: 2 });
    expect(pactSlots(5)).toEqual({ slotLevel: 3, count: 2 });
    expect(pactSlots(11)).toEqual({ slotLevel: 5, count: 3 });
    expect(pactSlots(17)).toEqual({ slotLevel: 5, count: 4 });
    const pools = classResources(WARLOCK, 5);
    expect(pools['slot3']).toMatchObject({ max: 2, refresh: 'shortRest' });
    expect(pools['slot1']).toBeUndefined();
    expect(pools['slot2']).toBeUndefined();
  });

  it('recovers every slot on a short rest', () => {
    const pc = warlock(5, 'a', (p) => {
      (p.resources['slot3'] as { current: number }).current = 0;
      p.hp = p.maxHp;
    });
    const rested = takeShortRest(pc, new Rng(3)).pc;
    expect(rested.resources['slot3']?.current).toBe(2);
  });

  it('moves the slot pools up with the level and leaves no stale ones', () => {
    const l2 = warlock(2);
    expect(slotCounts(l2.resources)).toEqual([{ level: 1, current: 2, max: 2 }]);
    const l3 = warlock(3);
    expect(Object.keys(l3.resources).filter((k) => /^slot\d$/.test(k))).toEqual(['slot2']);
    expect(l3.resources['slot2']).toMatchObject({ max: 2 });
    const l5 = warlock(5);
    expect(Object.keys(l5.resources).filter((k) => /^slot\d$/.test(k))).toEqual(['slot3']);
  });

  it('Eldritch Blast gains beams at 5, 11 and 17', () => {
    expect([1, 4, 5, 10, 11, 16, 17, 20].map(eldritchBlastBeams)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it('levels from 1 to 20 with the suggested choices', () => {
    let pc = warlock(1);
    for (let want = 2; want <= 20; want++) {
      expect(previewLevelUp(pc)?.toLevel).toBe(want);
      pc = applyLevelUp(pc, suggestedLevelChoices(pc));
      expect(pc.level).toBe(want);
    }
    expect(previewLevelUp(pc)).toBeNull();
    expect(pc.build.choices['subclass']).toBe('fiend');
  });
});

describe('invocations', () => {
  it('one at level 1, two at level 2 (distinct), more later', () => {
    expect(invocationsKnown(warlock(1).build.choices)).toHaveLength(1);
    const l2 = invocationsKnown(warlock(2).build.choices);
    expect(l2.length).toBeGreaterThanOrEqual(2);
    expect(new Set(l2).size).toBe(l2.length);
    expect(invocationsKnown(warlock(5).build.choices).length).toBeGreaterThan(l2.length);
  });

  it('Armor of Shadows gives an unarmored warlock 13 + Dexterity, with no cast', () => {
    const pc = warlock(2, 'a');
    expect(hasInvocation(pc.build.choices, 'armor_of_shadows')).toBe(true);
    const h = toCreature(pc, HERO_AT);
    const dex = Math.floor((h.abilities.dex - 10) / 2);
    expect(h.ac).toBe(13 + dex);
  });

  it('Eldritch Mind gives advantage on concentration saves (steadyFocus)', () => {
    const pc = warlock(5, 'b');
    expect(hasInvocation(pc.build.choices, 'eldritch_mind')).toBe(true);
    expect(hasFlag(toCreature(pc, HERO_AT), 'steadyFocus')).toBe(true);
  });

  it('Agonizing Blast adds the Charisma modifier to each beam', () => {
    const withIt = warlock(2, 'a');
    const without = warlock(2, 'a', (p) => {
      for (const k of Object.keys(p.build.choices)) if (p.build.choices[k] === 'agonizing_blast') p.build.choices[k] = 'eldritch_spear';
    });
    const dice = (pc: PlayerCharacter): string => toCreature(pc, HERO_AT).actions.find((a) => a.id === 'spell_eldritch_blast')?.damage?.[0]?.dice ?? '';
    expect(hasInvocation(withIt.build.choices, 'agonizing_blast')).toBe(true);
    expect(dice(without)).toBe('1d10');
    expect(dice(withIt)).toMatch(/^1d10\+\d+$/);
  });
});

describe('Repelling Blast', () => {
  it('still works when taken (an old save) and pushes the target 10 ft away on a hit', () => {
    const pc = warlock(2, 'a', (p) => {
      p.build.choices['invocation3'] = 'repelling_blast';
    });
    expect(hasInvocation(pc.build.choices, 'repelling_blast')).toBe(true);
    expect(validateBuild(pc.build)).toEqual([]);
    const h = toCreature(pc, HERO_AT);
    h.maxHp = h.hp = 100;
    const f = fight(h, [foe({ x: 4, y: 4 })]);
    (f.rng as ScriptedRng).queue = [15, 5, 4, 4, 4];
    f.combat.execute({ type: 'action', actionId: 'spell_eldritch_blast', targetId: 'f_4_4' });
    expect(f.combat.creature('f_4_4')?.pos.x).toBe(6);
  });
});

describe('spells by level', () => {
  it('Eldritch Blast and Hex-capable kit at level 1; Fiend spells at 3 and Fireball at 5', () => {
    const ids = (level: number): string[] => toCreature(warlock(level), HERO_AT).actions.filter((a) => a.id.startsWith('spell_')).map((a) => a.id);
    expect(ids(1)).toContain('spell_eldritch_blast');
    expect(ids(2)).not.toContain('spell_fireball');
    expect(ids(4)).not.toContain('spell_fireball');
    expect(ids(5)).toContain('spell_fireball');
    expect(preparedAt(WARLOCK, 5).map((p) => p.spellId)).toContain('fireball');
  });
});

describe('Hex', () => {
  const cast = (f: ReturnType<typeof fight>, target: string, rolls: number[]): GameEvent[] => {
    (f.rng as ScriptedRng).queue = rolls;
    return f.combat.execute({ type: 'action', actionId: 'spell_eldritch_blast', targetId: target });
  };

  it('the first blast casts Hex (bonus action, a slot, concentration) and adds 1d6 necrotic', () => {
    const h = toCreature(warlock(1), HERO_AT);
    h.maxHp = h.hp = 100;
    const f = fight(h, [foe({ x: 6, y: 4 })]);
    const ev = cast(f, 'f_6_4', [15, 5, 4, 4, 4]);
    expect(marks(ev).map((m) => m.state)).toEqual(['set', 'hit']);
    expect(h.resources['slot1']?.current).toBe(0);
    expect(h.resources['_concentration']?.name).toBe('Hex');
    expect(f.combat.turn.bonusUsed).toBe(true);
  });

  it('moves to a new target when the hexed creature dies, without a new slot', () => {
    const h = toCreature(warlock(1), HERO_AT);
    h.maxHp = h.hp = 100;
    const f = fight(h, [foe({ x: 6, y: 4 }, 1), foe({ x: 7, y: 5 })]);
    const first = cast(f, 'f_6_4', [15, 5, 4, 4, 4]);
    expect(marks(first).map((m) => m.state)).toContain('end');
    endTurn(f);
    const slots = h.resources['slot1']?.current;
    const second = cast(f, 'f_7_5', [15, 5, 4, 4, 4]);
    expect(marks(second).map((m) => m.state)).toEqual(['move', 'hit']);
    expect(h.resources['slot1']?.current).toBe(slots);
  });

  it('is concentration: taking another concentration spell drops it', () => {
    const h = toCreature(warlock(3), HERO_AT);
    h.maxHp = h.hp = 100;
    // Hold Person needs a Humanoid.
    const f = fight(h, [foe({ x: 6, y: 4 }, 100, 'bandit_captain')]);
    cast(f, 'f_6_4', [15, 5, 4, 4, 4]);
    expect(h.resources['_concentration']?.name).toBe('Hex');
    endTurn(f);
    const hold = h.actions.find((a) => a.id === 'spell_hold_person');
    if (hold && f.combat.canUse(hold.id).ok) {
      f.combat.execute({ type: 'action', actionId: hold.id, targetId: 'f_6_4' });
      expect(h.resources['_concentration']?.name).not.toBe('Hex');
    }
  });
});

describe('Fiend Patron', () => {
  it('Dark One\'s Blessing: dropping a foe gives temporary hit points', () => {
    const h = toCreature(warlock(3), HERO_AT);
    h.maxHp = h.hp = 100;
    expect(hasFlag(h, 'darkOnesBlessing')).toBe(true);
    const f = fight(h, [foe({ x: 6, y: 4 }, 1)]);
    (f.rng as ScriptedRng).queue = [15, 5, 4, 4, 4];
    f.combat.execute({ type: 'action', actionId: 'spell_eldritch_blast', targetId: 'f_6_4' });
    expect(h.tempHp).toBeGreaterThan(0);
  });

  it('Fireball at level 5 hits a group from the Pact slot', () => {
    const h = toCreature(warlock(5), HERO_AT);
    h.maxHp = h.hp = 100;
    const f = fight(h, [foe({ x: 9, y: 4 }), foe({ x: 10, y: 4 })]);
    const ev = f.combat.execute({ type: 'action', actionId: 'spell_fireball', point: { x: 9, y: 4 } });
    expect(ev.filter((e) => e.type === 'damage').length).toBeGreaterThanOrEqual(2);
    expect(h.resources['slot3']?.current).toBe(1);
  });
});

describe('default invocation picks', () => {
  it('Lessons (Hardy) at 1, Agonizing Blast + Armor of Shadows at 2, Binding Blast + Eldritch Mind at 5, never Repelling Blast early', () => {
    for (const kit of ['a', 'b']) {
      expect(invocationsKnown(warlock(1, kit).build.choices)).toEqual([lessonId('tough')]);
      expect(invocationsKnown(warlock(2, kit).build.choices)).toEqual([lessonId('tough'), 'agonizing_blast', 'armor_of_shadows']);
      const l5 = invocationsKnown(warlock(5, kit).build.choices);
      expect(l5).toEqual([lessonId('tough'), 'agonizing_blast', 'armor_of_shadows', 'binding_blast', 'eldritch_mind']);
      expect(l5).not.toContain('repelling_blast');
      expect(invocationsKnown(warlock(18, kit).build.choices)).toHaveLength(10);
      expect(validateBuild(warlock(18, kit).build)).toEqual([]);
    }
  });
});

describe('Lessons of the First Ones (Hardy)', () => {
  it('adds 2 hit points at every level', () => {
    for (const level of [1, 2, 5, 8]) {
      const pc = warlock(level, 'a');
      const con = Math.floor((finalAbilities(pc.build).con - 10) / 2);
      const sp = createCharacter(warlockBuild('a')).maxHp - (8 + con + 2);
      expect(pc.maxHp).toBe(level * (8 + con + 2) + sp * level);
    }
  });
  it('level 1 hit points include +2', () => {
    const noTough = createCharacter({ ...warlockBuild('a'), choices: { ...warlockBuild('a').choices, invocation1: 'armor_of_shadows' } });
    expect(createCharacter(warlockBuild('a')).maxHp - noTough.maxHp).toBe(2);
  });
  it('taking it later adds 2 for every level already taken', () => {
    let pc = createCharacter({ ...warlockBuild('a'), choices: { ...warlockBuild('a').choices, invocation1: 'armor_of_shadows' } });
    pc = applyLevelUp(pc, { invocation2: 'agonizing_blast', invocation3: lessonId('tough') });
    const plain = applyLevelUp(createCharacter({ ...warlockBuild('a'), choices: { ...warlockBuild('a').choices, invocation1: 'armor_of_shadows' } }), { invocation2: 'agonizing_blast', invocation3: 'eldritch_spear' });
    expect(pc.maxHp - plain.maxHp).toBe(2 * 2);
  });
});

describe('Binding Blast (HOUSE RULE)', () => {
  const blast = (f: ReturnType<typeof fight>, target: string): GameEvent[] => {
    (f.rng as ScriptedRng).queue = [15, 5, 4, 4, 4, 15, 5, 4, 4, 4];
    return f.combat.execute({ type: 'action', actionId: 'spell_eldritch_blast', targetId: target });
  };
  const slowedLog = (ev: GameEvent[]): number => ev.filter((e) => JSON.stringify(e).includes('is slowed')).length;
  it('a hit slows the target by 10 ft until the start of the warlock next turn, without stacking', () => {
    const pc = warlock(5, 'a');
    expect(hasInvocation(pc.build.choices, 'binding_blast')).toBe(true);
    const h = toCreature(pc, HERO_AT);
    h.maxHp = h.hp = 200;
    const f = fight(h, [foe({ x: 9, y: 4 })]);
    const ev = blast(f, 'f_9_4');
    expect(slowedLog(ev)).toBeGreaterThan(0);
    const full = f.combat.creature('f_9_4')?.speed ?? 0;
    f.combat.execute({ type: 'endTurn' });
    expect(f.combat.activeId).toBe('f_9_4');
    // Two beams hit, still only 10 ft off (2 cells): no stacking.
    expect(f.combat.turn.movementLeft).toBe(full - 2);
    f.combat.execute({ type: 'endTurn' });
    expect(f.combat.activeId).toBe('player');
    f.combat.execute({ type: 'endTurn' });
    // The slow ended at the start of the warlock's turn: the foe moves at full speed again.
    expect(f.combat.activeId).toBe('f_9_4');
    expect(f.combat.turn.movementLeft).toBe(full);
  });
  it('is not given without the invocation', () => {
    const pc = warlock(5, 'a', (p) => {
      for (const k of Object.keys(p.build.choices)) if (p.build.choices[k] === 'binding_blast') p.build.choices[k] = 'eldritch_spear';
    });
    const h = toCreature(pc, HERO_AT);
    h.maxHp = h.hp = 200;
    const f = fight(h, [foe({ x: 9, y: 4 })]);
    expect(slowedLog(blast(f, 'f_9_4'))).toBe(0);
  });
});
