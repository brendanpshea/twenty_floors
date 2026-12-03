import type { Rng } from '../core/rng';
import type { Creature, FloorPlan, GridPos, NavGrid } from '../core/types';
import { CellKind } from '../core/types';

/**
 * ESCAPES (HOUSE RULE, close to the SRD): now and then a foe slips away alive. Rare by construction: at most one escaper a floor, and
 * only creatures whose stat block carries the feature (MonsterDef.features).
 *
 *  - KEY-HOLDER: the foe that carries the floor's key, when it is a caster with Dimension Door (mage) or Teleport (archmage) and drops
 *    below `hpFraction` of its hit points on its turn, uses it: it leaves the fight at its current hit points, key and all, and stands in
 *    the boss room when the key is the boss-door key: it uses the key, the door OPENS (so the hero can follow and nothing is locked off), and it
 *    waits there at its hit points to join the boss. For any other key (a vault's) it goes to the room nearest the boss that the hero reaches
 *    without the key, never the sealed room or anything behind another lock, joining that room's encounter or waiting alone. Never in the boss
 *    fight, and not when there is no such room.
 *  - VAMPIRE (SRD Misty Escape): the floor's vampire boss, dropped to 0 hit points by anything but radiant damage, turns to mist and
 *    goes to its coffin, a prop in a room away from the boss room. It lies there at 1 hit point and regains a share of its hit points
 *    each time the hero enters a room (up to a cap). Reaching the coffin room starts the fight; the boss room's lair does not follow it.
 *
 * The plan is per floor and from the seed; the fight only needs to know WHO may escape (`CombatOptions.escape`).
 */
export const ESCAPES = {
  /** Master switch: false turns every escape off (the measurement harness's reference). */
  enabled: true,
  keyholder: {
    enabled: true,
    /** It leaves when below this share of its maximum hit points. */
    hpFraction: 0.4,
    /** If the hero short-rests while it is away (not yet met again), it regains this share of its maximum hit points. */
    shortRestShare: 0.25,
  },
  vampire: {
    enabled: true,
    /** Hit points it wakes with in the coffin. */
    startHp: 1,
    /** Share of its maximum hit points regained each time the hero enters a new room, up to `regainCap`. */
    regainShare: 0.1,
    regainCap: 0.5,
    /** The coffin room is at least this far (in cells, centre to centre) from the boss room when the floor has such a room. */
    minDistance: 10,
  },
  /** The bot's target weight on a low key-holder caster (a clear priority, not blindness to the rest). */
  botPriority: 3,
};

/** The kinds of escape. */
export type EscapeKind = 'keyholder' | 'vampire';

/** What the fight engine is told: this creature may leave the fight (CombatOptions.escape). */
export interface EscapeSpec {
  id: string;
  kind: EscapeKind;
}

/** What the floor decides at its start (from its seed). */
export type EscapePlan = { kind: 'keyholder'; carrierId: string } | { kind: 'vampire'; bossId: string; room: number; coffin: GridPos };

const cheb = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** Cells the hero cannot walk without the key: the sealed room and its door. (A shut door and what it seals, whether or not it has been opened since.) */
export function lockedOff(plan: FloorPlan): (p: GridPos) => boolean {
  const lock = plan.lock;
  if (!lock) return () => false;
  return (p) => lock.gate.some((g) => g.x === p.x && g.y === p.y) || plan.roomIds[p.y * plan.width + p.x] === lock.room;
}

/** Whether a cell can be reached from the entrance without opening the floor's lock. */
export function reachableWithoutKey(plan: FloorPlan, nav: NavGrid, cell: GridPos): boolean {
  const blocked = lockedOff(plan);
  if (blocked(cell)) return false;
  return nav.findPath(plan.entrance, cell, { blocked }) !== null || (plan.entrance.x === cell.x && plan.entrance.y === cell.y);
}

/** The room (or its door) that the key-holder guards: the boss room, or the gate of the locked boss door. */
function bossAnchor(plan: FloorPlan): GridPos | undefined {
  const boss = plan.rooms.find((r) => r.role === 'boss');
  if (!boss) return undefined;
  return plan.lock?.kind === 'boss' && plan.lock.gate[0] ? plan.lock.gate[0] : boss.center;
}

/**
 * Where a fleeing key-holder goes: the room nearest the boss door among those the hero reaches without the key, other than the boss room,
 * the entrance, the sealed room and the rooms in `avoid` (the rooms of the fight it leaves). Undefined when there is none.
 */
