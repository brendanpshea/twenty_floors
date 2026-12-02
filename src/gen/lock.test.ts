import { describe, expect, it } from 'vitest';
import { themeForDepth } from '../core/themes';
import { CellKind, type FloorPlan, type GridPos } from '../core/types';
import { LOCK_RULE } from '../rules';
import { generateFloor } from './generate';
import { bossDoorCandidate } from './lock';
import { buildCost, createNavGrid, floodReach } from './nav';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const plans: FloorPlan[] = [];
for (let depth = 1; depth <= 20; depth++) for (const seed of SEEDS) plans.push(generateFloor({ seed, depth, theme: themeForDepth(depth) }));
const locked = plans.filter((p) => p.lock);
const vaults = locked.filter((p) => p.lock?.kind === 'vault');
const bossDoors = locked.filter((p) => p.lock?.kind === 'boss');

/** What the hero reaches from the entrance with the door shut. */
function shutReach(p: FloorPlan): Uint8Array {
  const cost = buildCost(p);
  for (const g of p.lock?.gate ?? []) cost[g.y * p.width + g.x] = 0;
  return floodReach(p, p.entrance, cost);
}

const beside = (p: FloorPlan, reach: Uint8Array, c: GridPos): boolean => {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && reach[(c.y + dy) * p.width + c.x + dx] === 1) return true;
  return false;
};

