import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createCharacter, getCreationOptions } from '../rules';
import { makeBuild } from '../rules/testing/fixtures';
import { validCharacter } from '../game/save';
import { COMPANIONS } from '../data/companions';
import { ATLASES, CELL, CELLS } from './portraitManifest';
import { cellStyle, companionPortraitId, defaultFace, heroFaces, heroPortraitId, speciesSample } from './portraits';
import { faceFor } from './creationModel';

const DIR = new URL('../../public/assets/portraits/', import.meta.url).pathname;
const originals = readdirSync(DIR)
  .filter((f) => f.endsWith('.webp') && !f.startsWith('thumbs-'))
  .map((f) => f.replace(/\.webp$/, ''));

/** Canvas size of a lossy-with-alpha WebP (VP8X chunk). */
function webpSize(file: string): { w: number; h: number } {
  const b = readFileSync(DIR + file);
  const tag = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
  expect(tag).toBe('VP8X');
  const u24 = (o: number): number => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
  return { w: u24(24) + 1, h: u24(27) + 1 };
}

describe('portrait atlas manifest', () => {
  it('covers every portrait on disk, and nothing else', () => {
    expect(originals.length).toBe(88);
    expect(Object.keys(CELLS).sort()).toEqual([...originals].sort());
  });

  it('matches the atlas files: sizes, and every cell inside its atlas, none overlapping', () => {
    for (const [name, a] of Object.entries(ATLASES)) {
      expect(webpSize(a.file), name).toEqual({ w: a.width, h: a.height });
    }
    const seen = new Set<string>();
    for (const [id, c] of Object.entries(CELLS)) {
      const a = ATLASES[c.atlas];
      expect(c.x + CELL <= a.width && c.y + CELL <= a.height, id).toBe(true);
      expect(c.x % CELL === 0 && c.y % CELL === 0, id).toBe(true);
      const key = `${c.atlas}:${c.x},${c.y}`;
      expect(seen.has(key), `${id} overlaps another cell`).toBe(false);
      seen.add(key);
    }
  });

  it('keeps the atlases small', () => {
    expect(readFileSync(DIR + ATLASES.core.file).length).toBeLessThan(65_000);
    expect(readFileSync(DIR + ATLASES.heroes.file).length).toBeLessThan(260_000);
  });

  it('has a face set for every species and a portrait for every companion', () => {
    for (const sp of getCreationOptions().species) {
      expect(heroFaces(sp.id).length, sp.id).toBeGreaterThan(0);
      if (!['hopling', 'whiskerfolk'].includes(sp.id)) expect(CELLS[sp.id], sp.id).toBeDefined();
    }
    for (const c of COMPANIONS) {
      expect(companionPortraitId(c.id, c.base.hp, c.base.hp), c.id).not.toBeNull();
    }
  });

  it('positions a cell by scaling the atlas', () => {
    const s = cellStyle('hero_human_2', 48)!;
    expect(s.backgroundSize).toBe(`${ATLASES.heroes.width / 2}px ${ATLASES.heroes.height / 2}px`);
    expect(s.backgroundPosition).toBe(`-${CELLS['hero_human_2']!.x / 2}px -${CELLS['hero_human_2']!.y / 2}px`);
  });
});

describe('hero portrait choice', () => {
  it('defaults to the first face of the species and keeps a face that belongs to it', () => {
    expect(defaultFace('elf')).toBe('hero_elf_1');
    expect(faceFor('elf', '')).toBe('hero_elf_1');
    expect(faceFor('elf', 'hero_elf_5')).toBe('hero_elf_5');
    expect(faceFor('orc', 'hero_elf_5')).toBe('hero_orc_1');
  });

  it('uses the chosen face, and falls back to the species sample for older or damaged saves', () => {
    expect(heroPortraitId({ speciesId: 'dwarf', portrait: 'hero_dwarf_3' })).toBe('hero_dwarf_3');
    expect(heroPortraitId({ speciesId: 'dwarf' })).toBe('dwarf');
    expect(heroPortraitId({ speciesId: 'dwarf', portrait: 'hero_nope_9' })).toBe('dwarf');
    expect(heroPortraitId({ speciesId: 'dwarf', portrait: 42 })).toBe('dwarf');
    expect(speciesSample('gnome')).toBe('human');
  });
});

describe('companion portrait', () => {
  it('turns alarmed below half hit points, only while it is awake', () => {
    expect(companionPortraitId('blink_dog', 20, 20)).toBe('blink_dog');
    expect(companionPortraitId('blink_dog', 10, 20)).toBe('blink_dog');
    expect(companionPortraitId('blink_dog', 9, 20)).toBe('blink_dog_alarmed');
    expect(companionPortraitId('sphinx_of_wonder', 3, 24)).toBe('sphinx_alarmed');
    expect(companionPortraitId('pseudodragon', 1, 30)).toBe('pseudodragon_alarmed');
    expect(companionPortraitId('pseudodragon', 0, 30, true)).toBe('pseudodragon');
    expect(companionPortraitId('unknown', 1, 30)).toBeNull();
  });
});

describe('the portrait in the character and the save', () => {
  it('creation keeps the chosen face in the character build', () => {
    const pc = createCharacter({ ...makeBuild({ speciesId: 'elf' }), portrait: 'hero_elf_4' });
    expect(pc.build.portrait).toBe('hero_elf_4');
    expect(validCharacter(JSON.parse(JSON.stringify(pc)))).toBe(true);
  });

  it('an older save without a portrait still loads and shows the species sample', () => {
    const pc = createCharacter(makeBuild({ speciesId: 'tiefling' }));
    expect(pc.build.portrait).toBeUndefined();
    expect(validCharacter(JSON.parse(JSON.stringify(pc)))).toBe(true);
    expect(heroPortraitId(pc.build)).toBe('tiefling');
  });
});
