import { describe, expect, it } from 'vitest';
import { rangerBuild } from '../balance/builds';
import type { CombatApi, Creature, GameEvent, GridPos, MonsterDef, PlayerCharacter } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { applyLevelUp, createCharacter, previewLevelUp, suggestedLevelChoices, toCreature } from './character';
import { RANGER, preparedAt } from './classes';
import { createCombat } from './combat';
import { hasCondition } from './conditions';
import { instantiateMonster } from './monster';
import { simulateOne } from './sim';
import { spellCommand } from './spellPolicy';
import { concentratingOn, getSpell } from './spells';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

function ranger(level: number, kit = 'a'): PlayerCharacter {
  let p = createCharacter(rangerBuild(kit));
  while (p.level < level && previewLevelUp(p)) p = applyLevelUp(p, suggestedLevelChoices(p));
  return p;
}

const arena = createOpenRoomNav(20, 9);
const wolf = MONSTERS.find((m) => m.id === 'wolf') as MonsterDef;

interface Fight {
  combat: CombatApi;
  h: Creature;
  foes: Creature[];
  rng: ScriptedRng;
  events: GameEvent[];
}

/** A Ranger at (3,4) and motionless wolves (no actions, speed 0 unless `speed`) at the given cells. */
function setup(level: number, at: GridPos[], speed = 0, kit = 'a'): Fight {
  const h = toCreature(ranger(level, kit), { x: 3, y: 4 });
  h.maxHp = h.hp = 400;
  const foes = at.map((p, i) => {
    const c = instantiateMonster(wolf, `f${i}`, p);
    c.ac = 1;
    c.maxHp = c.hp = 300;
    c.actions = [];
    c.speed = speed;
    return c;
  });
  const rng = new ScriptedRng(11);
  const combat = createCombat([h, ...foes], arena, rng, {});
  const f: Fight = { combat, h, foes, rng, events: [...combat.begin()] };
  until(f, 'player');
  return f;
}
function until(f: Fight, id: string): void {
  for (let i = 0; i < 40 && f.combat.activeId !== id && !f.combat.isOver; i++) f.events.push(...f.combat.execute({ type: 'endTurn' }));
}
const run = (f: Fight, c: Parameters<CombatApi['execute']>[0]): GameEvent[] => {
  const ev = f.combat.execute(c);
  f.events.push(...ev);
  return ev;
};
const cast = (f: Fight, id: string, point?: GridPos): GameEvent[] => run(f, point ? { type: 'action', actionId: id, point } : { type: 'action', actionId: id });
const walk = (f: Fight, ...xs: number[]): GameEvent[] => run(f, { type: 'move', path: xs.map((x) => ({ x, y: 4 })) });
const saves = (ev: GameEvent[], id: string): number => ev.filter((e) => e.type === 'saveRoll' && e.creatureId === id).length;
const hp = (f: Fight, i: number): number => (f.foes[i] as Creature).hp;
const FAIL5D8 = [1, 8, 8, 8, 8, 8];
const SAVE5D8 = [20, 8, 8, 8, 8, 8];

