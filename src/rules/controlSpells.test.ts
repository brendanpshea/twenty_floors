import { describe, expect, it } from 'vitest';
import type { Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { Rng } from '../core/rng';
import { MONSTERS } from '../data/monsters';
import { SPELLS } from '../data/spells';
import { warlockBuild, clericBuild } from '../balance/builds';
import { applyLevelUp, createCharacter, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { createCombat } from './combat';
import { CONTROL_TUNING, controlCommand, threatOf } from './controlPolicy';
import { instantiateMonster } from './monster';
import { casterFor, getSpell, spellToAction, upcastAction, IMPLEMENTED_SPELL_IDS } from './spells';
import { warlockCommand } from './warlockPolicy';
import { clericCommand } from './clericPolicy';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

const arena = createOpenRoomNav(20, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };

function leveled(build: ReturnType<typeof warlockBuild>, level: number): PlayerCharacter {
  let pc = createCharacter(build);
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

/** A foe with no attacks of its own, a feeble Wisdom and Constitution (the scripted low rolls fail its saves) and plenty of hit points. */
function foe(at: GridPos, def = 'goblin_warrior', id = `f_${at.x}_${at.y}`): Creature {
  const d = MONSTERS.find((m) => m.id === def);
  if (!d) throw new Error(`no monster ${def}`);
  const c = instantiateMonster(d, id, at);
  c.abilities = { ...c.abilities, wis: 1, con: 1 };
  c.saveProficiencies = [];
  c.maxHp = c.hp = 200;
  return c;
}

function fight(h: Creature, others: Creature[]): { combat: ReturnType<typeof createCombat>; events: GameEvent[]; rng: ScriptedRng } {
  const rng = new ScriptedRng(5);
  const combat = createCombat([h, ...others], arena, rng as Rng, {});
  const events: GameEvent[] = [...combat.begin()];
  for (let i = 0; i < 40 && combat.activeId !== 'player' && !combat.isOver; i++) events.push(...combat.execute({ type: 'endTurn' }));
  return { combat, events, rng };
}

const toPlayer = (f: ReturnType<typeof fight>): string[] => {
  const out: string[] = [];
  out.push(...logs(f.combat.execute({ type: 'endTurn' })));
  for (let i = 0; i < 20 && f.combat.activeId !== 'player' && !f.combat.isOver; i++) out.push(...logs(f.combat.execute({ type: 'endTurn' })));
  return out;
};

const logs = (ev: GameEvent[]): string[] => ev.filter((e): e is Extract<GameEvent, { type: 'log' }> => e.type === 'log').map((e) => e.text);

describe('upcast: more creatures per slot level', () => {
  const act = (id: string, level = 3): ReturnType<typeof spellToAction> => spellToAction(getSpell(id) as NonNullable<ReturnType<typeof getSpell>>, casterFor('cha', { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 16 }, level), true);

  it('Command reaches one more creature for each level above 1st', () => {
    expect(upcastAction(act('command'), 4).effects).toContain('extraTargets:4');
    expect(upcastAction(act('command'), 0).effects).not.toContain('extraTargets:0');
  });

  it('Hold Person, Hold Monster, Blindness/Deafness and Bane scale the same way', () => {
    for (const id of ['hold_person', 'hold_monster', 'blindness_deafness', 'bane']) expect(upcastAction(act(id), 2).effects, id).toContain('extraTargets:2');
  });

  it('Hold Person is Humanoid-only and repeats its save each turn at the caster\'s DC', () => {
    const a = act('hold_person');
    expect(a.effects).toContain('humanoidOnly');
    expect(a.applies?.saveEnds).toEqual({ ability: 'wis', dc: a.save?.dc });
  });

  it('every control spell the bots cast is implemented', () => {
    for (const id of ['command', 'hold_person', 'hold_monster', 'blindness_deafness', 'bane', 'hypnotic_pattern', 'fear']) {
      expect(IMPLEMENTED_SPELL_IDS.has(id), id).toBe(true);
      expect(SPELLS.find((s) => s.id === id)).toBeDefined();
    }
  });
});

describe('Command at a high slot level', () => {
  it('a level 5 Warlock (3rd-level Pact slot) commands three creatures, and each loses its next turn', () => {
    const h = toCreature(leveled(warlockBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const foes = [foe({ x: 6, y: 3 }), foe({ x: 6, y: 4 }), foe({ x: 6, y: 5 }), foe({ x: 7, y: 4 })];
    const f = fight(h, foes);
    f.rng.queue = [1, 1, 1, 1];
    const ev = f.combat.execute({ type: 'action', actionId: 'spell_command', targetId: 'f_6_4' });
    expect(logs(ev).filter((t) => /is commanded/.test(t))).toHaveLength(3);
    expect(h.resources['slot3']?.current).toBe(1);
    const after = toPlayer(f);
    expect(after.filter((t) => /grovels/.test(t))).toHaveLength(3);
  });

  it('at its own level (a 1st-level slot) it reaches one creature', () => {
    const h = toCreature(leveled(clericBuild('a'), 1), HERO_AT);
    h.maxHp = h.hp = 100;
    const f = fight(h, [foe({ x: 6, y: 4 }), foe({ x: 6, y: 5 })]);
    f.rng.queue = [1, 1];
    const ev = f.combat.execute({ type: 'action', actionId: 'spell_command', targetId: 'f_6_4' });
    expect(logs(ev).filter((t) => /is commanded/.test(t))).toHaveLength(1);
  });

  it('the save is the foe\'s own: a high Wisdom resists', () => {
    const h = toCreature(leveled(warlockBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const strong = foe({ x: 6, y: 4 });
    strong.abilities = { ...strong.abilities, wis: 30 };
    const f = fight(h, [strong]);
    f.rng.queue = [10];
    const ev = f.combat.execute({ type: 'action', actionId: 'spell_command', targetId: 'f_6_4' });
    expect(logs(ev).some((t) => /is commanded/.test(t))).toBe(false);
  });
});

describe('Hold Person and Hold Monster', () => {
  it('Hold Person at a 3rd-level slot holds two Humanoids and skips a non-Humanoid in the extras', () => {
    const h = toCreature(leveled(warlockBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const a = foe({ x: 6, y: 3 }, 'bandit', 'a');
    const b = foe({ x: 6, y: 4 }, 'bandit', 'b');
    const w = foe({ x: 6, y: 5 }, 'wolf', 'w');
    const f = fight(h, [a, b, w]);
    f.rng.queue = [1, 1, 1];
    f.combat.execute({ type: 'action', actionId: 'spell_hold_person', targetId: 'a' });
    const held = (id: string): boolean => (f.combat.creature(id) as Creature).conditions.some((x) => x.condition === 'paralyzed');
    expect(held('a')).toBe(true);
    expect(held('b')).toBe(true);
    expect(held('w')).toBe(false);
    // A save at the end of each turn is allowed (SRD), and the hold ends with the caster's concentration.
    expect((f.combat.creature('a') as Creature).conditions.find((x) => x.condition === 'paralyzed')?.saveEnds).toBeDefined();
  });

  it('Hold Person on a non-Humanoid has no effect', () => {
    const h = toCreature(leveled(warlockBuild('a'), 3), HERO_AT);
    h.maxHp = h.hp = 100;
    const w = foe({ x: 6, y: 4 }, 'wolf', 'w');
    const f = fight(h, [w]);
    f.rng.queue = [1];
    f.combat.execute({ type: 'action', actionId: 'spell_hold_person', targetId: 'w' });
    expect(w.conditions.some((x) => x.condition === 'paralyzed')).toBe(false);
  });

  it('Hold Monster holds any creature; it ends when concentration breaks', () => {
    const h = toCreature(leveled(warlockBuild('a'), 9), HERO_AT);
    h.maxHp = h.hp = 100;
    const w = foe({ x: 6, y: 4 }, 'wolf', 'w');
    const f = fight(h, [w]);
    f.rng.queue = [1];
    f.combat.execute({ type: 'action', actionId: 'spell_hold_monster', targetId: 'w' });
    expect(w.conditions.some((x) => x.condition === 'paralyzed')).toBe(true);
    expect(w.conditions.find((x) => x.condition === 'paralyzed')?.saveEnds).toBeDefined();
    // Concentration breaks (a new concentration spell): the hold ends with it.
    toPlayer(f);
    f.combat.execute({ type: 'action', actionId: 'spell_hypnotic_pattern', point: { x: 6, y: 4 } });
    expect(w.conditions.some((x) => x.condition === 'paralyzed')).toBe(false);
  });
});

describe('Hypnotic Pattern and Fear', () => {
  it('Hypnotic Pattern leaves a foe that fails Incapacitated until it takes damage, and spares friends', () => {
    const h = toCreature(leveled(warlockBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const a = foe({ x: 9, y: 3 }, 'goblin_warrior', 'a');
    const b = foe({ x: 9, y: 4 }, 'goblin_warrior', 'b');
    const f = fight(h, [a, b]);
    f.rng.queue = [1, 1];
    f.combat.execute({ type: 'action', actionId: 'spell_hypnotic_pattern', point: { x: 9, y: 4 } });
    const out = (c: Creature): boolean => c.conditions.some((x) => x.condition === 'incapacitated');
    expect(out(a) && out(b)).toBe(true);
    expect(h.resources['_concentration']?.name).toBe('Hypnotic Pattern');
    // damage wakes the one that is hit
    toPlayer(f);
    f.rng.queue = [15, 5, 4, 4, 4];
    f.combat.execute({ type: 'action', actionId: 'spell_eldritch_blast', targetId: 'a' });
    expect(out(a)).toBe(false);
    expect(out(b)).toBe(true);
  });

  it('Fear frightens the foes in the cone that fail the save', () => {
    const h = toCreature(leveled(warlockBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const a = foe({ x: 6, y: 4 }, 'goblin_warrior', 'a');
    const b = foe({ x: 7, y: 4 }, 'goblin_warrior', 'b');
    const f = fight(h, [a, b]);
    f.rng.queue = [1, 1];
    f.combat.execute({ type: 'action', actionId: 'spell_fear', point: { x: 7, y: 4 } });
    expect(a.conditions.some((x) => x.condition === 'frightened')).toBe(true);
    expect(b.conditions.some((x) => x.condition === 'frightened')).toBe(true);
  });
});

describe('the casters open with control', () => {
  it('the Warlock commands the most dangerous foes of a hard fight on its first turn', () => {
    const h = toCreature(leveled(warlockBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const ogre = instantiateMonster(MONSTERS.find((m) => m.id === 'ogre') as NonNullable<ReturnType<typeof MONSTERS.find>>, 'ogre', { x: 8, y: 4 });
    ogre.abilities = { ...ogre.abilities, wis: 1 };
    const gob = foe({ x: 8, y: 3 }, 'goblin_warrior', 'g1');
    const gob2 = foe({ x: 8, y: 5 }, 'goblin_warrior', 'g2');
    for (const g of [gob, gob2]) g.actions = g.actions.map((x) => ({ ...x, damage: [{ dice: '1d4', type: 'slashing' as const }] }));
    const f = fight(h, [ogre, gob, gob2]);
    const cmd = warlockCommand(f.combat, h, arena);
    // Three foes together: the pattern (a whole group) or Command on the ogre first; never a blast.
    expect(['spell_command', 'spell_hypnotic_pattern']).toContain((cmd as { actionId: string }).actionId);
  });

  it('the Warlock commands a lone brute that hits hard (and blasts one that does not)', () => {
    const h = toCreature(leveled(warlockBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const ogre = instantiateMonster(MONSTERS.find((m) => m.id === 'ogre') as NonNullable<ReturnType<typeof MONSTERS.find>>, 'ogre', { x: 8, y: 4 });
    ogre.abilities = { ...ogre.abilities, wis: 1 };
    ogre.actions = ogre.actions.map((x) => (x.damage ? { ...x, damage: [{ dice: '6d10', type: x.damage[0]?.type ?? 'bludgeoning' }] } : x));
    const f = fight(h, [ogre]);
    // Command, or Suggestion (a 2nd-level spell that sends it for the way out: worth more, and it ends the fight).
    const cmd = warlockCommand(f.combat, h, arena);
    expect(cmd).toMatchObject({ type: 'action', targetId: 'ogre' });
    expect(['spell_command', 'spell_suggestion']).toContain((cmd as { actionId: string }).actionId);
  });

  it('the Warlock does not spend its slots on a lone weakling', () => {
    const h = toCreature(leveled(warlockBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const rat = foe({ x: 8, y: 4 }, 'goblin_warrior', 'g');
    rat.actions = rat.actions.map((x) => ({ ...x, damage: [{ dice: '1d2', type: 'slashing' as const }], multiattack: undefined }));
    const f = fight(h, [rat]);
    const cmd = warlockCommand(f.combat, h, arena);
    expect(cmd).not.toMatchObject({ actionId: 'spell_command' });
  });

  it('a control spell is weighed against the foe\'s save: a creature that passes every save is not the pick', () => {
    const h = toCreature(leveled(warlockBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const ogre = instantiateMonster(MONSTERS.find((m) => m.id === 'ogre') as NonNullable<ReturnType<typeof MONSTERS.find>>, 'ogre', { x: 8, y: 4 });
    ogre.abilities = { ...ogre.abilities, wis: 30 };
    ogre.saveProficiencies = ['wis'];
    const gob = foe({ x: 8, y: 3 }, 'goblin_warrior', 'g1');
    const f = fight(h, [ogre, gob]);
    const cmd = controlCommand(f.combat, h, [ogre, gob], 5, { hexIsHeld: false, allowed: ['command'] });
    expect(cmd === null || (cmd as { targetId?: string }).targetId !== 'ogre').toBe(true);
  });

  it('does not give up a concentration spell (Spirit Guardians, a summon) for Hold Person', () => {
    const h = toCreature(leveled(clericBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const f = fight(h, [foe({ x: 6, y: 4 }, 'goblin_warrior', 'g1'), foe({ x: 6, y: 5 }, 'goblin_warrior', 'g2')]);
    h.resources['_concentration'] = { name: 'Spirit Guardians', current: 5, max: 0, refresh: 'longRest' };
    const cmd = controlCommand(f.combat, h, f.combat.creatures().filter((c) => c.faction === 'enemy'), 0, { allowed: ['hold_person'] });
    expect(cmd).toBeNull();
  });

  it('the Cleric opens a fight against one dangerous foe with a control spell, not Spirit Guardians', () => {
    const h = toCreature(leveled(clericBuild('a'), 5), HERO_AT);
    h.maxHp = h.hp = 100;
    const ogre = instantiateMonster(MONSTERS.find((m) => m.id === 'ogre') as NonNullable<ReturnType<typeof MONSTERS.find>>, 'ogre', { x: 8, y: 4 });
    ogre.abilities = { ...ogre.abilities, wis: 1, con: 1 };
    const f = fight(h, [ogre]);
    // Off by default (measured: it costs the Cleric clears); on, it opens with a control spell on the one big foe.
    expect(clericCommand(f.combat, h)).not.toMatchObject({ targetId: 'ogre', actionId: 'spell_command' });
    CONTROL_TUNING.cleric = true;
    try {
      const cmd = clericCommand(f.combat, h);
      expect(cmd).toMatchObject({ type: 'action', targetId: 'ogre' });
      expect(['spell_command', 'spell_blindness_deafness']).toContain((cmd as { actionId: string }).actionId);
    } finally {
      CONTROL_TUNING.cleric = false;
    }
  });

  it('threatOf is the damage of the foe\'s best turn', () => {
    const ogre = instantiateMonster(MONSTERS.find((m) => m.id === 'ogre') as NonNullable<ReturnType<typeof MONSTERS.find>>, 'o', { x: 1, y: 1 });
    expect(threatOf(ogre)).toBeGreaterThan(8);
    ogre.actions = [];
    expect(threatOf(ogre)).toBe(0);
  });
});
