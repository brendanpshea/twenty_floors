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

function ranger(level: number): PlayerCharacter {
  let p = createCharacter(rangerBuild('a'));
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
function setup(level: number, at: GridPos[], speed = 0): Fight {
  const h = toCreature(ranger(level), { x: 3, y: 4 });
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

describe("Hunter's Mark and the conjurations (both concentration)", () => {
  const markSet = (ev: GameEvent[]): boolean => ev.some((e) => e.type === 'mark' && e.state === 'set');
  const attack = (f: Fight): GameEvent[] => {
    const a = f.h.actions.find((x) => x.attack && x.targeting.kind === 'creature' && f.combat.canUse(x.id).ok && f.combat.validTargets(x.id).includes('f0'));
    expect(a).toBeDefined();
    return run(f, { type: 'action', actionId: (a as { id: string }).id, targetId: 'f0' });
  };

  it('no mark is cast while Conjure Woodland Beings is up', () => {
    const f = setup(13, [{ x: 4, y: 4 }]);
    cast(f, 'spell_conjure_woodland_beings');
    run(f, { type: 'endTurn' });
    until(f, 'player');
    const ev = attack(f);
    expect(markSet(ev)).toBe(false);
    expect(concentratingOn(f.h)).toBe('Conjure Woodland Beings');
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
    until(a, 'f0');
    expect(hp(a, 0)).toBe(300 - 30);
    expect(concentratingOn(a.h)).toBe('Conjure Animals');
    const b = setup(9, [{ x: 8, y: 4 }]);
    cast(b, 'spell_conjure_animals', { x: 13, y: 4 });
    b.rng.queue = [20, 10, 10, 10];
    run(b, { type: 'endTurn' });
    until(b, 'f0');
    expect(hp(b, 0)).toBe(300);
  });

  it('triggers: walks into the ring or ends its turn there, once per turn', () => {
    // The pack drifts to (14,4) at the end of the caster's turn; the wolf at (19,4) then walks into its ring at (16,4).
    const f = setup(9, [{ x: 19, y: 4 }], 6);
    cast(f, 'spell_conjure_animals', { x: 8, y: 4 });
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

  it("the pack follows the caster's move toward the enemies, once per turn, and strikes what it reaches", () => {
    const f = setup(9, [{ x: 8, y: 4 }, { x: 8, y: 5 }]);
    cast(f, 'spell_conjure_animals', { x: 14, y: 4 });
    f.rng.queue = [1, 10, 10, 10, 1, 10, 10, 10];
    const ev = [...walk(f, 4), ...walk(f, 3)];
    expect(ev.filter((e) => e.type === 'feature' && e.id === 'packMoves').length).toBe(1);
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
    until(f, 'f0');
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

  it('level 13: Woodland Beings; level 9: Conjure Animals; not against one wolf', () => {
    expect(cast1(simulateOne(ranger(13), wolves(3), 2).events, 'spell_conjure_woodland_beings')).toBe(true);
    expect(cast1(simulateOne(ranger(9), wolves(3), 2).events, 'spell_conjure_animals')).toBe(true);
    expect(cast1(simulateOne(ranger(13), wolves(1), 2).events, 'spell_conjure_woodland_beings')).toBe(false);
  });

  it('preference: Woodland Beings while 4th-level slots remain, then Conjure Animals, then neither', () => {
    const pick = (drain: string[]): string | undefined => {
      const f = setup(13, [{ x: 8, y: 4 }, { x: 9, y: 4 }]);
      for (const k of drain) (f.h.resources[k] as { current: number }).current = 0;
      const c = spellCommand(f.combat, f.h);
      return c && c.type === 'action' ? c.actionId : undefined;
    };
    expect(pick([])).toBe('spell_conjure_woodland_beings');
    expect(pick(['slot4'])).toBe('spell_conjure_animals');
    expect(pick(['slot3', 'slot4']) ?? '').not.toMatch(/conjure/);
  });
});
