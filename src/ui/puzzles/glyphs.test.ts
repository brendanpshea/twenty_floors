import { describe, expect, it } from 'vitest';
import { GLYPHS, runeName } from './glyphs';

describe('puzzle glyph set', () => {
  it('is six gems with distinct names, colours and shapes', () => {
    expect(GLYPHS.map((g) => g.name)).toEqual(['Ruby', 'Sapphire', 'Emerald', 'Topaz', 'Amethyst', 'Diamond']);
    expect(new Set(GLYPHS.map((g) => g.color)).size).toBe(GLYPHS.length);
    expect(new Set(GLYPHS.map((g) => g.strokes.join('|'))).size).toBe(GLYPHS.length);
    expect(runeName(0)).toBe('Ruby');
    expect(runeName(6)).toBe('Ruby');
  });
  it('names no real-world runic letter or sacred symbol', () => {
    const banned = /fehu|algiz|gebo|elhaz|othala|sowilo|ansuz|futhark|ankh|cross|pentagram|hexagram|swastika|valknut/i;
    for (const g of GLYPHS) expect(g.name).not.toMatch(banned);
  });
});
