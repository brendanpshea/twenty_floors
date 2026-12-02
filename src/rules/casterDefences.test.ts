import { describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import type { ActionDef, Creature, GameEvent } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { chooseCommand } from './ai';
import { createCombat } from './combat';
import { instantiateMonster } from './monster';
import { slotPools } from './slots';
import { ScriptedRng } from './testing/fixtures';
import { createOpenRoomNav } from './testing/openRoomNav';

const nav = createOpenRoomNav(30, 14);
const logs = (ev: GameEvent[]): string => ev.filter((e) => e.type === 'log').map((e) => (e as { text: string }).text).join('|');
const def = (id: string) => MONSTERS.find((m) => m.id === id) as NonNullable<(typeof MONSTERS)[number]>;

function lich(x: number, y: number): Creature {
  return instantiateMonster(def('lich'), 'lich', { x, y });
}

function hero(x: number, y: number, actions: ActionDef[] = []): Creature {
  const h = instantiateMonster(def('giant_rat'), 'player', { x, y });
  h.faction = 'player';
  h.hp = h.maxHp = 500;
  h.actions = [...h.actions, ...actions];
  return h;
}

const bolt = (level: number): ActionDef => ({
  id: 'bolt', name: 'Bolt', description: 'x', icon: 'spell', cost: 'action', targeting: { kind: 'creature', melee: false, range: 12 },
  damage: [{ dice: '1d6', type: 'force' }], effects: ['spell'], slot: { level },
});

function begin(h: Creature, l: Creature, who: string, rng: Rng = new Rng(1)) {
  const combat = createCombat([h, l], nav, rng);
  combat.begin();
  for (let i = 0; i < 20 && combat.activeId !== who; i++) combat.execute({ type: 'endTurn' });
  return combat;
}

describe('lich defences (MonsterDef.features)', () => {
  it('the lich carries Shield, Counterspell and Misty Step pools', () => {
    const l = lich(5, 5);
    expect(l.resources['shieldReaction']?.current).toBe(2);
    expect(l.resources['_counterspell']?.current).toBe(1);
    expect(l.resources['mistyStep']?.current).toBe(2);
    expect(l.actions.map((a) => a.id)).toEqual(expect.arrayContaining(['shield', 'misty_step']));
  });

  it('counters a level 1 spell automatically, once', () => {
    const h = hero(3, 5, [bolt(1)]);
    Object.assign(h.resources, slotPools([4]));
    const l = lich(8, 5);
    const combat = begin(h, l, 'player');
    const hp = l.hp;
    const ev = combat.execute({ type: 'action', actionId: 'bolt', targetId: 'lich' });
    expect(logs(ev)).toContain('counters your spell!');
    expect(l.hp).toBe(hp);
    expect(l.resources['_counterspell']?.current).toBe(0);
  });

  it('raises Shield on a hit that +5 AC turns into a miss', () => {
    const l = lich(8, 5);
    const h = hero(3, 5, [{ id: 'big', name: 'Big', description: 'x', icon: 'attack', cost: 'action', targeting: { kind: 'creature', melee: false, range: 12 }, attack: { bonus: 0 }, damage: [{ dice: '1d4', type: 'piercing' }] }]);
    const rng = new ScriptedRng(1);
    const combat = begin(h, l, 'player', rng);
    const ac = l.ac;
    h.actions[h.actions.length - 1] = { ...(h.actions[h.actions.length - 1] as ActionDef), attack: { bonus: ac + 2 - 10 } };
    rng.queue = [10]; // 10 + ac - 8 = ac + 2: a hit, but a miss against ac + 5
    const ev = combat.execute({ type: 'action', actionId: 'big', targetId: 'lich' });
    expect(logs(ev)).toContain('raises a shimmering shield.');
    expect(l.ac).toBe(ac + 5);
    expect(l.resources['shieldReaction']?.current).toBe(1);
  });

  it('the AI misty steps out of melee to a cell out of reach with line of sight', () => {
    const h = hero(5, 5);
    const l = lich(6, 5);
    const combat = begin(h, l, 'lich');
    const cmd = chooseCommand(combat, nav);
    expect(cmd).toMatchObject({ type: 'action', actionId: 'misty_step' });
    const p = (cmd as { point: { x: number; y: number } }).point;
    expect(Math.max(Math.abs(p.x - 5), Math.abs(p.y - 5))).toBeGreaterThanOrEqual(3);
    expect(Math.max(Math.abs(p.x - 6), Math.abs(p.y - 5))).toBeLessThanOrEqual(6);
    combat.execute(cmd);
    expect(l.pos).toEqual(p);
    expect(l.resources['mistyStep']?.current).toBe(1);
  });

  it('does not misty step when no foe is adjacent', () => {
    const combat = begin(hero(2, 5), lich(12, 5), 'lich');
    expect(chooseCommand(combat, nav)).not.toMatchObject({ actionId: 'misty_step' });
  });
});
