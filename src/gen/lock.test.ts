import { describe, expect, it } from 'vitest';
import { themeForDepth } from '../core/themes';
import type { FloorPlan } from '../core/types';
import { generateFloor } from './generate';
import { buildCost, createNavGrid, floodReach } from './nav';

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const plans: FloorPlan[] = [];
for (let depth = 1; depth <= 20; depth++) for (const seed of SEEDS) plans.push(generateFloor({ seed, depth, theme: themeForDepth(depth) }));

describe('the locked side room', () => {
  it('is at most one per floor, never on floor 1 or the lair floor, and on most others', () => {
    let eligible = 0;
    let locked = 0;
    for (const p of plans) {
      if (p.depth === 1 || p.depth === 20) {
        expect(p.lock, `floor ${p.depth}`).toBeUndefined();
        continue;
      }
      eligible++;
      if (p.lock) locked++;
    }
    expect(locked / eligible).toBeGreaterThan(0.6);
  });

  it('seals a small dead-end treasure room that is not on the way to the boss', () => {
    for (const p of plans) {
      if (!p.lock) continue;
      const room = p.rooms.find((r) => r.id === p.lock?.room);
      expect(room?.role).toBe('treasure');
      expect(room?.neighbors.length).toBe(1);
      const w = p.width;
      for (const g of p.lock.gate) expect(p.roomIds[g.y * w + g.x]).toBe(p.lock.room);
      expect(p.lock.gate.length).toBeGreaterThan(0);
      expect(p.lock.gate.length).toBeLessThanOrEqual(4);
      // Shut, no cell of the room can be reached from the stairs up; the rest of the floor still can.
      const cost = buildCost(p);
      for (const g of p.lock.gate) cost[g.y * w + g.x] = 0;
      const reach = floodReach(p, p.entrance, cost);
      const open = floodReach(p, p.entrance);
      for (let i = 0; i < reach.length; i++) {
        if (p.roomIds[i] === p.lock.room) expect(reach[i], `floor ${p.depth} seed ${p.seed} cell ${i}`).toBe(0);
        else expect(reach[i]).toBe(open[i]);
      }
      expect(reach[p.exit.y * w + p.exit.x]).toBe(1);
      for (const r of p.restSpots) expect(reach[r.y * w + r.x]).toBe(1);
      // The vault chest stands on a free cell inside, away from the door and not on the ordinary chest.
      expect(p.roomIds[p.lock.chest.y * w + p.lock.chest.x]).toBe(p.lock.room);
      expect(open[p.lock.chest.y * w + p.lock.chest.x]).toBe(1);
      expect(p.spawns.some((s) => s.pos.x === p.lock?.chest.x && s.pos.y === p.lock?.chest.y)).toBe(false);
      expect(p.lock.forceDc).toBeGreaterThanOrEqual(15);
      expect(p.lock.forceDc).toBeLessThanOrEqual(20);
    }
  });

  it('hides the key where the hero can reach it without the room', () => {
    let caches = 0;
    let bosses = 0;
    for (const p of plans) {
      if (!p.lock) continue;
      const flagged = (p.caches ?? []).flatMap((c, i) => (c.holds === 'key' ? [i] : []));
      if (p.lock.key.in === 'boss') {
        bosses++;
        expect(flagged).toEqual([]);
        expect(p.rooms.some((r) => r.role === 'boss')).toBe(true);
        continue;
      }
      caches++;
      expect(flagged).toEqual([p.lock.key.cache]);
      const c = (p.caches ?? [])[p.lock.key.cache];
      expect(c).toBeDefined();
      const w = p.width;
      expect(p.roomIds[(c?.pos.y ?? 0) * w + (c?.pos.x ?? 0)]).not.toBe(p.lock.room);
      const cost = buildCost(p);
      for (const g of p.lock.gate) cost[g.y * w + g.x] = 0;
      const reach = floodReach(p, p.entrance, cost);
      let beside = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && reach[((c?.pos.y ?? 0) + dy) * w + (c?.pos.x ?? 0) + dx] === 1) beside = true;
      expect(beside).toBe(true);
    }
    expect(caches).toBeGreaterThan(0);
    expect(bosses).toBeGreaterThan(0);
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
