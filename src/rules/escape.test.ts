import { afterEach, describe, expect, it } from 'vitest';
import { Rng } from '../core/rng';
import { themeForDepth } from '../core/themes';
import { CellKind, type ActionDef, type Creature, type DamageType, type FloorPlan, type GameEvent } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { buildCost, createNavGrid, floodReach } from '../gen/nav';
import { generateFloor } from '../gen/generate';
import { chooseCommand } from './ai';
import { createCombat } from './combat';
import { ESCAPES, keyholderRoom, lockedOff, mistRegain, planCoffin, reachableWithoutKey } from './escape';
import { instantiateMonster } from './monster';
import { createOpenRoomNav } from './testing/openRoomNav';

const nav = createOpenRoomNav(30, 14);
const def = (id: string) => MONSTERS.find((m) => m.id === id) as NonNullable<(typeof MONSTERS)[number]>;
const kinds = (ev: GameEvent[]): string[] => ev.map((e) => e.type);

function hero(x: number, y: number, actions: ActionDef[] = []): Creature {
  const h = instantiateMonster(def('giant_rat'), 'player', { x, y });
  h.faction = 'player';
  h.hp = h.maxHp = 500;
  h.actions = [...h.actions, ...actions];
  return h;
}
const bolt = (type: DamageType): ActionDef => ({
  id: 'bolt', name: 'Bolt', description: 'x', icon: 'spell', cost: 'action', targeting: { kind: 'creature', melee: false, range: 12 },
  damage: [{ dice: '4d10+20', type }], effects: ['spell'],
});

const saved = ESCAPES.enabled;
afterEach(() => {
  ESCAPES.enabled = saved;
});

function toTurn(combat: ReturnType<typeof createCombat>, who: string): void {
  for (let i = 0; i < 30 && combat.activeId !== who; i++) combat.execute({ type: 'endTurn' });
}

describe('key-holder: Dimension Door', () => {
  it('the mage and archmage carry the door as an action, the pool once', () => {
    const m = instantiateMonster(def('mage'), 'mage', { x: 5, y: 5 });
    expect(m.actions.find((a) => a.id === 'dimension_door')?.name).toBe('Dimension Door');
    expect(m.resources['dimensionDoor']?.current).toBe(1);
    expect(instantiateMonster(def('archmage'), 'a', { x: 5, y: 5 }).actions.find((a) => a.id === 'dimension_door')?.name).toBe('Teleport');
  });

  const fight = (hpFraction: number, withSpec: boolean) => {
    const h = hero(3, 5);
    const mage = instantiateMonster(def('mage'), 'mage', { x: 8, y: 5 });
    mage.hp = Math.floor(mage.maxHp * hpFraction);
    const combat = createCombat([h, mage], nav, new Rng(3), withSpec ? { escape: { id: 'mage', kind: 'keyholder' } } : {});
    combat.begin();
    toTurn(combat, 'mage');
    return { combat, mage };
  };

  it('below 40% on its turn it leaves the fight, keeping its hit points; the fight is won without it', () => {
    const { combat, mage } = fight(0.3, true);
    const hp = mage.hp;
    const cmd = chooseCommand(combat, nav);
    expect(cmd).toMatchObject({ type: 'action', actionId: 'dimension_door' });
    const ev = combat.execute(cmd);
    expect(kinds(ev)).toContain('escape');
    expect(mage.away).toBe(true);
    expect(mage.dead).toBe(false);
    expect(mage.hp).toBe(hp);
    expect(combat.isOver).toBe(true);
    expect(combat.winner).toBe('player');
  });

  it('does not leave above the threshold, when nobody may escape (blocked, boss fight), or with the master switch off', () => {
    const above = fight(0.6, true);
    expect(chooseCommand(above.combat, nav)).not.toMatchObject({ actionId: 'dimension_door' });
    const blocked = fight(0.3, false);
    expect(blocked.combat.canUse('dimension_door').ok).toBe(false);
    expect(chooseCommand(blocked.combat, nav)).not.toMatchObject({ actionId: 'dimension_door' });
    ESCAPES.enabled = false;
    const off = fight(0.3, true);
    expect(off.combat.canUse('dimension_door').ok).toBe(false);
  });

  it('only the named creature may go', () => {
    const h = hero(3, 5);
    const a = instantiateMonster(def('mage'), 'mage', { x: 8, y: 5 });
    const b = instantiateMonster(def('mage'), 'mage2', { x: 9, y: 6 });
    a.hp = b.hp = 10;
    const combat = createCombat([h, a, b], nav, new Rng(3), { escape: { id: 'mage2', kind: 'keyholder' } });
    combat.begin();
    toTurn(combat, 'mage');
    expect(combat.canUse('dimension_door').ok).toBe(false);
  });
});

