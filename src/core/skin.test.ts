import { describe, expect, it } from 'vitest';
import { FACE_SKIN } from './faceSkin';
import { defaultSkin, isSkinId, skinFor, skinForFace, skinPaletteOf } from './skin';
import { heroFaces } from '../ui/portraits';

const SPECIES = ['human', 'elf', 'dwarf', 'halfling', 'orc', 'dragonborn', 'tiefling'];

describe('skin palettes', () => {
  it('every species with skin has unique ids, plain names and valid colours; the fur folk have none', () => {
    for (const sp of SPECIES) {
      const pal = skinPaletteOf(sp)!;
      expect(pal.length).toBeGreaterThanOrEqual(8);
      expect(new Set(pal.map((t) => t.id)).size).toBe(pal.length);
      expect(new Set(pal.map((t) => t.color)).size).toBe(pal.length);
      for (const t of pal) {
        expect(t.id).toMatch(/^[a-z]+$/);
        expect(t.name).toMatch(/^[A-Za-z ]+$/);
        expect(t.color).toBeGreaterThanOrEqual(0);
        expect(t.color).toBeLessThanOrEqual(0xffffff);
      }
      expect(pal.some((t) => t.id === defaultSkin(sp)!.id)).toBe(true);
    }
    expect(skinPaletteOf('whiskerfolk')).toBeUndefined();
    expect(skinPaletteOf('hopling')).toBeUndefined();
    expect(defaultSkin('hopling')).toBeUndefined();
  });
  it('the ordinary-skin folk span very light to very dark; dragonborn have the metal and chromatic scale colours', () => {
    const lum = (c: number) => 0.299 * (c >> 16) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255);
    const l = skinPaletteOf('human')!.map((t) => lum(t.color));
    expect(Math.max(...l)).toBeGreaterThan(200);
    expect(Math.min(...l)).toBeLessThan(70);
    expect(skinPaletteOf('dragonborn')!.map((t) => t.id)).toEqual(expect.arrayContaining(['brass', 'bronze', 'copper', 'gold', 'red', 'blue', 'green', 'black', 'white', 'silver']));
    expect(skinPaletteOf('orc')!.map((t) => t.name).join(' ')).toMatch(/green/i);
    expect(skinPaletteOf('tiefling')!.map((t) => t.id)).toEqual(expect.arrayContaining(['red', 'violet', 'blue', 'ashen']));
  });
  it("validates ids per species and falls back to the default (old saves, another species' tone)", () => {
    expect(isSkinId('human', 'tan')).toBe(true);
    expect(isSkinId('human', 'moss')).toBe(false);
    expect(isSkinId('orc', undefined)).toBe(false);
    expect(skinFor('human', undefined)).toBe(defaultSkin('human'));
    expect(skinFor('human', 'nonsense')).toBe(defaultSkin('human'));
    expect(skinFor('orc', 'tan')).toBe(defaultSkin('orc'));
    expect(skinFor('human', 'deep')!.id).toBe('deep');
    expect(skinFor('whiskerfolk', 'tan')).toBeUndefined();
  });
});

describe('face -> skin tone', () => {
  it('every painted hero face of a species with skin maps to a tone of its own palette', () => {
    for (const sp of SPECIES) {
      for (const face of heroFaces(sp)) {
        expect(FACE_SKIN[face], face).toBeDefined();
        expect(isSkinId(sp, skinForFace(face)), face).toBe(true);
      }
    }
  });
  it('has no entries for the fur folk, unknown faces or other ids', () => {
    expect(skinForFace('hero_whiskerfolk_1')).toBeUndefined();
    expect(skinForFace('hero_human_99')).toBeUndefined();
    expect(skinForFace('human')).toBeUndefined();
    for (const id of Object.keys(FACE_SKIN)) expect(heroFaces(id.split('_')[1]!)).toContain(id);
  });
  it('reads the painting: the pale elder is pale, the deep-brown human is deep or umber, the green orc is green', () => {
    expect(skinForFace('hero_human_2')).toBe('pale');
    expect(['umber', 'deep']).toContain(skinForFace('hero_human_9'));
    expect(skinForFace('hero_orc_1')).toBe('grass');
    expect(skinForFace('hero_dragonborn_3')).toBe('green');
  });
});