export function keyholderRoom(plan: FloorPlan, nav: NavGrid, avoid: readonly number[]): number | undefined {
  // The boss-door key: it uses the key on the way, so the door opens behind it and it joins the boss; the hero can follow (no softlock).
  if (plan.lock?.kind === 'boss') {
    const boss = plan.rooms.find((r) => r.role === 'boss');
    return boss && !avoid.includes(boss.id) ? boss.id : undefined;
  }
  const anchor = bossAnchor(plan);
  if (!anchor) return undefined;
  let best: { id: number; d: number } | undefined;
  for (const r of plan.rooms) {
    if (r.role === 'boss' || r.role === 'entrance' || avoid.includes(r.id) || plan.lock?.room === r.id) continue;
    if (!reachableWithoutKey(plan, nav, r.center)) continue;
    const d = cheb(r.center, anchor);
    if (!best || d < best.d || (d === best.d && r.id < best.id)) best = { id: r.id, d };
  }
  return best?.id;
}

/** A free floor cell of a room near its centre (nothing on it, no prop, no door beside it), by `taken`. */
export function freeCellNear(plan: FloorPlan, nav: NavGrid, near: GridPos, roomId: number | undefined, taken: (p: GridPos) => boolean): GridPos | undefined {
  for (let r = 0; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const p = { x: near.x + dx, y: near.y + dy };
        if (!nav.inBounds(p) || !nav.isWalkable(p) || taken(p)) continue;
        if (roomId !== undefined && plan.roomIds[p.y * plan.width + p.x] !== roomId) continue;
        return p;
      }
    }
  }
  return undefined;
}

function doorNear(plan: FloorPlan, p: GridPos): boolean {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = p.x + dx;
      const y = p.y + dy;
      if (x < 0 || y < 0 || x >= plan.width || y >= plan.height) return true;
      if (plan.kinds[y * plan.width + x] === CellKind.Door) return true;
    }
  }
  return false;
}

/**
 * Where the vampire's coffin stands: a room away from the boss room that the hero reaches without the key, preferring rooms with no
 * monsters (`count` of them by room id), then the farthest from the boss room; one of the best three by the seed. Then a free floor cell
 * of that room off the doors, props and spawn slots. Undefined when the floor has no fitting room.
 */
export function planCoffin(plan: FloorPlan, nav: NavGrid, count: ReadonlyMap<number, number>, rng: Rng): { room: number; coffin: GridPos } | undefined {
  const boss = plan.rooms.find((r) => r.role === 'boss');
  const taken = new Set<number>();
  for (const s of plan.spawns) taken.add(s.pos.y * plan.width + s.pos.x);
  for (const p of plan.props) taken.add(p.pos.y * plan.width + p.pos.x);
  const rooms = plan.rooms
    .filter((r) => r.role !== 'boss' && r.role !== 'entrance' && plan.lock?.room !== r.id && reachableWithoutKey(plan, nav, r.center))
    .map((r) => ({ r, far: boss ? cheb(r.center, boss.center) : 0, n: count.get(r.id) ?? 0 }));
  if (rooms.length === 0) return undefined;
  const away = rooms.filter((x) => x.far >= ESCAPES.vampire.minDistance);
  const pool = away.length > 0 ? away : rooms;
  pool.sort((a, b) => Number(a.n > 0) - Number(b.n > 0) || b.far - a.far || a.r.id - b.r.id);
  const picks = pool.slice(0, 3);
  const order = rng.shuffle(picks.slice());
  for (const { r } of order) {
    const cells: GridPos[] = [];
    for (let y = r.bounds.y0; y <= r.bounds.y1; y++) {
      for (let x = r.bounds.x0; x <= r.bounds.x1; x++) {
        const i = y * plan.width + x;
        if (plan.roomIds[i] !== r.id || plan.kinds[i] !== CellKind.Floor || taken.has(i) || doorNear(plan, { x, y })) continue;
        cells.push({ x, y });
      }
    }
    // Next to a wall by preference, like a coffin in a crypt.
    const edge = cells.filter((p) => p.x === r.bounds.x0 + 1 || p.x === r.bounds.x1 - 1 || p.y === r.bounds.y0 + 1 || p.y === r.bounds.y1 - 1);
    const from = edge.length > 0 ? edge : cells;
    if (from.length > 0) return { room: r.id, coffin: { ...rng.pick(from) } };
  }
  return undefined;
}

/** The vampire's regained hit points for entering a room: `regainShare` of its maximum, never above `regainCap` of it. */
export function mistRegain(c: Pick<Creature, 'hp' | 'maxHp'>): number {
  const cap = Math.max(1, Math.floor(c.maxHp * ESCAPES.vampire.regainCap));
  const next = Math.min(cap, c.hp + Math.max(1, Math.round(c.maxHp * ESCAPES.vampire.regainShare)));
  return Math.max(c.hp, next);
}
