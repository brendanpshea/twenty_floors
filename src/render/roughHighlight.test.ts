import { describe, expect, it } from 'vitest';
import { liquidKey, roughCells } from './highlights';

describe('rough overlay', () => {
  it('marks move and dash cells on difficult terrain only', () => {
    const cells = [
      { pos: { x: 1, y: 0 }, style: 'move' as const },
      { pos: { x: 2, y: 0 }, style: 'dash' as const },
      { pos: { x: 1, y: 1 }, style: 'move' as const },
      { pos: { x: 1, y: 0 }, style: 'target' as const },
    ];
    const out = roughCells(cells, new Set([1, 2]), 5);
    expect(out.map((c) => `${c.pos.x},${c.pos.y},${c.style}`)).toEqual(['1,0,move', '2,0,dash']);
    expect(roughCells(cells, undefined, 5)).toEqual([]);
  });
});

describe('liquid highlight variants', () => {
  it('maps busy styles to faint flat water keys and leaves path alone', () => {
    expect(liquidKey('move')).toBe('lmove');
    expect(liquidKey('target')).toBe('ltarget');
    expect(liquidKey('danger')).toBe('ldanger');
    expect(liquidKey('dash')).toBe('ldash');
    expect(liquidKey('path')).toBe('path');
  });
});
