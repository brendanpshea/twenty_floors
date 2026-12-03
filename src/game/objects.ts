import { placeObjects } from '../gen/objects';
import type { FloorPlan } from '../core/types';
import { instantiateObject } from '../rules/objects';
import type { ObjectState } from './floorState';

/**
 * The floor's attackable objects (src/core/objects.ts), as creatures in placement order. `bossId` is the floor's boss (a lich or a mummy lord
 * gets anchors). Deterministic by the plan's seed; shared by the game and the balance harness.
 */
export function makeObjects(plan: FloorPlan, bossId?: string): ObjectState[] {
  return placeObjects(plan, bossId ? { bossId } : {}).map((p) => ({ creature: instantiateObject(p, plan.depth, plan.seed, bossId), roomId: p.roomId }));
}

/** The objects that stand in these rooms (alive ones: a broken object is gone for good). */
export function objectsInRooms(objects: readonly ObjectState[], rooms: ReadonlySet<number>): ObjectState[] {
  return objects.filter((o) => !o.creature.dead && o.creature.hp > 0 && rooms.has(o.roomId));
}