describe('Conjure Woodland Beings', () => {
  it('data: level 4, Wisdom save for half, 5d8 force, +1d8 per slot level', () => {
    const s = getSpell('conjure_woodland_beings');
    expect(s).toMatchObject({ level: 4, concentration: true, save: { ability: 'wis', halfOnSave: true }, damage: [{ dice: '5d8', type: 'force' }], upcast: { dice: 1 } });
  });

  it('failed save: full damage; successful save: half (the caster walks the ring over an enemy)', () => {
    const a = setup(13, [{ x: 8, y: 4 }]);
    cast(a, 'spell_conjure_woodland_beings');
    a.rng.queue = [...FAIL5D8];
    walk(a, 4, 5, 6);
    expect(hp(a, 0)).toBe(300 - 40);
    const b = setup(13, [{ x: 8, y: 4 }]);
    cast(b, 'spell_conjure_woodland_beings');
    b.rng.queue = [...SAVE5D8];
    walk(b, 4, 5, 6);
    expect(hp(b, 0)).toBe(300 - 20);
  });

  it('once per creature per turn', () => {
    const f = setup(13, [{ x: 7, y: 4 }]);
    cast(f, 'spell_conjure_woodland_beings');
    f.rng.queue = [...FAIL5D8, ...FAIL5D8];
    const ev = [...walk(f, 4, 5), ...walk(f, 4), ...walk(f, 5)];
    expect(saves(ev, 'f0')).toBe(1);
  });

  it('trigger: an enemy that ends its turn inside, and one that walks in on its own move (once per turn between them)', () => {
    const f = setup(13, [{ x: 5, y: 4 }]);
    cast(f, 'spell_conjure_woodland_beings');
    f.rng.queue = [...FAIL5D8];
    const before = f.events.length;
    until(f, 'f0');
    run(f, { type: 'endTurn' });
    expect(saves(f.events.slice(before), 'f0')).toBe(1);
    expect(hp(f, 0)).toBe(300 - 40);

    const g = setup(13, [{ x: 8, y: 4 }], 6);
    cast(g, 'spell_conjure_woodland_beings');
    until(g, 'f0');
    g.rng.queue = [...FAIL5D8];
    const mark = g.events.length;
    walk(g, 7, 6, 5);
    expect(saves(g.events.slice(mark), 'f0')).toBe(1);
    run(g, { type: 'endTurn' });
    expect(saves(g.events.slice(mark), 'f0')).toBe(1);
    expect(hp(g, 0)).toBe(300 - 40);
  });

  it('bonus-action Disengage while it is up', () => {
    const f = setup(13, [{ x: 12, y: 4 }]);
    expect(f.h.actions.some((a) => a.id === 'conjure_disengage')).toBe(false);
    cast(f, 'spell_conjure_woodland_beings');
    const d = f.combat.availableActions().find((a) => a.id === 'conjure_disengage');
    expect(d).toMatchObject({ cost: 'bonus', effects: ['disengage'] });
    run(f, { type: 'action', actionId: 'conjure_disengage' });
    expect(hasCondition(f.h, 'disengaged')).toBe(true);
    expect(f.combat.turn.actionUsed).toBe(true);
  });

  it('the bonus Disengage is gone when another concentration spell replaces it', () => {
    const f = setup(17, [{ x: 12, y: 4 }]);
    cast(f, 'spell_conjure_woodland_beings');
    run(f, { type: 'endTurn' });
    until(f, 'player');
    run(f, { type: 'action', actionId: 'spell_stoneskin', targetId: 'player' });
    expect(concentratingOn(f.h)).toBe('Stoneskin');
    expect(f.h.actions.some((a) => a.id === 'conjure_disengage')).toBe(false);
  });

  it('upcast: +1d8 per slot level above 4 (a 5th-level slot when the 4th are spent)', () => {
    const f = setup(17, [{ x: 8, y: 4 }]);
    (f.h.resources['slot4'] as { current: number }).current = 0;
    cast(f, 'spell_conjure_woodland_beings');
    f.rng.queue = [1, 8, 8, 8, 8, 8, 8];
    walk(f, 4, 5, 6);
    expect(hp(f, 0)).toBe(300 - 48);
  });

  it('Ranger: prepared at class level 13 and on the bar (three spell buttons at most)', () => {
    const at = (lv: number): string[] => preparedAt(RANGER, lv).map((p) => p.spellId);
    expect(at(12)).not.toContain('conjure_woodland_beings');
    expect(at(13)).toContain('conjure_woodland_beings');
    expect(preparedAt(RANGER, 13).find((p) => p.spellId === 'conjure_woodland_beings')?.bar).toBe(true);
    const bar = toCreature(ranger(13), { x: 3, y: 4 }).actions.filter((a) => a.id.startsWith('spell_') && a.menu !== 'more').map((a) => a.id);
    expect(bar.sort()).toEqual(['spell_conjure_animals', 'spell_conjure_woodland_beings', 'spell_cure_wounds']);
  });
});

