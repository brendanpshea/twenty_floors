import type { GridPos } from '../core/types';
import type { FloorState } from './floorState';
import { isSeen } from './floorState';

/** A chest this near (in cells) is kept on screen with the exploring hero. */
export const LOOK_RANGE = 9;
/** Walking this much farther from a chest than the hero has been means it is being left: the camera lets it go. */
export const LEAVE_CELLS = 2;

const gap = (a: GridPos, b: GridPos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/**
 * What the exploring camera should keep in view beside the hero: the nearest unopened chest the player has seen, in range and in line
 * of sight. A chest the hero walks away from is dropped until the hero is near it again, so the view does not drag behind.
 */
export class ChestLook {
  private readonly nearest = new Map<string, number>();
  private key = '';
  private pick: GridPos | null = null;

  constructor(private readonly state: () => FloorState) {}

  /** Asked every frame; worked out again only when the hero has moved or the chests have changed. */
  target(): GridPos | null {
    const s = this.state();
    const p = s.player.pos;
    const key = `${p.x},${p.y}|${s.chests.map((c) => (c.opened || !isSeen(s, c.pos) ? 0 : 1)).join('')}`;
    if (key !== this.key) {
      this.key = key;
      this.pick = this.choose(s, p);
    }
    return this.pick;
  }

  private choose(s: FloorState, p: GridPos): GridPos | null {
    let best: GridPos | null = null;
    let bestGap = Infinity;
    for (const c of s.chests) {
      const d = gap(p, c.pos);
      if (c.opened || d > LOOK_RANGE || !isSeen(s, c.pos) || !s.nav.hasLineOfSight(p, c.pos)) {
        this.nearest.delete(c.id);
        continue;
      }
      const near = Math.min(d, this.nearest.get(c.id) ?? Infinity);
      this.nearest.set(c.id, near);
      if (d > near + LEAVE_CELLS || d >= bestGap) continue;
      best = c.pos;
      bestGap = d;
    }
    return best;
  }
}
