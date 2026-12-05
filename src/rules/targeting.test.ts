import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Command, Creature, GridPos, MonsterDef, TraitId } from '../core/types';
import { applyLevelUp, createCharacter, suggestedLevelChoices, toCreature } from './character';
import { chooseCommand, provokedBy } from './ai';
import { instantiateMonster } from './monster';
import { scaledDef } from './summon';
import { seeksSoftTarget, creatureTactic } from './tactics';
import { resetItemCatalog, setItemCatalog } from './items';
import { FIXTURE_ITEMS, ScriptedRng, makeBuild, mon, startCombat, melee } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';
import { chebyshev, flagPool } from './util';

beforeAll(() => setItemCatalog(FIXTURE_ITEMS));
afterAll(() => resetItemCatalog());

const nav = createOpenRoomNav(16, 10);

function hero(x: number, y: number): Creature {
  let pc = createCharacter(makeBuild({ speciesId: 'dwarf', backgroundId: 'soldier', choices: { fightingStyle: 'defense', startingKit: 'a' } }));
  while (pc.level < 5) pc = applyLevelUp(pc, suggestedLevelChoices(pc));
  const c = toCreature(pc, { x, y });
  c.ac = 15;
  return c;
}

/** A friend of the hero (a summon or companion): same armor and bulk as the hero, optionally a Guardian. */
function friend(id: string, x: number, y: number, traits: TraitId[] = []): Creature {
  const c = instantiateMonster(mon({ id, name: id, hp: 60, ac: 15, actions: [], traits }), id, { x, y });
  c.faction = 'ally';
  c.hp = c.maxHp = 60;
  return c;
}

function foe(id: string, x: number, y: number, over: Partial<MonsterDef> = {}): Creature {
  const { tactic, ...def } = over;
  const c = instantiateMonster(mon({ id: 'brute_x', name: id, hp: 500, ac: 12, actions: [melee('slam', 5, '2d6+3')], ...def }), id, { x, y });
  c.hp = c.maxHp = 500;
  if (tactic) c.resources[`_tactic_${tactic}`] = flagPool(`tactic_${tactic}`);
  return c;
}

const targetOf = (cmd: Command): string | undefined => (cmd.type === 'action' ? cmd.targetId : undefined);

/** How often each of twelve identical attackers (their own per-round wobble) picks the friend over the hero when both are next to it. */
function friendShare(over: Partial<MonsterDef>, friendTraits: TraitId[]): number {
  let n = 0;
  for (let k = 0; k < 12; k++) {
    const e = foe(`e${k}`, 5, 5, over);
    const h = hero(4, 5);
    const f = friend('buddy', 5, 4, friendTraits);
    const combat = startCombat([h, f, e], nav, new ScriptedRng(3), `e${k}`);
    if (targetOf(chooseCommand(combat, nav)) === 'buddy') n++;
  }
  return n / 12;
}

describe('who a monster hits when it could hit either', () => {
  it('a plain brute favours the Guardian next to it over the hero', () => {
    expect(friendShare({}, ['guardian'])).toBeGreaterThanOrEqual(0.75);
  });

  it('without the trait the hero is hit more often than the friend (the hero keeps a small lift)', () => {
    expect(friendShare({}, [])).toBeLessThan(0.6);
  });

  it('a sharp mind (Intelligence 14+) is not drawn to the Guardian: it still goes for the hero', () => {
    const smart = { abilities: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 } };
    expect(friendShare(smart, ['guardian'])).toBeLessThan(0.4);
  });
});

describe('plain and soft-target monsters', () => {
  it('archers, casters and assassins seek the soft target; a brute or a guard does not', () => {
    const c = (tactic: MonsterDef['tactic']): Creature => foe('t', 1, 1, tactic ? { tactic } : {});
    for (const t of ['archer', 'caster', 'skirmisher', 'lurker', 'leader', 'controller'] as const) expect(seeksSoftTarget(c(t)), t).toBe(true);
    for (const t of ['brute', 'guard'] as const) expect(seeksSoftTarget(c(t)), t).toBe(false);
    expect(creatureTactic(c('brute'))).toBe('brute');
  });

  it('Intelligence 14+ makes any melee monster a soft-target seeker', () => {
    expect(seeksSoftTarget(foe('t', 1, 1, { tactic: 'brute', abilities: { str: 10, dex: 10, con: 10, int: 14, wis: 10, cha: 10 } }))).toBe(true);
  });

  it('a brute that cannot reach anyone walks toward the nearer friend, not round it to the hero', () => {
    const e = foe('e', 12, 5, { tactic: 'brute', speedFt: 30 });
    const h = hero(3, 5);
    const f = friend('buddy', 7, 6, ['guardian']);
    const combat = startCombat([h, f, e], nav, new ScriptedRng(3), 'e');
    const cmd = chooseCommand(combat, nav);
    expect(cmd.type).toBe('move');
    const end = (cmd as Extract<Command, { type: 'move' }>).path.at(-1) as GridPos;
    expect(chebyshev(end, f.pos)).toBeLessThan(chebyshev(end, h.pos));
  });
});

describe('opportunity attacks are weighed', () => {
  it('counts each foe whose reach a walk leaves, and none the walk ends next to', () => {
    const guardian = friend('g', 5, 5);
    guardian.actions = [melee('slam', 5, '1d8')];
    const path: GridPos[] = [{ x: 5, y: 7 }, { x: 5, y: 8 }];
    expect(provokedBy([guardian], { x: 4, y: 6 }, path)).toBe(1);
    expect(provokedBy([guardian], { x: 4, y: 6 }, [{ x: 4, y: 5 }])).toBe(0);
    expect(provokedBy([guardian], { x: 9, y: 9 }, path)).toBe(0);
    expect(provokedBy([guardian], { x: 4, y: 6 }, path, guardian)).toBe(0);
  });

  it('a foe that cannot react (no melee attack) provokes nothing', () => {
    const g = friend('g', 5, 5);
    g.actions = [];
    expect(provokedBy([g], { x: 4, y: 6 }, [{ x: 5, y: 8 }])).toBe(0);
  });
});

describe('the Guardian trait on summons', () => {
  const caster = { attack: 8, dc: 16, mod: 4 } as never;
  it('the stout spirits (Celestial Defender, Clockwork, Earth) have it; the others do not', () => {
    const has = (template: string, form?: string): boolean => scaledDef({ template, ...(form ? { form } : {}) } as never, 6, caster).traits.includes('guardian');
    expect(has('clockwork')).toBe(true);
    expect(has('element_earth')).toBe(true);
    expect(has('celestial', 'celestial_defender')).toBe(true);
    expect(has('celestial', 'celestial_avenger')).toBe(false);
    expect(has('element_fire')).toBe(false);
    expect(has('wild')).toBe(false);
  });
});