describe("Hunter's Mark and the conjurations", () => {
  const markSet = (ev: GameEvent[]): boolean => ev.some((e) => e.type === 'mark' && e.state === 'set');
  const attack = (f: Fight): GameEvent[] => {
    const a = f.h.actions.find((x) => x.attack && x.targeting.kind === 'creature' && f.combat.canUse(x.id).ok && f.combat.validTargets(x.id).includes('f0'));
    expect(a).toBeDefined();
    return run(f, { type: 'action', actionId: (a as { id: string }).id, targetId: 'f0' });
  };

  it("Skadi's blessing: the mark needs no concentration and stands beside Conjure Animals", () => {
    const f = setup(9, [{ x: 4, y: 4 }]);
    f.h.resources['_markFree'] = { name: 'markFree', current: 0, max: 0, refresh: 'longRest' };
    cast(f, 'spell_conjure_animals', { x: 3, y: 3 });
    run(f, { type: 'endTurn' });
    until(f, 'player');
    const ev = attack(f);
    expect(markSet(ev)).toBe(true);
    expect(concentratingOn(f.h)).toBe('Conjure Animals');
  });

  it('with no concentration the mark is used as before', () => {
    const f = setup(13, [{ x: 4, y: 4 }]);
    expect(markSet(attack(f))).toBe(true);
  });
});

describe('Conjure Animals', () => {
  it('data: level 3, Dexterity save, 3d10 slashing on a failure only, +1d10 per level', () => {
    expect(getSpell('conjure_animals')).toMatchObject({ level: 3, save: { ability: 'dex', halfOnSave: false }, damage: [{ dice: '3d10', type: 'slashing' }], upcast: { dice: 1 } });
  });

  it('failed save: full damage, success: none', () => {
    const a = setup(9, [{ x: 8, y: 4 }]);
    cast(a, 'spell_conjure_animals', { x: 13, y: 4 });
    a.rng.queue = [1, 10, 10, 10];
    run(a, { type: 'endTurn' });
    until(a, 'player');
    expect(hp(a, 0)).toBe(300 - 30);
    expect(concentratingOn(a.h)).toBe('Conjure Animals');
    const b = setup(9, [{ x: 8, y: 4 }]);
    cast(b, 'spell_conjure_animals', { x: 13, y: 4 });
    b.rng.queue = [20, 10, 10, 10];
    run(b, { type: 'endTurn' });
    until(b, 'player');
    expect(hp(b, 0)).toBe(300);
  });

  it('triggers: walks into the ring or ends its turn there, once per turn', () => {
    // The pack sits at (14,4); the wolf at (19,4) walks into its ring at (16,4).
    const f = setup(9, [{ x: 19, y: 4 }], 6);
    cast(f, 'spell_conjure_animals', { x: 14, y: 4 });
    until(f, 'f0');
    expect(hp(f, 0)).toBe(300);
    f.rng.queue = [1, 10, 10, 10];
    const mark = f.events.length;
    walk(f, 18, 17, 16);
    expect(saves(f.events.slice(mark), 'f0')).toBe(1);
    run(f, { type: 'endTurn' });
    expect(saves(f.events.slice(mark), 'f0')).toBe(1);
    expect(hp(f, 0)).toBe(300 - 30);
  });

  it("the pack moves by itself at the START of the caster's turn (not when the caster walks), once, and strikes what it reaches", () => {
    const f = setup(9, [{ x: 8, y: 4 }, { x: 8, y: 5 }]);
    cast(f, 'spell_conjure_animals', { x: 14, y: 4 });
    f.rng.queue = [1, 10, 10, 10, 1, 10, 10, 10];
    const moved = (ev: GameEvent[]): number => ev.filter((e) => e.type === 'feature' && e.id === 'packMoves').length;
    expect(moved([...walk(f, 4), ...walk(f, 3)])).toBe(0);
    run(f, { type: 'endTurn' });
    expect(moved(f.events)).toBe(0);
    const start = f.events.length;
    until(f, 'player');
    const ev = f.events.slice(start);
    expect(moved(ev)).toBe(1);
    expect(f.combat.activeId).toBe('player');
    expect(hp(f, 0)).toBe(300 - 30);
    expect(hp(f, 1)).toBe(300 - 30);
  });

  it('the pack must be placed in an unoccupied cell', () => {
    const f = setup(9, [{ x: 8, y: 4 }]);
    expect(() => cast(f, 'spell_conjure_animals', { x: 8, y: 4 })).toThrow();
  });

  it('upcast: +1d10 per slot level above 3 (a 4th-level slot when the 3rd are spent)', () => {
    const f = setup(13, [{ x: 8, y: 4 }]);
    (f.h.resources['slot3'] as { current: number }).current = 0;
    cast(f, 'spell_conjure_animals', { x: 13, y: 4 });
    f.rng.queue = [1, 10, 10, 10, 10];
    run(f, { type: 'endTurn' });
    until(f, 'player');
    expect(hp(f, 0)).toBe(300 - 40);
  });

  it('Ranger: prepared at class level 9 and on the bar', () => {
    expect(preparedAt(RANGER, 8).map((p) => p.spellId)).not.toContain('conjure_animals');
    expect(preparedAt(RANGER, 9).find((p) => p.spellId === 'conjure_animals')?.bar).toBe(true);
  });
});

