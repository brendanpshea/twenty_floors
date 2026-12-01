import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MONSTERS } from '../data/monsters';
import { MONSTER_ATLASES, MONSTER_BANDS, MONSTER_CELL, MONSTER_CELLS } from './monsterPortraitManifest';
import { hasMonsterPortrait, monsterAtlasFor, monsterCellVars, pickMonsterCell } from './monsterPortraits';

const DIR = new URL('../../public/assets/monsters/', import.meta.url).pathname;
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.webp') && !f.startsWith('atlas-'))
  .map((f) => f.replace(/\.webp$/, ''));
const floorsJson = JSON.parse(readFileSync(new URL('../../tools/assets/monster-floors.json', import.meta.url).pathname, 'utf8')) as {
  floors: Record<string, number[]>;
};

/** Canvas size of a lossy-with-alpha WebP (VP8X chunk). */
function webpSize(path: string): { w: number; h: number } {
  const b = readFileSync(path);
  expect(String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!)).toBe('VP8X');
  const u24 = (o: number): number => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
  return { w: u24(24) + 1, h: u24(27) + 1 };
}

describe('monster portrait manifest', () => {
  it('every portrait file is used by at least one monster id (none are left over)', () => {
    const used = new Set<string>();
    for (const cells of Object.values(MONSTER_CELLS)) for (const c of cells) used.add(c.file);
    const unused = files.filter((f) => !used.has(f));
    expect(unused).toEqual([]);
    expect(files.length).toBe(108);
  });

  it('every manifest entry is a real monster id and points inside its atlas, on the atlas file that is really that size', () => {
    const ids = new Set(MONSTERS.map((m) => m.id));
    MONSTER_ATLASES.forEach((a, i) => {
      expect(webpSize(DIR + a.file), `atlas ${i}`).toEqual({ w: a.width, h: a.height });
    });
    for (const [id, cells] of Object.entries(MONSTER_CELLS)) {
      expect(ids.has(id), id).toBe(true);
      expect(cells.length, id).toBeGreaterThan(0);
      for (const c of cells) {
        const a = MONSTER_ATLASES[c.atlas];
        expect(a, id).toBeDefined();
        expect(c.x >= 0 && c.y >= 0 && c.x + MONSTER_CELL <= a!.width && c.y + MONSTER_CELL <= a!.height, id).toBe(true);
        expect(c.x % MONSTER_CELL === 0 && c.y % MONSTER_CELL === 0, id).toBe(true);
      }
    }
  });

  it('no two portraits share a cell of an atlas', () => {
    const seen = new Set<string>();
    for (const cells of Object.values(MONSTER_CELLS))
      for (const c of cells) {
        const key = `${c.atlas}:${c.x},${c.y}:${c.file}`;
        // The same file may be listed under several ids (aliases); a cell holds one file.
        seen.add(key);
      }
    const byCell = new Map<string, string>();
    for (const key of seen) {
      const [atlas, xy, file] = key.split(':') as [string, string, string];
      const cell = `${atlas}:${xy}`;
      expect(byCell.get(cell) ?? file, cell).toBe(file);
      byCell.set(cell, file);
    }
  });

  it('a monster that can meet the hero on a floor has a cell for that floor\'s atlas, if it has a portrait at all', () => {
    for (const [id, floors] of Object.entries(floorsJson.floors)) {
      if (!hasMonsterPortrait(id)) continue;
      for (const f of floors) expect(MONSTER_CELLS[id]!.some((c) => c.atlas === monsterAtlasFor(f)), `${id} on floor ${f}`).toBe(true);
    }
  });

  it('prints the coverage', () => {
    const withP = MONSTERS.filter((m) => hasMonsterPortrait(m.id));
    const without = MONSTERS.filter((m) => !hasMonsterPortrait(m.id)).map((m) => m.id);
    console.log(`monster portraits: ${withP.length} of ${MONSTERS.length} monster ids have one; without: ${without.join(', ')}`);
    expect(withP.length).toBeGreaterThan(150);
    // Dragons keep the old look for now.
    expect(hasMonsterPortrait('adult_red_dragon')).toBe(false);
    expect(hasMonsterPortrait('goblin_warrior')).toBe(true);
    expect(hasMonsterPortrait('goblin_minion')).toBe(true);
  });

  it('the cell variables place a cell in its atlas grid', () => {
    const v = monsterCellVars({ atlas: 0, x: 96, y: 192, file: 'x' });
    expect(v.cx).toBe(1);
    expect(v.cy).toBe(2);
    expect(v.cols).toBe(MONSTER_ATLASES[0]!.width / MONSTER_CELL);
  });
});

describe('choosing a portrait', () => {
  it('depth bands pick the atlas of the floor', () => {
    expect(MONSTER_BANDS.length).toBe(MONSTER_ATLASES.length);
    expect([1, 3, 7].map(monsterAtlasFor)).toEqual([0, 0, 0]);
    expect([8, 11, 14].map(monsterAtlasFor)).toEqual([1, 1, 1]);
    expect([15, 19, 20].map(monsterAtlasFor)).toEqual([2, 2, 2]);
    expect(monsterAtlasFor(0)).toBe(0);
    expect(monsterAtlasFor(25)).toBe(2);
  });

  it('the same instance always gets the same portrait', () => {
    for (let i = 0; i < 50; i++) {
      const key = `m_${i}_${i % 4}`;
      expect(pickMonsterCell('bandit', key, 6)).toEqual(pickMonsterCell('bandit', key, 6));
    }
  });

  it('across many bandits both variants appear, and a mixed floor picks within its atlas', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const c = pickMonsterCell('bandit', `m_${i}_0`, 6);
      expect(c!.atlas).toBe(0);
      seen.add(c!.file);
    }
    expect([...seen].sort()).toEqual(['bandit', 'bandit_2']);
  });

  it('a monster with no portrait has none, and an unknown id does not throw', () => {
    expect(pickMonsterCell('young_red_dragon', 'm_1_1', 20)).toBeNull();
    expect(pickMonsterCell('toString', 'm_1_1', 1)).toBeNull();
  });

  it('aliases share their base creature\'s portrait', () => {
    expect(pickMonsterCell('goblin_minion', 'm_1_1', 1)!.file).toBe('goblin_warrior');
    expect(pickMonsterCell('minotaur_skeleton', 'm_1_1', 10)!.file).toBe('minotaur_skeleton');
  });
});
