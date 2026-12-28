import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { ActionDef, Creature, GameEvent } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { SHOVE_PUSH_ID, SHOVE_TRIP_ID } from './actions';
import { createCombat } from './combat';
import { averageDice } from './dice';
import { PACE, breaking, canPlead, isFearless, quicken } from './morale';
import { instantiateMonster } from './monster';
import { TERRAIN_TUNING, flankHelps, isFlanking } from './terrain';
import { flagPool } from './util';
import { createOpenRoomNav } from './testing/openRoomNav';

const nav = createOpenRoomNav(30, 14);
const mob = (id: string, name: string, x = 5, y = 5): Creature => instantiateMonster(MONSTERS.find((m) => m.id === id)!, name, { x, y });
const smite: ActionDef = { id: 'smite', name: 'Smite', description: 'x', icon: 'spell', cost: 'action', targeting: { kind: 'creature', melee: false, range: 12 }, damage: [{ dice: '1d4+900', type: 'force' }], attack: { ability: 'str', bonus: 90 } } as ActionDef;

function hero(x = 3, y = 5): Creature {
  const h = mob('bandit', 'player', x, y);
  h.faction = 'player';
  h.hp = h.maxHp = 500;
  h.abilities = { ...h.abilities, dex: 90 };
  h.actions = [...h.actions, smite];
  return h;
}
const fall = (c: Creature): Creature => Object.assign(c, { hp: 0, dead: true });
const ids = (c: { who: Creature[] }): string[] => c.who.map((x) => x.id);

describe('morale', () => {
  it('a group breaks at a quarter of its hit points, not before', () => {
    const g = ['a', 'b', 'c', 'd'].map((n) => mob('bandit', n));
    expect(ids(breaking(g))).toEqual([]);
    fall(g[0]!); fall(g[1]!);
    expect(ids(breaking(g))).toEqual([]);
    fall(g[2]!);
    expect(ids(breaking(g))).toEqual(['d']);
  });

  it('the fearless fight on', () => {
    const g = ['a', 'b', 'c', 'd'].map((n) => mob('skeleton', n));
    g.slice(1).forEach(fall);
    expect(isFearless(g[0]!)).toBe(true);
    expect(ids(breaking(g))).toEqual([]);
    expect(canPlead(g[0]!)).toBe(false);
    expect(canPlead(mob('bandit', 'x'))).toBe(true);
    expect(canPlead(mob('wolf', 'x'))).toBe(false);
  });

  it('nobody runs while the boss stands; when it falls all scatter, the fearless too', () => {
    const boss = mob('bandit', 'boss');
    boss.resources['_boss'] = flagPool('boss');
    const g = [boss, mob('skeleton', 'a'), mob('bandit', 'b')];
    g[2]!.hp = 1;
    boss.hp = 1;
    expect(ids(breaking(g))).toEqual([]);
    fall(boss);
    expect(breaking(g)).toMatchObject({ scatter: true });
    expect(ids(breaking(g))).toEqual(['a', 'b']);
  });

  it('in a fight: the last of the group flees, counts as defeated, and the fight is won', () => {
    const run = (morale: boolean): { ev: GameEvent[]; over: boolean; last: Creature } => {
      const last = mob('bandit', 'b', 9, 5);
      last.hp = 1;
      const c = createCombat([hero(), mob('bandit', 'a', 6, 5), last], nav, new Rng(3), morale ? { morale } : {});
      c.begin();
      const ev = c.execute({ type: 'action', actionId: 'smite', targetId: 'a' });
      return { ev, over: c.isOver, last };
    };
    const won = run(true);
    expect(won.ev.filter((e) => e.type === 'escape')).toMatchObject([{ creatureId: 'b', kind: 'flee' }]);
    expect(won.last.dead).toBe(true);
    expect(won.over).toBe(true);
    expect(run(false).over).toBe(false);
  });
});

describe('pace', () => {
  it('an ordinary enemy is its stat block; the boss has fewer hit points and hits harder', () => {
    const plain = mob('ogre', 'a');
    const quick = mob('ogre', 'b');
    quicken(quick);
    expect(quick).toEqual({ ...plain, id: quick.id, name: quick.name });
    quicken(quick, true);
    expect(quick.maxHp).toBe(Math.round(plain.maxHp * PACE.bossHp));
    expect(quick.hp).toBe(quick.maxHp);
    const hit = (c: Creature): number => averageDice(c.actions.find((a) => a.attack && a.damage)!.damage![0]!.dice);
    expect(hit(quick)).toBeGreaterThan(hit(plain));
  });
});

describe('flanking and the bonus-action push', () => {
  it('an ally directly opposite gives a bonus to hit; beside or beyond reach gives none', () => {
    const h = hero(4, 5);
    h.resources['_twins'] = flagPool('twins');
    const e = mob('bandit', 'e', 5, 5);
    const ally = mob('wolf', 'ally', 6, 5);
    ally.faction = 'ally';
    const chance = (x: number, y: number): number => {
      ally.pos = { x, y };
      const c = createCombat([h, ally, e], nav, new Rng(1));
      c.begin();
      return c.hitChance(h.actions.find((a) => a.attack && a.targeting.kind === 'creature' && a.targeting.melee)!.id, 'e')!;
    };
    expect(chance(6, 5) - chance(5, 6)).toBeCloseTo(TERRAIN_TUNING.flankBonus * 0.05, 5);
    ally.pos = { x: 6, y: 5 };
    expect(isFlanking(h, e, [h, e, ally])).toBe(true);
    // The foe gets nothing from it, and neither does a hero without the blessing.
    expect(flankHelps(ally, e, [h, e, ally])).toBe(true);
    delete h.resources['_twins'];
    expect(flankHelps(h, e, [h, e, ally])).toBe(false);
    fall(ally);
    expect(isFlanking(h, e, [h, e, ally])).toBe(false);
  });

  it('with the blessing of Heracles the hero pushes as a bonus action and trips as an action; a monster does both as an action', () => {
    const h = hero(4, 5);
    h.resources['_heracles'] = flagPool('heracles');
    const c = createCombat([h, mob('bandit', 'e', 5, 5)], nav, new Rng(1));
    c.begin();
    const cost = (id: string): string | undefined => c.availableActions().find((a) => a.id === id)?.cost;
    expect(cost(SHOVE_PUSH_ID)).toBe('bonus');
    expect(cost(SHOVE_TRIP_ID)).toBe('action');
    c.execute({ type: 'action', actionId: SHOVE_PUSH_ID, targetId: 'e' });
    expect(c.turn).toMatchObject({ actionUsed: false, bonusUsed: true });
  });
});