describe('the scripted Ranger conjures at the start of a fight', () => {
  const wolves = (n: number): MonsterDef[] => Array.from({ length: n }, () => wolf);
  const cast1 = (events: GameEvent[], id: string): boolean => events.some((e) => e.type === 'actionUsed' && e.actionId === id);

  it('level 13: Woodland Beings for a close fighter (Twin Blades), Conjure Animals for the bow Ranger; level 9: Animals; not against one wolf', () => {
    expect(cast1(simulateOne(ranger(13, 'b'), wolves(3), 2).events, 'spell_conjure_woodland_beings')).toBe(true);
    expect(cast1(simulateOne(ranger(13), wolves(3), 2).events, 'spell_conjure_animals')).toBe(true);
    expect(cast1(simulateOne(ranger(13), wolves(3), 2).events, 'spell_conjure_woodland_beings')).toBe(false);
    expect(cast1(simulateOne(ranger(9), wolves(3), 2).events, 'spell_conjure_animals')).toBe(true);
    expect(cast1(simulateOne(ranger(13, 'b'), wolves(1), 2).events, 'spell_conjure_woodland_beings')).toBe(false);
  });

  it('preference: Woodland Beings while 4th-level slots remain, then Conjure Animals, then neither', () => {
    const pick = (drain: string[]): string | undefined => {
      const f = setup(13, [{ x: 8, y: 4 }, { x: 9, y: 4 }], 0, 'b');
      for (const k of drain) (f.h.resources[k] as { current: number }).current = 0;
      const c = spellCommand(f.combat, f.h);
      return c && c.type === 'action' ? c.actionId : undefined;
    };
    expect(pick([])).toBe('spell_conjure_woodland_beings');
    expect(pick(['slot4'])).toBe('spell_conjure_animals');
    expect(pick(['slot3', 'slot4']) ?? '').not.toMatch(/conjure/);
  });
});

