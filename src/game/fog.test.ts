import { describe, expect, it } from 'vitest';
import { revealAround } from './fog';

describe('revealAround', () => {
  it('marks the block around a cell once, clipped to the grid', () => {
    const seen = new Uint8Array(5 * 4);
    expect(revealAround(seen, 5, 4, { x: 0, y: 0 })).toBe(true);
    expect([...seen].filter(Boolean).length).toBe(4);
    expect(revealAround(seen, 5, 4, { x: 0, y: 0 })).toBe(false);
  });
});
