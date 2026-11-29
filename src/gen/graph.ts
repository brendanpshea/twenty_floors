import type { Rng } from '../core/rng';
import type { RoomRole } from '../core/types';

/**
 * The mission graph: pure structure, no geometry.
 *
 *   entrance -> c1 -> ... -> cN -> boss          (main path, N = 4..6 combat rooms; 5..6 on floors 1-3)
 *        side branches hang off c1..c(N-1) and end in a treasure room
 *        (sometimes with one extra combat room on the way)
 *        an optional shortcut edge links c(i) and c(i+2); a theme generator
 *        keeps it only if it can route it cleanly.
 *
 * Room ids are assigned so that a room's tree parent always has a lower id.
 */
export interface MissionGraph {
  roles: RoomRole[];
  /** Mandatory edges (a spanning tree). */
  edges: Array<[number, number]>;
  /** Optional shortcut edges. */
  optional: Array<[number, number]>;
  /** Tree parent of each room (-1 for the entrance). */
  parent: number[];
}

/**
 * Combat rooms on the main path of floors 1..3 (index depth-1); a fraction is the chance of one
 * more (4.5 = half the floors get 5). Deeper floors keep the depth-based count.
 */
export const EARLY_MAIN_COMBAT: number[] = [5.5, 6, 6];

/** Chance that a side branch to a treasure room passes through one extra combat room (about half the floors get one). */
const SIDE_COMBAT_CHANCE = 0.7;

export function buildGraph(rng: Rng, depth: number): MissionGraph {
  const base = 3 + Math.min(2, Math.floor((depth - 1) / 3));
  let combat = depth <= 1 ? 4 : Math.min(6, base + 1 + (rng.chance(0.35) ? 1 : 0));
  // Early floors get more (and, see ENCOUNTER_TUNING.combatFactorByDepth, smaller) fights, so the
  // two rest sites can each follow at least two fights (see placeRestSpots).
  const early = EARLY_MAIN_COMBAT[depth - 1];
  if (early !== undefined) {
    const whole = Math.floor(early);
    combat = Math.max(combat, Math.min(6, whole + (early > whole && rng.chance(early - whole) ? 1 : 0)));
  }
  const roles: RoomRole[] = ['entrance'];
  const parent = [-1];
  const edges: Array<[number, number]> = [];
  const add = (role: RoomRole, p: number): number => {
    const id = roles.length;
    roles.push(role);
    parent.push(p);
    edges.push([p, id]);
    return id;
  };
  const main: number[] = [0];
  for (let i = 0; i < combat; i++) main.push(add('combat', main[main.length - 1] as number));
  add('boss', main[main.length - 1] as number);

  // Side branches attach to c1..c(N-1) so the boss stays the farthest room.
  const attach = main.slice(1, combat); // c1 .. c(N-1)
  const treasures = depth <= 1 ? 1 : rng.chance(0.55) ? 2 : 1;
  const spots = rng.shuffle([...attach]);
  for (let t = 0; t < treasures; t++) {
    const p = spots[t % spots.length] as number;
    if (depth >= 2 && rng.chance(SIDE_COMBAT_CHANCE)) {
      const mid = add('combat', p);
      add('treasure', mid);
    } else {
      add('treasure', p);
    }
  }

  const optional: Array<[number, number]> = [];
  if (rng.chance(combat >= 4 ? 0.6 : 0.4)) {
    const i = rng.int(1, combat - 2);
    optional.push([main[i] as number, main[i + 2] as number]);
  }
  return { roles, edges, optional, parent };
}

/** A fixed, minimal graph used by the guaranteed-valid fallback layout. */
export function fallbackGraph(): MissionGraph {
  return {
    roles: ['entrance', 'combat', 'combat', 'combat', 'boss', 'treasure'],
    edges: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [2, 5],
    ],
    optional: [],
    parent: [-1, 0, 1, 2, 3, 2],
  };
}
