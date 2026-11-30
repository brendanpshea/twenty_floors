import { describe, expect, it } from 'vitest';
import { nearestInDirection } from './focusNav';
import type { Box } from './focusNav';

const box = (left: number, top: number, width = 100, height = 40): Box => ({ left, top, width, height });

describe('nearestInDirection', () => {
  // A 2x2 grid of buttons plus one far below.
  const items = [box(0, 0), box(120, 0), box(0, 60), box(120, 60), box(0, 300)];
  const from = box(0, 0);

  it('moves right to the neighbour on the same row', () => {
    expect(nearestInDirection(from, items.slice(1), 'right')).toBe(0);
  });

  it('moves down to the one straight below, not the diagonal one', () => {
    expect(nearestInDirection(from, [items[1] as Box, items[2] as Box, items[3] as Box], 'down')).toBe(1);
  });

  it('prefers the near row over the far row', () => {
    expect(nearestInDirection(from, [items[4] as Box, items[2] as Box], 'down')).toBe(1);
  });

  it('returns -1 at the edge', () => {
    expect(nearestInDirection(from, items.slice(1), 'left')).toBe(-1);
    expect(nearestInDirection(from, items.slice(1), 'up')).toBe(-1);
  });

  it('goes up and left too', () => {
    const f = box(120, 60);
    expect(nearestInDirection(f, [items[0] as Box, items[1] as Box, items[2] as Box], 'up')).toBe(1);
    expect(nearestInDirection(f, [items[0] as Box, items[1] as Box, items[2] as Box], 'left')).toBe(2);
  });
});
