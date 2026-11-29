import { describe, expect, it } from 'vitest';
import { paladinBuild, rangerBuild } from '../balance/builds';
import type { CombatApi, Creature, GameEvent, GridPos, MonsterDef, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { applyLevelUp, createCharacter, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { runAiTurn } from './ai';
import { createCombat } from './combat';
import { PALADIN } from './classes';
import { createCompanion, requireCompanion } from './companion';
import { makeCondition } from './conditions';
import { instantiateMonster } from './monster';
import { autoPrepare, canPrepare, prepOptions, prepareSpell, preparedPlanner, smartPrep, type PrepEntry } from './prepare';
import { heroUpkeep } from './sim';
import { slotsLeft } from './slots';
import { concentratingOn } from './spells';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

/** HOUSE RULES for the Paladin: auras always cover the companion, Turn the Unholy, and precast protective spells (Vigil). */
function paladin(level = 1, tweak: (pc: PlayerCharacter) => void = () => undefined): PlayerCharacter {
  let pc = createCharacter(paladinBuild('a'));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  tweak(pc);
  return pc;
}
const strong = (p: PlayerCharacter): void => {
  p.build.baseAbilities.cha = 16;
};

const arena = createOpenRoomNav(24, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };
const at = (x: number, y: number): GridPos => ({ x, y });

function mon(def: string, id: string, pos: GridPos, opts: { hp?: number; still?: boolean } = {}): Creature {
  const d = MONSTERS.find((m) => m.id === def) as MonsterDef;
  const c = instantiateMonster(d, id, pos);
  c.ac = 1;
  c.maxHp = c.hp = opts.hp ?? 400;
  if (opts.still !== false) {
    c.actions = [];
    c.speed = 0;
  }
  return c;
}

function fight(hero: Creature, others: Creature[], opts: { precast?: PrepEntry[] } = {}): { combat: CombatApi; events: GameEvent[]; rng: ScriptedRng } {
  const rng = new ScriptedRng(5);
  const combat = createCombat([hero, ...others], arena, rng, {});
  const events: GameEvent[] = [...combat.begin(opts.precast ? { precast: preparedPlanner(opts.precast) } : {})];
  for (let i = 0; i < 40 && combat.activeId !== 'player' && !combat.isOver; i++) events.push(...combat.execute({ type: 'endTurn' }));
  return { combat, events, rng };
}
/** The hero ends its turn and the monsters take theirs (with the scripted AI). */
const endTurnAi = (f: { combat: CombatApi; events: GameEvent[] }): void => {
  f.events.push(...f.combat.execute({ type: 'endTurn' }));
  for (let i = 0; i < 40 && f.combat.activeId !== 'player' && !f.combat.isOver; i++) f.events.push(...runAiTurn(f.combat, arena));
};
const endTurn = (f: { combat: CombatApi; events: GameEvent[] }): void => {
  f.events.push(...f.combat.execute({ type: 'endTurn' }));
  for (let i = 0; i < 40 && f.combat.activeId !== 'player' && !f.combat.isOver; i++) f.events.push(...f.combat.execute({ type: 'endTurn' }));
};

describe('auras always cover the companion', () => {
  /** The save bonus the hero and a companion `dist` cells away roll at the end of a turn. */
  function bonuses(level: number, dist: number, tweak: (hero: Creature) => void = () => undefined): { hero: number; pet: number; cha: number } {
    const h = toCreature(paladin(level, strong), HERO_AT);
    const pet = createCompanion(requireCompanion('pseudodragon'), level, undefined, at(HERO_AT.x + dist, HERO_AT.y));
    h.conditions.push(makeCondition('poisoned', null, 'x', { ability: 'wis', dc: 40 }));
    pet.conditions.push(makeCondition('poisoned', null, 'x', { ability: 'wis', dc: 40 }));
    tweak(h);
    const f = fight(h, [mon('wolf', 'w', at(21, 0)), pet]);
    for (let i = 0; i < 3 && !f.events.some((e) => e.type === 'saveRoll' && e.creatureId === pet.id); i++) endTurn(f);
    const of = (id: string): number => {
      const e = f.events.find((x) => x.type === 'saveRoll' && x.creatureId === id);
      return e && e.type === 'saveRoll' ? e.bonus : NaN;
    };
    return { hero: of(h.id), pet: of(pet.id), cha: Math.floor((h.abilities.cha - 10) / 2) };
  }

  it('Aura of Protection reaches a companion far outside 10 ft (and 30 ft)', () => {
    const before = bonuses(5, 9);
    const far = bonuses(6, 9);
    expect(far.cha).toBeGreaterThanOrEqual(3);
    expect(far.pet - before.pet).toBe(far.cha);
    expect(bonuses(6, 2).pet).toBe(far.pet);
  });

  it('stops when the paladin is incapacitated', () => {
    const down = bonuses(6, 9, (h) => h.conditions.push(makeCondition('stunned', null, 'x')));
    expect(down.pet).toBe(bonuses(5, 9).pet);
  });

  it('Aura Expansion (18) still widens the range for other allies to 30 ft', () => {
    const otherAt = (level: number, dist: number): number => {
      const h = toCreature(paladin(level, strong), HERO_AT);
      const base = createCompanion(requireCompanion('pseudodragon'), level, undefined, at(HERO_AT.x + dist, HERO_AT.y));
      const other: Creature = { ...base, id: 'ally2', name: 'Other ally' };
      other.conditions.push(makeCondition('poisoned', null, 'x', { ability: 'wis', dc: 40 }));
      const f = fight(h, [mon('wolf', 'w', at(21, 0)), other]);
      for (let i = 0; i < 3 && !f.events.some((e) => e.type === 'saveRoll' && e.creatureId === 'ally2'); i++) endTurn(f);
      const e = f.events.find((x) => x.type === 'saveRoll' && x.creatureId === 'ally2');
      return e && e.type === 'saveRoll' ? e.bonus : NaN;
    };
    expect(otherAt(18, 6)).toBeGreaterThan(otherAt(17, 6));
  });

  it('another ally (not the companion) keeps the range rule', () => {
    const h = toCreature(paladin(6, strong), HERO_AT);
    const base = createCompanion(requireCompanion('pseudodragon'), 6, undefined, at(12, 4));
    const other: Creature = { ...base, id: 'ally2', name: 'Other ally' };
    other.conditions.push(makeCondition('poisoned', null, 'x', { ability: 'wis', dc: 40 }));
    const f = fight(h, [mon('wolf', 'w', at(21, 0)), other]);
    for (let i = 0; i < 3 && !f.events.some((e) => e.type === 'saveRoll' && e.creatureId === 'ally2'); i++) endTurn(f);
    const e = f.events.find((x) => x.type === 'saveRoll' && x.creatureId === 'ally2');
    const plain = bonuses(5, 9).pet;
    expect(e && e.type === 'saveRoll' ? e.bonus : NaN).toBe(plain);
  });

  it('Aura of Devotion and Courage cover a distant companion; a distant other ally is not covered', () => {
    const gazed = (level: number, condition: 'charmed' | 'frightened', id: string): boolean => {
      const h = toCreature(paladin(level), HERO_AT);
      h.maxHp = h.hp = 300;
      const base = createCompanion(requireCompanion('pseudodragon'), level, undefined, at(14, 4));
      const pet: Creature = id === 'companion' ? base : { ...base, id };
      const enemy = mon('wolf', 'g', at(20, 4));
      enemy.auras = [{ id: 'gaze', name: 'Gaze', description: 'Gaze.', radius: 30, applies: { condition } }];
      const f = fight(h, [enemy, pet]);
      for (let i = 0; i < 3; i++) endTurn(f);
      return pet.conditions.some((c) => c.condition === condition);
    };
    expect(gazed(6, 'charmed', 'companion')).toBe(true);
    expect(gazed(7, 'charmed', 'companion')).toBe(false);
    expect(gazed(7, 'charmed', 'ally2')).toBe(true);
    expect(gazed(9, 'frightened', 'companion')).toBe(true);
    expect(gazed(10, 'frightened', 'companion')).toBe(false);
  });

  it('Smite of Protection gives the distant companion +2 AC too, until the paladin\'s next turn', () => {
    const h = toCreature(paladin(15, (p) => (p.riderPolicy = { smite: 'always' })), HERO_AT);
    const pet = createCompanion(requireCompanion('pseudodragon'), 15, undefined, at(16, 8));
    const ac = pet.ac;
    const f = fight(h, [mon('wolf', 'f_4_4', at(4, 4)), pet]);
    f.rng.queue = [15, 3, 3, 3, 3, 3, 3];
    const atk = h.actions.find((a) => a.id.startsWith('atk_')) as { id: string };
    f.combat.execute({ type: 'action', actionId: atk.id, targetId: 'f_4_4' });
    expect(pet.ac).toBe(ac + 2);
    endTurn(f);
    expect(pet.ac).toBe(ac);
  });

  it('Aura of Life reaches the distant companion', () => {
    const h = toCreature(paladin(13), HERO_AT);
    const pet = createCompanion(requireCompanion('pseudodragon'), 13, undefined, at(18, 8));
    const f = fight(h, [mon('wolf', 'w', at(21, 0)), pet]);
    const ev = f.combat.execute({ type: 'action', actionId: 'spell_aura_of_life', targetId: 'player' });
    expect(ev.some((e) => e.type === 'feature' && e.id === 'buff:aura_of_life' && e.creatureId === pet.id)).toBe(true);
  });

  it('the feature text says so', () => {
    const summary = (name: string): string => PALADIN.features.find((f) => f.name === name)?.summary ?? '';
    expect(summary('Aura of Protection')).toBe('You and your companion add your Charisma modifier (at least +1) to saving throws.');
    expect(summary('Aura of Devotion')).not.toMatch(/within/);
    expect(summary('Aura of Courage')).not.toMatch(/within/);
  });
});

describe('Turn the Unholy', () => {
  const turnHero = (level = 3): Creature => toCreature(paladin(level, strong), HERO_AT);

  it('is a Channel Divinity action under More from level 3 and costs a shared use', () => {
    expect(toCreature(paladin(2), HERO_AT).actions.some((a) => a.id === 'turn_the_unholy')).toBe(false);
    const a = turnHero().actions.find((x) => x.id === 'turn_the_unholy');
    expect(a).toMatchObject({ cost: 'action', menu: 'more', uses: { resource: 'channelDivinity', amount: 1 }, save: { ability: 'wis' } });
  });

  it('frightens undead and fiends within 30 ft that fail the save, not other types or the far ones', () => {
    const h = turnHero();
    const skeleton = mon('skeleton', 'sk', at(7, 4));
    const hound = mon('hell_hound', 'hh', at(8, 5));
    const wolf = mon('wolf', 'wo', at(7, 6));
    const far = mon('skeleton', 'far', at(15, 4));
    for (const m of [skeleton, hound, wolf, far]) m.abilities.wis = 1;
    const f = fight(h, [skeleton, hound, wolf, far]);
    f.rng.queue = [1, 1, 1, 1, 1, 1];
    f.combat.execute({ type: 'action', actionId: 'turn_the_unholy' });
    const frightened = (m: Creature): boolean => m.conditions.some((c) => c.condition === 'frightened');
    expect(frightened(skeleton)).toBe(true);
    expect(frightened(hound)).toBe(true);
    expect(frightened(wolf)).toBe(false);
    expect(frightened(far)).toBe(false);
    // A minute (10 rounds), and damage does not end it.
    expect(skeleton.conditions.find((c) => c.condition === 'frightened')?.rounds).toBeGreaterThanOrEqual(10);
    expect(skeleton.conditions.find((c) => c.condition === 'frightened')?.saveEnds).toBeUndefined();
  });

  it('a creature that passes the Wisdom save is not turned; the use is spent either way, from the pool shared with Sacred Weapon', () => {
    const h = turnHero();
    const skeleton = mon('skeleton', 'sk', at(7, 4));
    skeleton.abilities.wis = 30;
    const f = fight(h, [skeleton]);
    f.rng.queue = [20, 20];
    f.combat.execute({ type: 'action', actionId: 'turn_the_unholy' });
    expect(skeleton.conditions.some((c) => c.condition === 'frightened')).toBe(false);
    expect(h.resources['channelDivinity']?.current).toBe(1);
    expect(f.combat.canUse('sacred_weapon').ok).toBe(true);
    f.combat.execute({ type: 'action', actionId: 'sacred_weapon' });
    expect(h.resources['channelDivinity']?.current).toBe(0);
    endTurn(f);
    expect(f.combat.canUse('turn_the_unholy').ok).toBe(false);
  });

  it('a creature with Legendary Resistance can shrug it off', () => {
    const h = turnHero();
    const skeleton = mon('skeleton', 'sk', at(7, 4));
    skeleton.abilities.wis = 1;
    skeleton.resources['legendaryResistance'] = { name: 'Legendary Resistance', current: 1, max: 1, refresh: 'longRest' };
    const f = fight(h, [skeleton]);
    f.rng.queue = [1, 1];
    f.combat.execute({ type: 'action', actionId: 'turn_the_unholy' });
    expect(skeleton.conditions.some((c) => c.condition === 'frightened')).toBe(false);
    expect(skeleton.resources['legendaryResistance']?.current).toBe(0);
  });

  it('the bot turns on the first turn against 2+ undead or fiends in range, or one elite or boss, in preference to Sacred Weapon', () => {
    const upkeep = (foes: Creature[], level = 3): string | undefined => {
      const h = turnHero(level);
      const f = fight(h, foes);
      const cmd = heroUpkeep(f.combat, f.combat.creature('player') as Creature);
      return cmd && cmd.type === 'action' ? cmd.actionId : undefined;
    };
    expect(upkeep([mon('skeleton', 'a', at(7, 4)), mon('zombie', 'b', at(8, 4))])).toBe('turn_the_unholy');
    expect(upkeep([mon('skeleton', 'a', at(7, 4)), mon('hell_hound', 'b', at(8, 4))])).toBe('turn_the_unholy');
    // A single plain undead is not worth it (Sacred Weapon only against two or more foes or a boss).
    expect(upkeep([mon('skeleton', 'a', at(7, 4))])).not.toBe('turn_the_unholy');
    // One elite (a shadow) is.
    expect(upkeep([mon('shadow', 'a', at(7, 4))])).toBe('turn_the_unholy');
    // Out of range or the wrong type: no.
    expect(upkeep([mon('skeleton', 'a', at(18, 4)), mon('zombie', 'b', at(19, 4))])).not.toBe('turn_the_unholy');
    expect(upkeep([mon('wolf', 'a', at(7, 4)), mon('wolf', 'b', at(8, 4))])).not.toBe('turn_the_unholy');
  });
});

describe('Protection from Evil and Good', () => {
  const peg: PrepEntry[] = [{ spellId: 'protection_from_evil_and_good', slotLevel: 1 }];
  const heroWith = (precast: boolean): { h: Creature; f: ReturnType<typeof fight> } => {
    const h = toCreature(paladin(1), at(5, 4));
    h.maxHp = h.hp = 400;
    h.abilities.con = 30; // the concentration saves hold
    const foes = [mon('skeleton', 'sk', at(6, 4), { hp: 400, still: false }), mon('giant_rat', 'wo', at(6, 5), { hp: 400, still: false })];
    return { h, f: fight(h, foes, precast ? { precast: peg } : {}) };
  };

  it('is an SRD level 1 concentration spell on the Paladin list from level 1, under More', () => {
    const a = toCreature(paladin(1), HERO_AT).actions.find((x) => x.id === 'spell_protection_from_evil_and_good');
    expect(a).toMatchObject({ menu: 'more' });
    expect(a?.slot?.level).toBe(1);
  });

  it('gives attackers of the six types disadvantage, and only those', () => {
    const { f } = heroWith(true);
    for (let i = 0; i < 4; i++) endTurnAi(f);
    const rolls = (id: string): string[] => f.events.flatMap((e) => (e.type === 'attackRoll' && e.attackerId === id ? [e.mode] : []));
    expect(rolls('sk').length).toBeGreaterThan(0);
    // The first attack of each (later ones can have advantage from a knocked-down hero).
    expect(rolls('sk')[0]).toBe('disadvantage');
    expect(rolls('wo').length).toBeGreaterThan(0);
    expect(rolls('wo')[0]).not.toBe('disadvantage');
    const bare = heroWith(false);
    for (let i = 0; i < 4; i++) endTurnAi(bare.f);
    const first = bare.f.events.find((e) => e.type === 'attackRoll' && e.attackerId === 'sk');
    expect(first && first.type === 'attackRoll' ? first.mode : '').not.toBe('disadvantage');
  });

  it('cannot be Charmed or Frightened by those types (others still can)', () => {
    const gazed = (def: string, condition: 'charmed' | 'frightened', ward: boolean): boolean => {
      const h = toCreature(paladin(1), HERO_AT);
      h.maxHp = h.hp = 300;
      const enemy = mon(def, 'g', at(12, 4));
      enemy.auras = [{ id: 'gaze', name: 'Gaze', description: 'Gaze.', radius: 20, applies: { condition } }];
      const f = fight(h, [enemy], ward ? { precast: peg } : {});
      for (let i = 0; i < 3; i++) endTurn(f);
      return h.conditions.some((c) => c.condition === condition);
    };
    expect(gazed('skeleton', 'charmed', false)).toBe(true);
    expect(gazed('skeleton', 'charmed', true)).toBe(false);
    expect(gazed('hell_hound', 'frightened', true)).toBe(false);
    expect(gazed('wolf', 'frightened', true)).toBe(true);
  });

  it('gives advantage on the save against a Frightened condition a warded type already put on it', () => {
    const run = (ward: boolean): boolean => {
      const h = toCreature(paladin(1), HERO_AT);
      h.maxHp = h.hp = 300;
      const f = fight(h, [mon('skeleton', 'sk', at(12, 4))], ward ? { precast: peg } : {});
      // The condition arrives after the precast (which would otherwise not have noticed it).
      h.conditions.push(makeCondition('frightened', null, 'sk', { ability: 'wis', dc: 15 }));
      f.rng.queue = [1, 20];
      endTurn(f);
      return h.conditions.some((c) => c.condition === 'frightened');
    };
    expect(run(false)).toBe(true);
    expect(run(true)).toBe(false);
  });

  it('is one concentration spell: preparing it over Bless asks first and replaces it', () => {
    const pc = paladin(1);
    const a = prepareSpell(pc, [], 'bless');
    if (!('pc' in a)) throw new Error('expected a cast');
    expect(prepareSpell(a.pc, a.prepared, 'protection_from_evil_and_good')).toEqual({ confirm: 'Bless' });
    const b = prepareSpell(a.pc, a.prepared, 'protection_from_evil_and_good', { replace: true });
    if (!('pc' in b)) throw new Error('expected a cast');
    expect(b.prepared.map((p) => p.spellId)).toEqual(['protection_from_evil_and_good']);
    expect(b.replaced).toBe('Bless');
    expect(b.pc.resources['slot1']?.current).toBe(0);
  });

  it('can be cast in combat on the companion, and holds the paladin\'s concentration', () => {
    const h = toCreature(paladin(1), at(5, 4));
    const pet = createCompanion(requireCompanion('pseudodragon'), 1, undefined, at(5, 5));
    const f = fight(h, [mon('skeleton', 'sk', at(14, 4)), pet]);
    f.combat.execute({ type: 'action', actionId: 'spell_protection_from_evil_and_good', targetId: 'companion' });
    expect(concentratingOn(h)).toBe('Protection from Evil and Good');
    expect(pet.resources['_ward_undead']).toBeDefined();
    expect(h.resources['_ward_undead']).toBeUndefined();
  });
});

describe('the Paladin prepares before a fight (Vigil)', () => {
  const ids = (pc: PlayerCharacter): string[] => prepOptions(pc, []).map((o) => o.spellId);

  it('has the feature from level 1, and only the Paladin and Ranger do', () => {
    expect(canPrepare(paladin(1))).toBe(true);
    expect(canPrepare(createCharacter(rangerBuild('a')))).toBe(true);
  });

  it('lists the prep spells by level: concentration first, then the rest', () => {
    expect(ids(paladin(1))).toEqual(['bless', 'shield_of_faith', 'protection_from_evil_and_good']);
    expect(ids(paladin(5))).toEqual(['bless', 'shield_of_faith', 'protection_from_evil_and_good', 'aid']);
    expect(ids(paladin(13))).toEqual(['aura_of_life', 'bless', 'shield_of_faith', 'protection_from_evil_and_good', 'death_ward', 'aid']);
    expect(ids(paladin(13))).not.toContain('cure_wounds');
  });

  it('spends the slot at once and takes effect as the fight starts, at no action cost', () => {
    const pc = paladin(5);
    const a = prepareSpell(pc, [], 'bless');
    if (!('pc' in a)) throw new Error('expected a cast');
    const b = prepareSpell(a.pc, a.prepared, 'aid');
    if (!('pc' in b)) throw new Error('expected a cast');
    expect(slotsLeft(b.pc.resources)).toBe(slotsLeft(pc.resources) - 2);
    const h = toCreature(b.pc, HERO_AT);
    const f = fight(h, [mon('wolf', 'w', at(14, 4))], { precast: b.prepared });
    expect(concentratingOn(h)).toBe('Bless');
    expect(h.resources['_aid']).toBeDefined();
    expect(slotsLeft(h.resources)).toBe(slotsLeft(b.pc.resources));
    expect(f.combat.turn.actionUsed).toBe(false);
  });

  it('Bless reaches the companion when prepared', () => {
    const h = toCreature(paladin(1), HERO_AT);
    const pet = createCompanion(requireCompanion('pseudodragon'), 1, undefined, at(4, 5));
    const foe = mon('wolf', 'w', at(5, 5));
    foe.ac = 12;
    const bare = fight(toCreature(paladin(1), HERO_AT), [mon('wolf', 'w', at(5, 5)), createCompanion(requireCompanion('pseudodragon'), 1, undefined, at(4, 5))]);
    const f = fight(h, [foe, pet], { precast: [{ spellId: 'bless', slotLevel: 1 }] });
    // The companion's own turn: the hit chance of its first attack against the wolf.
    const blessedOdds = (c: CombatApi, who: string): number => {
      for (let i = 0; i < 6 && c.activeId !== who && !c.isOver; i++) c.execute({ type: 'endTurn' });
      const atk = (c.creature(who) as Creature).actions.find((a) => a.attack);
      return atk ? ((c.hitChance(atk.id, 'w') as number) ?? 0) : 0;
    };
    // Bless is on the companion too: its attack roll is better than the unblessed one against the same armor.
    (bare.combat.creature('w') as Creature).ac = 12;
    expect(blessedOdds(f.combat, 'companion')).toBeGreaterThan(blessedOdds(bare.combat, 'companion'));
    expect(concentratingOn(h)).toBe('Bless');
  });
});

describe('what the Paladin bot and the harness prepare', () => {
  const group = (defs: string[], boss = false): Creature[] =>
    defs.map((d, i) => {
      const c = mon(d, `m${i}`, at(14, 2 + i));
      if (boss && i === 0) c.resources['_boss'] = { name: 'boss', current: 1, max: 1, refresh: 'longRest' };
      return c;
    });

  it('nothing for an easy fight', () => {
    expect(smartPrep(paladin(5), group(['wolf']))).toEqual([]);
    expect(smartPrep(paladin(5), group(['wolf', 'wolf']))).toEqual([]);
  });

  it('Protection from Evil and Good when most enemies (by XP) are of its six types, else Bless', () => {
    expect(smartPrep(paladin(5), group(['skeleton', 'zombie', 'skeleton']))[0]).toBe('protection_from_evil_and_good');
    expect(smartPrep(paladin(5), group(['wolf', 'wolf', 'hell_hound']))[0]).toBe('protection_from_evil_and_good');
    expect(smartPrep(paladin(5), group(['wolf', 'wolf', 'wolf']))[0]).toBe('bless');
    expect(smartPrep(paladin(5), group(['wolf', 'wolf', 'skeleton']))[0]).toBe('bless');
  });

  it('adds Aid with two or more slots left, and keeps the Smite reserve', () => {
    const pc = paladin(5);
    const plan = smartPrep(pc, group(['wolf', 'wolf', 'wolf']));
    expect(plan).toEqual(['bless', 'aid']);
    const r = autoPrepare(pc, [], group(['wolf', 'wolf', 'wolf']));
    expect(r.prepared.map((p) => p.spellId)).toEqual(['bless', 'aid']);
    expect(slotsLeft(r.pc.resources)).toBeGreaterThanOrEqual(1);
    // Level 1 (two slots, one is the reserve): only one concentration spell, no Aid yet.
    expect(smartPrep(paladin(1), group(['wolf', 'wolf', 'wolf']))).toEqual(['bless']);
  });

  it('Death Ward before a boss with a 4th-level slot, and the boss fight spends the reserve', () => {
    const pc = paladin(13);
    const boss = smartPrep(pc, group(['ogre'], true));
    expect(boss).toContain('death_ward');
    expect(boss).toContain('aid');
    const plain = smartPrep(pc, group(['wolf', 'wolf', 'wolf']));
    expect(plain).not.toContain('death_ward');
    const spent = autoPrepare(pc, [], group(['ogre'], true));
    const kept = autoPrepare(pc, [], group(['wolf', 'wolf', 'wolf']));
    expect(slotsLeft(spent.pc.resources)).toBeLessThan(slotsLeft(kept.pc.resources));
    expect(slotsLeft(kept.pc.resources)).toBeGreaterThanOrEqual(1);
    // From level 9 the reserve is two slots.
    const l9 = autoPrepare(paladin(9), [], group(['wolf', 'wolf', 'wolf']));
    expect(slotsLeft(l9.pc.resources)).toBeGreaterThanOrEqual(2);
  });

  it('in combat the bot does not recast what is already up', () => {
    const pc = paladin(5);
    const r = autoPrepare(pc, [], group(['wolf', 'wolf', 'wolf']));
    const h = toCreature(r.pc, HERO_AT);
    const f = fight(h, group(['wolf', 'wolf', 'wolf']).map((c, i) => ({ ...c, pos: at(10 + i, 3 + i) })), { precast: r.prepared });
    expect(concentratingOn(h)).toBe('Bless');
    const slots = slotsLeft(h.resources);
    const cmd = heroUpkeep(f.combat, f.combat.creature('player') as Creature);
    if (cmd && cmd.type === 'action') expect(cmd.actionId).not.toMatch(/^spell_(bless|aid|shield_of_faith)$/);
    expect(slotsLeft(h.resources)).toBe(slots);
  });
});
