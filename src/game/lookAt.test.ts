import { describe, expect, it } from 'vitest';
import type { FloorState } from './floorState';
import { ChestLook, LEAVE_CELLS, LOOK_RANGE } from './lookAt';

interface Chest {
  id: string;
  pos: { x: number; y: number };
  opened: boolean;
}

function floor(chests: Chest[], opts: { seen?: boolean; sight?: () => boolean } = {}): FloorState {
  return {
    revealAll: opts.seen ?? true,
    seen: new Uint8Array(100 * 100),
    plan: { width: 100 },
    player: { pos: { x: 10, y: 10 } },
    chests,
    nav: { hasLineOfSight: opts.sight ?? (() => true) },
  } as unknown as FloorState;
}
const chest = (id: string, x: number, y: number): Chest => ({ id, pos: { x, y }, opened: false });

describe('ChestLook', () => {
  it('picks the nearest unopened chest in range, and the next one once that is opened', () => {
    const near = chest('a', 13, 10);
    const s = floor([chest('b', 10, 15), near]);
    const look = new ChestLook(() => s);
    expect(look.target()).toEqual({ x: 13, y: 10 });
    near.opened = true;
    expect(look.target()).toEqual({ x: 10, y: 15 });
  });

  it('never gives away a chest the player has not seen, nor looks through a wall or past its range', () => {
    expect(new ChestLook(() => floor([chest('a', 12, 10)], { seen: false })).target()).toBeNull();
    expect(new ChestLook(() => floor([chest('a', 12, 10)], { sight: () => false })).target()).toBeNull();
    expect(new ChestLook(() => floor([chest('a', 11 + LOOK_RANGE, 10)])).target()).toBeNull();
  });

  it('lets a chest go when the hero walks away from it', () => {
    const s = floor([chest('a', 13, 10)]);
    const look = new ChestLook(() => s);
    expect(look.target()).not.toBeNull();
    s.player.pos = { x: 10 - LEAVE_CELLS, y: 10 };
    expect(look.target()).not.toBeNull();
    s.player.pos = { x: 9 - LEAVE_CELLS, y: 10 };
    expect(look.target()).toBeNull();
  });
});