describe('Conjure Elemental (house rule: the Ranger has it)', () => {
  const spiritAt = (f: Fight): GridPos | undefined => [...f.events].reverse().find((e): e is Extract<GameEvent, { type: 'feature' }> => e.type === 'feature' && (e.id === 'spiritMoves' || e.id === 'spiritAppears'))?.at;
  const FAIL8D8 = [1, 8, 8, 8, 8, 8, 8, 8, 8];
  const label = (f: Fight): string | undefined => f.events.find((e): e is Extract<GameEvent, { type: 'feature' }> => e.type === 'feature' && e.id === 'spiritAppears')?.label;
  const held = (f: Fight, i: number): boolean => hasCondition(f.foes[i] as Creature, 'restrained');
  /** Index of the wolf the spirit holds (whichever of the two acts first), -1 when none. */
  const heldIdx = (f: Fight): number => f.foes.findIndex((c) => hasCondition(c, 'restrained'));
  /** Cast next to both wolves and let both take their turn: the first to act is caught, the second is not. */
  function holdF0(): Fight {
    const f = setup(17, [{ x: 8, y: 4 }, { x: 8, y: 5 }]);
    cast(f, 'spell_conjure_elemental', { x: 9, y: 4 });
    f.rng.queue = [...FAIL8D8];
    run(f, { type: 'endTurn' });
    until(f, 'player');
    return f;
  }

  it('data: level 5, Dexterity save, 8d8, +1d8 per slot level, concentration', () => {
    expect(getSpell('conjure_elemental')).toMatchObject({ level: 5, concentration: true, save: { ability: 'dex' }, damage: [{ dice: '8d8' }], upcast: { dice: 1 }, targeting: { range: 12 } });
  });

  it('a foe starting its turn next to the spirit: failed save is 8d8 and Restrained', () => {
    const f = holdF0();
    const k = heldIdx(f);
    expect(k).toBeGreaterThanOrEqual(0);
    expect(hp(f, k)).toBe(300 - 64);
    expect(concentratingOn(f.h)).toBe('Conjure Elemental');
  });

  it('the spirit holds only one creature: no save for the next foe while it holds one', () => {
    const f = holdF0();
    const k = heldIdx(f);
    const other = 1 - k;
    expect(saves(f.events, `f${other}`)).toBe(0);
    expect(hp(f, other)).toBe(300);
    expect(held(f, other)).toBe(false);
  });

  it('the held creature repeats the save each turn: fail 4d8 and still held, success it is free', () => {
    const f = holdF0();
    const k = heldIdx(f);
    // A Restrained creature saves Dexterity with disadvantage: two d20s are rolled.
    f.rng.queue = [1, 1, 8, 8, 8, 8];
    run(f, { type: 'endTurn' });
    until(f, 'player');
    expect(hp(f, k)).toBe(300 - 64 - 32);
    expect(held(f, k)).toBe(true);
    f.rng.queue = [20, 20];
    run(f, { type: 'endTurn' });
    until(f, 'player');
    expect(held(f, k)).toBe(false);
    expect(hp(f, k)).toBe(300 - 64 - 32);
  });

  it('the hold ends with the spell', () => {
    const f = holdF0();
    expect(heldIdx(f)).toBeGreaterThanOrEqual(0);
    run(f, { type: 'action', actionId: 'spell_stoneskin', targetId: 'player' });
    expect(concentratingOn(f.h)).toBe('Stoneskin');
    expect(heldIdx(f)).toBe(-1);
  });

  it('a foe that saves is neither hurt nor held', () => {
    const f = setup(17, [{ x: 8, y: 4 }]);
    cast(f, 'spell_conjure_elemental', { x: 9, y: 4 });
    f.rng.queue = [20, 8, 8, 8, 8, 8, 8, 8, 8];
    run(f, { type: 'endTurn' });
    until(f, 'player');
    expect(held(f, 0)).toBe(false);
    expect(hp(f, 0)).toBe(300);
  });

  it('element: the damage type the enemies resist least (fire, then lightning, cold, thunder on ties)', () => {
    const pick = (setFoe: (c: Creature) => void): string | undefined => {
      const f = setup(17, [{ x: 8, y: 4 }]);
      setFoe(f.foes[0] as Creature);
      cast(f, 'spell_conjure_elemental', { x: 12, y: 4 });
      return label(f);
    };
    expect(pick(() => undefined)).toBe('Fire spirit');
    expect(pick((c) => { c.immunities = ['fire']; })).toBe('Air spirit');
    expect(pick((c) => { c.immunities = ['fire']; c.resistances = ['lightning']; })).toBe('Water spirit');
    expect(pick((c) => { c.immunities = ['fire', 'lightning']; c.resistances = ['cold']; })).toBe('Earth spirit');
    expect(pick((c) => { c.vulnerabilities = ['cold']; })).toBe('Water spirit');
  });

  it('upcast: +1d8 on both the first damage and the repeat save (a 6th-level slot)', () => {
    const f = setup(17, [{ x: 8, y: 4 }]);
    (f.h.resources['slot5'] as { current: number }).current = 0;
    f.h.resources['slot6'] = { name: 'Level 6 slots', current: 1, max: 1, refresh: 'longRest' };
    cast(f, 'spell_conjure_elemental', { x: 9, y: 4 });
    f.rng.queue = [1, ...Array(9).fill(8)];
    run(f, { type: 'endTurn' });
    until(f, 'player');
    expect(hp(f, 0)).toBe(300 - 72);
    f.rng.queue = [1, 1, 8, 8, 8, 8, 8];
    run(f, { type: 'endTurn' });
    until(f, 'player');
    expect(hp(f, 0)).toBe(300 - 72 - 40);
  });

  it('automove: at the START of the caster\'s turn the spirit goes next to the most dangerous free enemy and strikes it', () => {
    const f = setup(17, [{ x: 9, y: 4 }, { x: 10, y: 7 }]);
    (f.foes[1] as Creature).level = 3;
    cast(f, 'spell_conjure_elemental', { x: 5, y: 4 });
    expect(spiritAt(f)).toEqual({ x: 5, y: 4 });
    f.rng.queue = [...FAIL8D8];
    run(f, { type: 'endTurn' });
    expect(spiritAt(f)).toEqual({ x: 5, y: 4 });
    until(f, 'player');
    const to = spiritAt(f) as GridPos;
    expect(Math.max(Math.abs(to.x - 10), Math.abs(to.y - 7))).toBe(1);
    expect(hp(f, 1)).toBe(300 - 64);
    expect(hp(f, 0)).toBe(300);
    expect(held(f, 1)).toBe(true);
  });

  it('automove: the spirit stays put while it holds a creature', () => {
    const f = holdF0();
    const before = spiritAt(f);
    (f.foes[1 - heldIdx(f)] as Creature).pos = { x: 18, y: 4 };
    run(f, { type: 'endTurn' });
    until(f, 'player');
    expect(spiritAt(f)).toEqual(before);
    expect(f.events.filter((e) => e.type === 'feature' && e.id === 'spiritMoves').length).toBe(0);
  });

  it('bot preference at fight start: Elemental against a boss or one big enemy, else Beings (close fighter) or Animals (archer)', () => {
    const pick = (kit: string, big: boolean): string | undefined => {
      const f = setup(17, [{ x: 8, y: 4 }, { x: 9, y: 4 }], 0, kit);
      if (big) (f.foes[0] as Creature).level = 2;
      const c = spellCommand(f.combat, f.h);
      return c && c.type === 'action' ? c.actionId : undefined;
    };
    expect(pick('a', true)).toBe('spell_conjure_elemental');
    expect(pick('b', true)).toBe('spell_conjure_elemental');
    expect(pick('a', false)).toBe('spell_conjure_animals');
    expect(pick('b', false)).toBe('spell_conjure_woodland_beings');
  });

  it('Ranger: prepared at class level 17; the bar keeps Cure Wounds and the two highest conjurations', () => {
    const at = (lv: number): string[] => preparedAt(RANGER, lv).map((p) => p.spellId);
    expect(at(16)).not.toContain('conjure_elemental');
    expect(at(17)).toContain('conjure_elemental');
    const bar = (lv: number): string[] => toCreature(ranger(lv), { x: 3, y: 4 }).actions.filter((a) => a.id.startsWith('spell_') && a.menu !== 'more').map((a) => a.id).sort();
    expect(bar(17)).toEqual(['spell_conjure_elemental', 'spell_conjure_woodland_beings', 'spell_cure_wounds']);
    const more = toCreature(ranger(17), { x: 3, y: 4 }).actions.filter((a) => a.id === 'spell_conjure_animals').map((a) => a.menu);
    expect(more).toEqual(['more']);
    expect(bar(13)).toEqual(['spell_conjure_animals', 'spell_conjure_woodland_beings', 'spell_cure_wounds']);
    expect(bar(9)).toEqual(['spell_conjure_animals', 'spell_cure_wounds']);
  });
});