describe('the lock', () => {
  it('is at most one per floor, never on floor 1 or the lair floor, and on most others', () => {
    let eligible = 0;
    let n = 0;
    for (const p of plans) {
      if (p.depth === 1 || p.depth === 20) {
        expect(p.lock, `floor ${p.depth}`).toBeUndefined();
        continue;
      }
      eligible++;
      if (p.lock) n++;
    }
    expect(n / eligible).toBeGreaterThan(0.6);
  });

  it('is a vault or the boss door; the boss door only from floor 3, on about half of those floors', () => {
    expect(vaults.length).toBeGreaterThan(0);
    expect(bossDoors.length).toBeGreaterThan(0);
    for (const p of bossDoors) expect(p.depth).toBeGreaterThanOrEqual(LOCK_RULE.bossDoorMinDepth);
    const eligible = plans.filter((p) => p.depth >= LOCK_RULE.bossDoorMinDepth && p.depth <= 19).length;
    const share = bossDoors.length / eligible;
    expect(share).toBeGreaterThan(0.32);
    expect(share).toBeLessThan(0.62);
  });

  it('a vault seals a small dead-end treasure room that is not on the way to the boss', () => {
    for (const p of vaults) {
      const lock = p.lock as NonNullable<FloorPlan['lock']>;
      const room = p.rooms.find((r) => r.id === lock.room);
      expect(room?.role).toBe('treasure');
      expect(room?.neighbors.length).toBe(1);
      const w = p.width;
      for (const g of lock.gate) expect(p.roomIds[g.y * w + g.x]).toBe(lock.room);
      expect(lock.gate.length).toBeGreaterThan(0);
      expect(lock.gate.length).toBeLessThanOrEqual(4);
      // Shut, no cell of the room can be reached from the stairs up; the rest of the floor still can.
      const reach = shutReach(p);
      const open = floodReach(p, p.entrance);
      for (let i = 0; i < reach.length; i++) {
        if (p.roomIds[i] === lock.room) expect(reach[i], `floor ${p.depth} seed ${p.seed} cell ${i}`).toBe(0);
        else expect(reach[i]).toBe(open[i]);
      }
      expect(reach[p.exit.y * w + p.exit.x]).toBe(1);
      for (const r of p.restSpots) expect(reach[r.y * w + r.x]).toBe(1);
      // The vault chest stands on a free cell inside, away from the door and not on the ordinary chest.
      const chest = lock.chest as GridPos;
      expect(chest).toBeDefined();
      expect(p.roomIds[chest.y * w + chest.x]).toBe(lock.room);
      expect(open[chest.y * w + chest.x]).toBe(1);
      expect(p.spawns.some((s) => s.pos.x === chest.x && s.pos.y === chest.y)).toBe(false);
      expect(lock.forceDc).toBeGreaterThanOrEqual(15);
      expect(lock.forceDc).toBeLessThanOrEqual(20);
    }
  });

  it('the boss door seals the boss room: the stairs are beyond it, everything else stays reachable, the key can be earned outside', () => {
    for (const p of bossDoors) {
      const lock = p.lock as NonNullable<FloorPlan['lock']>;
      const w = p.width;
      const boss = p.rooms.find((r) => r.role === 'boss');
      expect(lock.room).toBe(boss?.id);
      expect(lock.chest, 'a boss door has no vault chest').toBeUndefined();
      expect(p.roomIds[p.exit.y * w + p.exit.x]).toBe(boss?.id);
      for (const g of lock.gate) expect(p.roomIds[g.y * w + g.x]).toBe(boss?.id);
      expect(lock.gate.length).toBeGreaterThan(0);
      expect(lock.gate.length).toBeLessThanOrEqual(LOCK_RULE.maxGate);
      const reach = shutReach(p);
      const open = floodReach(p, p.entrance);
      for (let i = 0; i < reach.length; i++) {
        if (p.roomIds[i] === boss?.id) expect(reach[i], `floor ${p.depth} seed ${p.seed} cell ${i}`).toBe(0);
        else expect(reach[i]).toBe(open[i]);
      }
      // The stairs are reachable only through the door; every rest site and the key's room are not.
      expect(reach[p.exit.y * w + p.exit.x]).toBe(0);
      expect(open[p.exit.y * w + p.exit.x]).toBe(1);
      for (const r of p.restSpots) expect(reach[r.y * w + r.x]).toBe(1);
      expect(bossDoorCandidate(p)?.room).toBe(boss?.id);
    }
  });

  it('the key is earned in plain sight in a combat room the hero reaches with the door shut', () => {
    let guards = 0;
    let carriers = 0;
    for (const p of locked) {
      const lock = p.lock as NonNullable<FloorPlan['lock']>;
      const w = p.width;
      const room = p.rooms.find((r) => r.id === lock.key.room);
      expect(room?.role, `floor ${p.depth} seed ${p.seed}`).toBe('combat');
      expect(lock.key.room).not.toBe(lock.room);
      expect(p.spawns.some((s) => s.roomId === lock.key.room && s.role === 'monster')).toBe(true);
      const reach = shutReach(p);
      expect(reach[(room as { center: GridPos }).center.y * w + (room as { center: GridPos }).center.x]).toBe(1);
      if (lock.key.in === 'guard') {
        guards++;
        const c = lock.key.chest;
        expect(p.roomIds[c.y * w + c.x]).toBe(lock.key.room);
        expect(p.kinds[c.y * w + c.x]).toBe(CellKind.Floor);
        expect(reach[c.y * w + c.x]).toBe(1);
        // Free: no prop, no monster post, no cache, off the doorways; and it blocks nothing when it stands there.
        expect(p.props.some((q) => q.pos.x === c.x && q.pos.y === c.y)).toBe(false);
        expect(p.spawns.some((s) => s.pos.x === c.x && s.pos.y === c.y)).toBe(false);
        expect(p.caches?.some((q) => q.pos.x === c.x && q.pos.y === c.y) ?? false).toBe(false);
        const cost = buildCost(p);
        for (const g of lock.gate) cost[g.y * w + g.x] = 0;
        cost[c.y * w + c.x] = 0;
        const after = floodReach(p, p.entrance, cost);
        for (let i = 0; i < after.length; i++) if (reach[i] === 1 && i !== c.y * w + c.x) expect(after[i]).toBe(1);
        expect(beside(p, after, c)).toBe(true);
      } else carriers++;
    }
    expect(guards).toBeGreaterThan(0);
    expect(carriers).toBeGreaterThan(0);
    // About half and half.
    expect(guards / (guards + carriers)).toBeGreaterThan(0.3);
    expect(guards / (guards + carriers)).toBeLessThan(0.7);
  });

  it('no cache holds a key any more: caches are ordinary loot', () => {
    for (const p of plans) for (const c of p.caches ?? []) expect('holds' in c).toBe(false);
  });

  it('is the same for the same seed', () => {
    for (const [seed, depth] of [[3, 4], [5, 9], [7, 15]] as const) {
      const a = generateFloor({ seed, depth, theme: themeForDepth(depth) });
      const b = generateFloor({ seed, depth, theme: themeForDepth(depth) });
      expect(JSON.stringify(a.lock)).toBe(JSON.stringify(b.lock));
      expect(JSON.stringify(a.caches)).toBe(JSON.stringify(b.caches));
    }
  });
});

describe('a shut door on the nav grid', () => {
  it('blocks walking and sight until it is opened, and can itself be seen', () => {
    const p = plans.find((x) => x.lock && x.lock.gate.length >= 1) as FloorPlan;
    expect(p).toBeDefined();
    const lock = p.lock as NonNullable<FloorPlan['lock']>;
    const nav = createNavGrid(p);
    const inside = p.rooms.find((r) => r.id === lock.room)?.center as { x: number; y: number };
    expect(nav.findPath(p.entrance, inside)).not.toBeNull();
    nav.setGate?.(lock.gate, true);
    expect(nav.findPath(p.entrance, inside)).toBeNull();
    for (const g of lock.gate) expect(nav.isWalkable(g)).toBe(false);
    // From the room's centre nothing outside the room is in sight, and the entrance cannot see in.
    expect(nav.hasLineOfSight(p.entrance, inside)).toBe(false);
    nav.setGate?.(lock.gate, false);
    expect(nav.findPath(p.entrance, inside)).not.toBeNull();
    for (const g of lock.gate) expect(nav.isWalkable(g)).toBe(true);
  });
});
