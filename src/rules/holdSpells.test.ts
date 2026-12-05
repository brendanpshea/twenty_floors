import { describe, expect, it } from 'vitest';
import type { Creature, GameEvent, GridPos, PlayerCharacter } from '../core/types';
import { Rng } from '../core/rng';
import { MONSTERS } from '../data/monsters';
import { warlockBuild } from '../balance/builds';
import { applyLevelUp, createCharacter, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { createCombat } from './combat';
import { controlCommand } from './controlPolicy';
import { instantiateMonster } from './monster';
import { createPartyDriver } from './party';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

/**
 * Suggestion, Banishment and Dominate Beast / Person / Monster (HOUSE RULE: src/rules/combat.ts castHold): saves, immunities, repeat saves, the fight
 * ending with a creature banished or dominated, a banished creature returning, a dominated one fighting its former allies, and the Warlock bot's choice.
 */
const arena = createOpenRoomNav(20, 9);
const HERO_AT: GridPos = { x: 3, y: 4 };

function leveled(level: number): PlayerCharacter {
  let pc = createCharacter(warlockBuild('a'));
  while (pc.level < level && previewLevelUp(pc)) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  return pc;
}

/** A foe with a feeble Wisdom, Charisma and Constitution (a scripted low roll fails its save) and plenty of hit points. */
function foe(at: GridPos, def: string, id: string, hp = 200): Creature {
  const d = MONSTERS.find((m) => m.id === def);
  if (!d) throw new Error(`no monster ${def}`);
  const c = instantiateMonster(d, id, at);
  c.abilities = { ...c.abilities, wis: 1, cha: 1, con: 1 };
  c.saveProficiencies = [];
  c.maxHp = c.hp = hp;
  return c;
}

type Setup = { h: Creature; combat: ReturnType<typeof createCombat>; rng: ScriptedRng };

function start(level: number, others: Creature[], exit?: GridPos): Setup {
  const h = toCreature(leveled(level), HERO_AT);
  h.maxHp = h.hp = 100;
  const rng = new ScriptedRng(5);
  const combat = createCombat([h, ...others], arena, rng as Rng, exit ? { exit } : {});
  combat.begin();
  const driver = createPartyDriver();
  for (let i = 0; i < 40 && combat.activeId !== 'player' && !combat.isOver; i++) driver.playTurn(combat, arena);
  return { h, combat, rng };
}

const logs = (ev: GameEvent[]): string[] => ev.filter((e): e is Extract<GameEvent, { type: 'log' }> => e.type === 'log').map((e) => e.text);
const cast = (s: Setup, spell: string, target: string, roll = [1]): string[] => {
  s.rng.queue = [...roll];
  return logs(s.combat.execute({ type: 'action', actionId: `spell_${spell}`, targetId: target }));
};
/** The hero ends its turn; the foes (and any dominated ally) play on to the hero's next turn. */
function toHero(s: Setup, dice: number[] = []): GameEvent[] {
  const driver = createPartyDriver();
  const out: GameEvent[] = [...s.combat.execute({ type: 'endTurn' })];
  s.rng.queue = [...dice];
  for (let i = 0; i < 40 && s.combat.activeId !== 'player' && !s.combat.isOver; i++) out.push(...driver.playTurn(s.combat, arena));
  return out;
}
const dist = (a: Creature, b: Creature): number => Math.max(Math.abs(a.pos.x - b.pos.x), Math.abs(a.pos.y - b.pos.y));
const blast = (s: Setup, id: string): string[] => {
  s.rng.queue = [15, 5, 4, 4, 4];
  return logs(s.combat.execute({ type: 'action', actionId: 'spell_eldritch_blast', targetId: id }));
};
const LR = { name: 'Legendary Resistance', current: 1, max: 1, refresh: 'longRest' as const };

describe('Suggestion', () => {
  it('a foe that fails the Wisdom save is charmed, heads for the way out and never attacks', () => {
    const w = foe({ x: 5, y: 4 }, 'ogre', 'o');
    const other = foe({ x: 6, y: 6 }, 'ogre', 'x');
    const exit = { x: 15, y: 4 };
    const s = start(5, [w, other], exit);
    expect(cast(s, 'suggestion', 'o')).toContain(`${w.name} heads for the way out.`);
    expect(w.conditions.some((x) => x.condition === 'charmed')).toBe(true);
    expect(s.h.resources['_concentration']?.name).toBe('Suggestion');
    const before = Math.max(Math.abs(w.pos.x - exit.x), Math.abs(w.pos.y - exit.y));
    const events = toHero(s);
    expect(Math.max(Math.abs(w.pos.x - exit.x), Math.abs(w.pos.y - exit.y))).toBeLessThan(before);
    expect(events.some((e) => e.type === 'damage' && e.sourceId === 'o')).toBe(false);
  });

  it('on reaching the way out it leaves the dungeon, and is defeated when the fight ends', () => {
    const w = foe({ x: 8, y: 4 }, 'ogre', 'o');
    const other = foe({ x: 6, y: 6 }, 'goblin_warrior', 'x', 1);
    const s = start(5, [w, other], { x: 10, y: 4 });
    cast(s, 'suggestion', 'o');
    const text = logs(toHero(s));
    expect(text).toContain(`${w.name} leaves the dungeon.`);
    expect(w.away).toBe(true);
    s.rng.queue = [20, 5, 5, 5, 5];
    s.combat.execute({ type: 'action', actionId: 'spell_eldritch_blast', targetId: 'x' });
    expect(s.combat.isOver).toBe(true);
    expect(w.dead).toBe(true);
  });

  it('a foe still walking when the others fall counts as overcome: the fight ends and it is gone', () => {
    const w = foe({ x: 5, y: 4 }, 'ogre', 'o');
    const s = start(5, [w]);
    cast(s, 'suggestion', 'o');
    expect(s.combat.isOver).toBe(true);
    expect(s.combat.winner).toBe('player');
    expect(w.dead).toBe(true);
  });

  it('with no way out it walks away from the party', () => {
    const w = foe({ x: 5, y: 4 }, 'ogre', 'o');
    const other = foe({ x: 6, y: 6 }, 'ogre', 'x');
    const s = start(5, [w, other]);
    cast(s, 'suggestion', 'o');
    const before = dist(w, s.h);
    toHero(s);
    expect(dist(w, s.h)).toBeGreaterThan(before);
  });

  it('a creature immune to being charmed is untouched; a high Wisdom resists', () => {
    const immune = foe({ x: 5, y: 4 }, 'ogre', 'z');
    immune.conditionImmunities = ['charmed'];
    const strong = foe({ x: 5, y: 5 }, 'ogre', 's');
    strong.abilities = { ...strong.abilities, wis: 30 };
    const s = start(5, [immune, strong]);
    expect(cast(s, 'suggestion', 'z').some((t) => /cannot be charmed/.test(t))).toBe(true);
    expect(immune.resources['_suggested']).toBeUndefined();
    toHero(s);
    cast(s, 'suggestion', 's', [10]);
    expect(strong.resources['_suggested']).toBeUndefined();
  });

  it('Legendary Resistance can turn the failed save', () => {
    const boss = foe({ x: 5, y: 4 }, 'ogre', 'b');
    boss.resources['legendaryResistance'] = { ...LR };
    const s = start(5, [boss]);
    expect(cast(s, 'suggestion', 'b').some((t) => /Legendary Resistance/.test(t))).toBe(true);
    expect(boss.resources['_suggested']).toBeUndefined();
  });

  it('ends when the caster deals it damage, but a hit on another foe leaves it walking away', () => {
    const a = foe({ x: 6, y: 4 }, 'ogre', 'a');
    const b = foe({ x: 6, y: 5 }, 'ogre', 'b');
    const s = start(5, [a, b]);
    cast(s, 'suggestion', 'a');
    toHero(s);
    blast(s, 'b');
    expect(a.resources['_suggested']).toBeDefined();
    expect(a.conditions.some((x) => x.condition === 'charmed')).toBe(true);
    toHero(s);
    expect(blast(s, 'a').some((t) => /shakes off the suggestion/.test(t))).toBe(true);
    expect(a.resources['_suggested']).toBeUndefined();
    expect(a.conditions.some((x) => x.condition === 'charmed')).toBe(false);
  });

  it('ends when concentration breaks', () => {
    const a = foe({ x: 6, y: 4 }, 'ogre', 'a');
    const s = start(5, [a, foe({ x: 12, y: 6 }, 'ogre', 'x')]);
    cast(s, 'suggestion', 'a');
    toHero(s);
    s.combat.execute({ type: 'action', actionId: 'spell_hypnotic_pattern', point: { x: 12, y: 6 } });
    expect(a.resources['_suggested']).toBeUndefined();
  });
});

describe('Banishment', () => {
  it('a foe that fails the Charisma save vanishes: untargetable, no turns', () => {
    const a = foe({ x: 6, y: 4 }, 'ogre', 'a');
    const b = foe({ x: 6, y: 5 }, 'goblin_warrior', 'b');
    const s = start(7, [a, b]);
    expect(cast(s, 'banishment', 'a')).toContain(`${a.name} vanishes.`);
    expect(a.away).toBe(true);
    expect(s.combat.validTargets('spell_eldritch_blast')).not.toContain('a');
    const events = toHero(s);
    expect(events.some((e) => e.type === 'turnStart' && e.creatureId === 'a')).toBe(false);
  });

  it('returns when concentration breaks, in the nearest free cell if its own is taken', () => {
    const a = foe({ x: 6, y: 4 }, 'ogre', 'a');
    const b = foe({ x: 9, y: 5 }, 'ogre', 'b');
    const s = start(7, [a, b]);
    cast(s, 'banishment', 'a');
    b.pos = { x: 6, y: 4 };
    toHero(s);
    const text = logs(s.combat.execute({ type: 'action', actionId: 'spell_hypnotic_pattern', point: { x: 9, y: 5 } }));
    expect(text.some((t) => /returns/.test(t))).toBe(true);
    expect(a.away).toBeUndefined();
    expect(a.pos).not.toEqual(b.pos);
    expect(dist(a, { pos: { x: 6, y: 4 } } as Creature)).toBeLessThanOrEqual(2);
  });

  it('the fight is won when the others fall, and the banished foe is gone for good', () => {
    const a = foe({ x: 6, y: 4 }, 'ogre', 'a');
    const b = foe({ x: 6, y: 5 }, 'goblin_warrior', 'b', 1);
    const s = start(7, [a, b]);
    cast(s, 'banishment', 'a');
    toHero(s);
    s.rng.queue = [20, 5, 5, 5, 5];
    s.combat.execute({ type: 'action', actionId: 'spell_eldritch_blast', targetId: 'b' });
    expect(s.combat.isOver).toBe(true);
    expect(s.combat.winner).toBe('player');
    expect(a.dead).toBe(true);
    expect(a.away).toBeUndefined();
  });

  it('a lone banished foe ends the fight too', () => {
    const a = foe({ x: 6, y: 4 }, 'ogre', 'a');
    const s = start(7, [a]);
    cast(s, 'banishment', 'a');
    expect(s.combat.isOver).toBe(true);
    expect(s.combat.winner).toBe('player');
  });

  it('a slot above 4th banishes one more creature; a high Charisma resists', () => {
    const a = foe({ x: 6, y: 4 }, 'ogre', 'a');
    const b = foe({ x: 6, y: 5 }, 'ogre', 'b');
    const c = foe({ x: 7, y: 3 }, 'ogre', 'c');
    c.abilities = { ...c.abilities, cha: 30 };
    const s = start(9, [a, b, c]);
    cast(s, 'banishment', 'a', [1, 1, 3]);
    expect([a, b, c].filter((x) => x.away).length).toBeGreaterThanOrEqual(1);
    expect(c.away).toBeUndefined();
  });

  it('Legendary Resistance saves against it', () => {
    const boss = foe({ x: 5, y: 4 }, 'ogre', 'b');
    boss.resources['legendaryResistance'] = { ...LR };
    const s = start(7, [boss, foe({ x: 6, y: 5 }, 'ogre', 'x')]);
    cast(s, 'banishment', 'b');
    expect(boss.away).toBeUndefined();
  });
});

describe('Dominate', () => {
  it('Dominate Person turns a humanoid to the hero\'s side; it attacks its former allies on its own turn', () => {
    const a = foe({ x: 6, y: 4 }, 'bandit', 'a');
    const b = foe({ x: 7, y: 4 }, 'ogre', 'b');
    const s = start(9, [a, b]);
    expect(cast(s, 'dominate_person', 'a')).toContain(`${a.name} fights for you.`);
    expect(a.faction).toBe('ally');
    expect(a.conditions.some((x) => x.condition === 'charmed')).toBe(true);
    const bHp = b.hp;
    const events = toHero(s, [18, 18, 18, 18, 18, 18]);
    expect(events.some((e) => e.type === 'damage' && e.sourceId === 'a' && e.targetId === 'b')).toBe(true);
    expect(b.hp).toBeLessThan(bHp);
  });

  it('Dominate Person works on humanoids only; Dominate Beast on beasts only', () => {
    const s = start(9, [foe({ x: 6, y: 4 }, 'wolf', 'w')]);
    expect(cast(s, 'dominate_person', 'w').some((t) => /no effect/.test(t))).toBe(true);
    expect((s.combat.creature('w') as Creature).faction).toBe('enemy');
    const s2 = start(7, [foe({ x: 6, y: 4 }, 'wolf', 'w'), foe({ x: 6, y: 5 }, 'bandit', 'p')]);
    expect(cast(s2, 'dominate_beast', 'p').some((t) => /no effect/.test(t))).toBe(true);
    toHero(s2);
    cast(s2, 'dominate_beast', 'w');
    expect((s2.combat.creature('w') as Creature).faction).toBe('ally');
  });

  it('respects immunity to charm and Legendary Resistance; the save has advantage', () => {
    const imm = foe({ x: 6, y: 4 }, 'bandit', 'i');
    imm.conditionImmunities = ['charmed'];
    const s = start(9, [imm]);
    cast(s, 'dominate_person', 'i');
    expect(imm.faction).toBe('enemy');
    // Dominate Monster is an 8th-level Mystic Arcanum at class level 15.
    const lr = foe({ x: 6, y: 5 }, 'ogre', 'l');
    lr.resources['legendaryResistance'] = { ...LR };
    const s2 = start(15, [lr]);
    cast(s2, 'dominate_monster', 'l');
    expect(lr.faction).toBe('enemy');
    expect(lr.resources['legendaryResistance']?.current).toBe(0);
    // Advantage: a low first die does not fail a creature whose second die is high.
    const hi = foe({ x: 6, y: 4 }, 'bandit', 'h');
    hi.abilities = { ...hi.abilities, wis: 14 };
    const s3 = start(9, [hi]);
    cast(s3, 'dominate_person', 'h', [1, 20]);
    expect(hi.faction).toBe('enemy');
  });

  it('repeats the save each time the dominated creature takes damage', () => {
    const a = foe({ x: 6, y: 4 }, 'bandit', 'a');
    const b = foe({ x: 7, y: 4 }, 'ogre', 'b');
    const s = start(9, [a, b]);
    cast(s, 'dominate_person', 'a');
    a.abilities = { ...a.abilities, wis: 30 };
    const events = toHero(s, [20, 20, 20, 20]);
    const hurt = events.findIndex((e) => e.type === 'damage' && e.targetId === 'a');
    if (hurt >= 0) {
      const save = events.slice(hurt).find((e) => e.type === 'saveRoll' && e.creatureId === 'a');
      expect(save).toBeDefined();
      expect(a.faction).toBe((save as Extract<GameEvent, { type: 'saveRoll' }>).success ? 'enemy' : 'ally');
    }
  });

  it('ends with the concentration: it is an enemy again', () => {
    const a = foe({ x: 6, y: 4 }, 'bandit', 'a');
    const b = foe({ x: 8, y: 4 }, 'ogre', 'b');
    const s = start(9, [a, b]);
    cast(s, 'dominate_person', 'a');
    toHero(s, [1, 1, 1, 1]);
    const text = logs(s.combat.execute({ type: 'action', actionId: 'spell_hypnotic_pattern', point: { x: 8, y: 4 } }));
    expect(text.some((t) => /breaks free/.test(t))).toBe(true);
    expect(a.faction).toBe('enemy');
    expect(a.resources['_dominated']).toBeUndefined();
  });

  it('the fight ends when the non-dominated enemies fall; the dominated one is defeated', () => {
    const a = foe({ x: 6, y: 4 }, 'bandit', 'a');
    const b = foe({ x: 7, y: 4 }, 'goblin_warrior', 'b', 1);
    const s = start(9, [a, b]);
    cast(s, 'dominate_person', 'a');
    toHero(s, [20, 20, 20, 20, 20, 20]);
    if (!s.combat.isOver) {
      s.rng.queue = [20, 5, 5, 5, 5];
      s.combat.execute({ type: 'action', actionId: 'spell_eldritch_blast', targetId: 'b' });
    }
    expect(s.combat.isOver).toBe(true);
    expect(s.combat.winner).toBe('player');
    expect(a.dead).toBe(true);
    expect(a.faction).toBe('enemy');
  });
});

describe('the Warlock bot', () => {
  const ALL = ['banishment', 'dominate_monster', 'dominate_person', 'dominate_beast', 'suggestion'];

  it('removes the most dangerous foe of a hard fight', () => {
    const ogre = foe({ x: 8, y: 4 }, 'ogre', 'ogre');
    const gob = foe({ x: 8, y: 3 }, 'goblin_warrior', 'g1');
    const s = start(9, [ogre, gob]);
    const cmd = controlCommand(s.combat, s.h, [ogre, gob], 5, { hexIsHeld: false, allowed: ALL });
    expect(cmd).toMatchObject({ type: 'action', targetId: 'ogre' });
    expect(['spell_banishment', 'spell_suggestion', 'spell_dominate_beast']).toContain((cmd as { actionId: string }).actionId);
  });

  it('never casts it on a foe its own action can finish this turn', () => {
    const ogre = foe({ x: 8, y: 4 }, 'ogre', 'ogre', 3);
    const s = start(9, [ogre]);
    expect(controlCommand(s.combat, s.h, [ogre], 10, { hexIsHeld: false, allowed: ALL })).toBeNull();
  });

  it('dominates a humanoid captain', () => {
    const boss = foe({ x: 8, y: 4 }, 'bandit_captain', 'cap');
    const s = start(9, [boss]);
    const cmd = controlCommand(s.combat, s.h, [boss], 5, { hexIsHeld: false, allowed: ['dominate_person'] });
    expect(cmd).toMatchObject({ type: 'action', actionId: 'spell_dominate_person', targetId: 'cap' });
  });

  it('skips the charm spells against a creature immune to charm', () => {
    const imm = foe({ x: 8, y: 4 }, 'bandit_captain', 'cap');
    imm.conditionImmunities = ['charmed'];
    const s = start(9, [imm]);
    expect(controlCommand(s.combat, s.h, [imm], 5, { hexIsHeld: false, allowed: ['dominate_person', 'suggestion'] })).toBeNull();
  });
});

describe('Mass Suggestion', () => {
  const massAt = (s: Setup, point: GridPos, roll: number[] = [1, 1, 1, 1, 1, 1]): string[] => {
    s.rng.queue = [...roll];
    return logs(s.combat.execute({ type: 'action', actionId: 'spell_mass_suggestion', point }));
  };

  it('sends a group for the way out with no concentration; each makes its own save', () => {
    const a = foe({ x: 8, y: 3 }, 'ogre', 'a');
    const b = foe({ x: 8, y: 4 }, 'ogre', 'b');
    const c = foe({ x: 8, y: 5 }, 'ogre', 'c');
    c.abilities = { ...c.abilities, wis: 30 };
    const s = start(11, [a, b, c], { x: 14, y: 4 });
    const text = massAt(s, { x: 8, y: 4 }, [1, 1, 10]);
    expect(text.filter((t) => /heads for the way out/.test(t)).length).toBe(2);
    expect(a.resources['_suggested']).toBeDefined();
    expect(c.resources['_suggested']).toBeUndefined();
    expect(s.h.resources['_concentration']).toBeUndefined();
    expect(s.h.resources['arcanum6']?.current).toBe(0);
  });

  it('respects charm immunity, and ends on a creature the party damages (not on the others)', () => {
    const a = foe({ x: 8, y: 3 }, 'ogre', 'a');
    const b = foe({ x: 8, y: 5 }, 'ogre', 'b');
    const imm = foe({ x: 8, y: 4 }, 'ogre', 'i');
    imm.conditionImmunities = ['charmed'];
    const s = start(11, [a, b, imm]);
    massAt(s, { x: 8, y: 4 });
    expect(imm.resources['_suggested']).toBeUndefined();
    expect(a.resources['_suggested'] !== undefined && b.resources['_suggested'] !== undefined).toBe(true);
    toHero(s);
    blast(s, 'a');
    expect(a.resources['_suggested']).toBeUndefined();
    expect(b.resources['_suggested']).toBeDefined();
  });

  it('the bot casts it on a group of dangerous foes', () => {
    const foes = [foe({ x: 8, y: 3 }, 'ogre', 'a'), foe({ x: 8, y: 4 }, 'ogre', 'b'), foe({ x: 8, y: 5 }, 'ogre', 'c')];
    const s = start(11, foes);
    const cmd = controlCommand(s.combat, s.h, foes, 5, { hexIsHeld: false, allowed: ['mass_suggestion'] });
    expect(cmd).toMatchObject({ type: 'action', actionId: 'spell_mass_suggestion' });
  });
});
