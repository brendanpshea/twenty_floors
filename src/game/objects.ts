import { placeObjects } from '../gen/objects';
import type { FloorPlan } from '../core/types';
import { instantiateObject } from '../rules/objects';
import { captiveFor, newCage } from '../rules/cage';
import type { ObjectState } from './floorState';

/**
 * The floor's attackable objects (src/core/objects.ts), as creatures in placement order. `bossId` is the floor's boss (a lich or a mummy lord
 * gets anchors). Deterministic by the plan's seed; shared by the game and the balance harness. A locked cage gets its out-of-combat state
 * (src/rules/cage.ts); on a warrens or hold floor it sometimes holds a prisoner instead of beasts.
 */
export function makeObjects(plan: FloorPlan, bossId?: string): ObjectState[] {
  return placeObjects(plan, bossId ? { bossId } : {}).map((p) => {
    const creature = instantiateObject(p, plan.depth, plan.seed, bossId);
    const state: ObjectState = { creature, roomId: p.roomId };
    if (p.kind === 'cage') {
      const captive = captiveFor(plan.seed, p.id, plan.theme);
      if (captive && creature.object) {
        creature.object.holds = [];
        creature.object.captive = captive;
      }
      state.cage = newCage(captive);
    }
    return state;
  });
}

/** The objects that stand in these rooms (alive ones: a broken object is gone for good). A prisoner's cage is never in a fight. */
export function objectsInRooms(objects: readonly ObjectState[], rooms: ReadonlySet<number>): ObjectState[] {
  return objects.filter((o) => !o.creature.dead && o.creature.hp > 0 && rooms.has(o.roomId) && !o.creature.object?.captive);
}