describe('vampire: Misty Escape', () => {
  const vamp = () => instantiateMonster(def('vampire'), 'vampire', { x: 8, y: 5 });
  const strike = (type: DamageType, spec: boolean) => {
    const h = hero(3, 5, [bolt(type)]);
    const v = vamp();
    v.hp = 5;
    const second = instantiateMonster(def('giant_rat'), 'rat', { x: 20, y: 9 });
    second.hp = 1000;
    const combat = createCombat([h, v, second], nav, new Rng(3), spec ? { escape: { id: 'vampire', kind: 'vampire' } } : {});
    combat.begin();
    toTurn(combat, 'player');
    return { combat, v, ev: combat.execute({ type: 'action', actionId: 'bolt', targetId: 'vampire' }) };
  };

  it('at 0 hit points it turns to mist instead of dying: away at 1 hit point, once', () => {
    const { v, ev, combat } = strike('fire', true);
    expect(kinds(ev)).toContain('escape');
    expect(kinds(ev)).not.toContain('death');
    expect(v.away).toBe(true);
    expect(v.dead).toBe(false);
    expect(v.hp).toBe(ESCAPES.vampire.startHp);
    expect(v.resources['_mistyEscape']?.current).toBe(0);
    expect(combat.isOver).toBe(false); // the rat still stands
  });

  it('radiant damage, no coffin to go to, or a second time: it dies', () => {
    expect(strike('radiant', true).v.dead).toBe(true);
    expect(strike('fire', false).v.dead).toBe(true);
    const { v } = strike('fire', true);
    delete v.away;
    v.hp = 3;
    const h = hero(3, 5, [bolt('fire')]);
    const combat = createCombat([h, v], nav, new Rng(3), { escape: { id: 'vampire', kind: 'vampire' } });
    combat.begin();
    toTurn(combat, 'player');
    combat.execute({ type: 'action', actionId: 'bolt', targetId: 'vampire' });
    expect(v.dead).toBe(true);
  });

  it('regains a share of its hit points per room, up to the cap', () => {
    const v = vamp();
    v.hp = 1;
    let rooms = 0;
    while (v.hp < v.maxHp && rooms < 30) {
      const next = mistRegain(v).valueOf();
      if (next === v.hp) break;
      v.hp = next;
      rooms++;
    }
    expect(v.hp).toBe(Math.floor(v.maxHp * ESCAPES.vampire.regainCap));
    expect(rooms).toBeGreaterThan(3);
    expect(mistRegain({ hp: 1, maxHp: 100 })).toBe(11);
  });
});

describe('where escapers go (many seeds)', () => {
  const plans: FloorPlan[] = [];
  for (let depth = 2; depth <= 19; depth++) for (let seed = 1; seed <= 14; seed++) plans.push(generateFloor({ seed, depth, theme: themeForDepth(depth) }));

  /** What the hero reaches from the entrance with the door shut, worked out apart from the rules' own check. */
  const shutReach = (p: FloorPlan): Uint8Array => {
    const cost = buildCost(p);
    for (const g of p.lock?.gate ?? []) cost[g.y * p.width + g.x] = 0;
    for (let i = 0; i < p.roomIds.length; i++) if (p.lock && p.roomIds[i] === p.lock.room) cost[i] = 0;
    return floodReach(p, p.entrance, cost);
  };

  it('a boss-door key-holder runs into the boss room (the door opens behind it); a vault key-holder never enters the vault or the boss room', () => {
    let found = 0;
    let withLock = 0;
    for (const plan of plans) {
      const n = createNavGrid(plan);
      const avoid = plan.lock ? [plan.lock.key.room] : [];
      const room = keyholderRoom(plan, n, avoid);
      if (plan.lock) withLock++;
      if (room === undefined) continue;
      found++;
      const r = plan.rooms.find((x) => x.id === room)!;
      if (plan.lock?.kind === 'boss') {
        expect(r.role, `${plan.seed}/${plan.depth}`).toBe('boss');
        expect(room).toBe(plan.lock.room);
        continue;
      }
      expect(r.role, `${plan.seed}/${plan.depth}`).not.toBe('boss');
      expect(r.role).not.toBe('entrance');
      expect(plan.lock?.room).not.toBe(room);
      expect(avoid).not.toContain(room);
      expect(shutReach(plan)[r.center.y * plan.width + r.center.x], `${plan.seed}/${plan.depth} centre`).toBe(1);
      expect(reachableWithoutKey(plan, n, r.center)).toBe(true);
      expect(lockedOff(plan)(r.center)).toBe(false);
    }
    expect(withLock).toBeGreaterThan(20);
    expect(found).toBeGreaterThan(20);
  });

  it('the coffin is deterministic, off the boss room, in a room reachable without the key', () => {
    let found = 0;
    for (const plan of plans) {
      const n = createNavGrid(plan);
      const count = new Map<number, number>();
      const a = planCoffin(plan, n, count, new Rng(plan.seed).fork('coffin'));
      const b = planCoffin(plan, n, count, new Rng(plan.seed).fork('coffin'));
      expect(a).toEqual(b);
      if (!a) continue;
      found++;
      expect(plan.rooms.find((r) => r.id === a.room)?.role).not.toBe('boss');
      expect(plan.roomIds[a.coffin.y * plan.width + a.coffin.x]).toBe(a.room);
      expect(plan.kinds[a.coffin.y * plan.width + a.coffin.x]).toBe(CellKind.Floor);
      expect(shutReach(plan)[a.coffin.y * plan.width + a.coffin.x]).toBe(1);
    }
    expect(found).toBeGreaterThan(100);
  });
});
