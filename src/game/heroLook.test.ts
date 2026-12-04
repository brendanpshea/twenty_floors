import { describe, expect, it } from 'vitest';
import type { PlayerCharacter } from '../core/types';
import { defaultSkin, skinPaletteOf } from '../core/skin';
import { heroBody, heroLook, heroVisual, heroVisualKey, presetEquipment, previewVisual } from './heroLook';

const pc = (speciesId: string, equipped: PlayerCharacter['equipped']) => ({ build: { speciesId } as PlayerCharacter['build'], equipped });
const DEFENDER = { armor: 'chain_mail', mainHand: 'longsword', offHand: 'shield' };
const GREAT = { armor: 'chain_mail', mainHand: 'greatsword' };
const ARCHER = { armor: 'scale_mail', mainHand: 'shortsword', offHand: 'shield', ranged: 'longbow' };
const TWO_BLADES = { armor: 'scale_mail', mainHand: 'shortsword', offHand: 'scimitar' };

describe('hero bow', () => {
  it('a bow in the ranged slot shows the bow model; a crossbow or no ranged weapon keeps the plain body', () => {
    expect(heroLook(pc('human', ARCHER)).model).toBe('hero_rogue_bow');
    expect(heroLook(pc('human', { mainHand: 'longsword', ranged: 'shortbow' })).model).toBe('hero_rogue_bow');
    expect(heroLook(pc('human', { mainHand: 'shortsword', offHand: 'shield', ranged: 'light_crossbow' })).model).toBe('hero_rogue');
    expect(heroLook(pc('human', DEFENDER)).model).toBe('hero_knight');
  });
});

describe('hero body by outfit', () => {
  it('maps the three fighter presets to their bodies', () => {
    expect(heroBody(pc('human', DEFENDER))).toBe('hero_knight');
    expect(heroBody(pc('human', GREAT))).toBe('hero_knight');   // chain mail: the plate body, with a greatsword in hand
    expect(heroBody(pc('human', ARCHER))).toBe('hero_rogue_bow');
    expect(heroBody(pc('human', TWO_BLADES))).toBe('hero_rogue');   // a knife in each hand, scale painted on
    expect(presetEquipment('fighter', 'great_weapon')).toMatchObject(GREAT);
    expect(previewVisual('human', 'fighter', 'archer').model).toBe('hero_rogue_bow');   // the archer carries a bow (same rig as hero_rogue)
  });
  it('follows gear changes', () => {
    expect(heroBody(pc('human', { armor: 'chain_mail', mainHand: 'longsword' }))).toBe('hero_knight');
    expect(heroBody(pc('human', { armor: 'leather', mainHand: 'longsword' }))).toBe('hero_rogue');
    expect(heroBody(pc('human', { armor: 'hide', mainHand: 'longsword' }))).toBe('hero_barbarian');
    expect(heroBody(pc('human', { mainHand: 'greataxe' }))).toBe('hero_barbarian');
    expect(heroBody(pc('human', { mainHand: 'quarterstaff' }))).toBe('hero_mage');
    expect(heroBody(pc('human', {}))).toBe('hero_mage');
    expect(heroBody(pc('human', { mainHand: 'longsword' }))).toBe('hero_rogue');
    // A bow wins over everything (the archer rig); a crossbow does not.
    expect(heroBody(pc('human', { armor: 'plate', mainHand: 'shortsword', offHand: 'shield', ranged: 'shortbow' }))).toBe('hero_rogue_bow');
    expect(heroBody(pc('human', { armor: 'plate', mainHand: 'shortsword', offHand: 'shield', ranged: 'light_crossbow' }))).toBe('hero_knight');
  });
});

describe('hero look by species', () => {
  const abs = (id: string) => {
    const l = heroLook(pc(id, DEFENDER));
    return { h: l.scale, w: l.scale * l.widthScale };
  };
  it('sizes species', () => {
    expect(abs('human')).toEqual({ h: 1, w: 1 });
    expect(abs('dwarf').h).toBeCloseTo(0.85);
    expect(abs('dwarf').w).toBeCloseTo(1.1);
    expect(abs('halfling').h).toBeCloseTo(0.75);
    expect(abs('elf').w).toBeCloseTo(0.95);
    expect(abs('orc').h).toBeCloseTo(1.08);
    expect(abs('dragonborn').h).toBeCloseTo(1.08);
    expect(abs('tiefling').h).toBe(1);
  });
  it('gives each species its parts and halfling none', () => {
    const parts = (id: string) => heroLook(pc(id, DEFENDER)).attachments.length;
    for (const id of ['dwarf', 'elf', 'orc', 'dragonborn', 'tiefling']) expect(parts(id)).toBeGreaterThan(0);
    expect(parts('human')).toBe(0);
    expect(parts('halfling')).toBe(0);
    expect(heroLook(pc('tiefling', DEFENDER)).attachments.some((p) => p.bone === 'hips')).toBe(true);
  });
  it('treats unknown species as human and returns fresh arrays', () => {
    expect(heroLook(pc('gnome', GREAT))).toMatchObject({ model: 'hero_knight', scale: 1, widthScale: 1, attachments: [] });
    const a = heroVisual(pc('orc', GREAT));
    a.parts![0]!.pos[0] = 99;
    expect(heroVisual(pc('orc', GREAT)).parts![0]!.pos[0]).not.toBe(99);
  });
});

describe('hero skin tone', () => {
  const withSkin = (speciesId: string, skin?: string) => ({ build: { speciesId, choices: skin ? { skin } : {} } as unknown as PlayerCharacter['build'], equipped: DEFENDER });
  it('the look carries the chosen tone, and the species default for an old save without one', () => {
    for (const t of skinPaletteOf('human')!) expect(heroVisual(withSkin('human', t.id)).skin).toBe(t.color);
    expect(heroVisual(withSkin('human')).skin).toBe(defaultSkin('human')!.color);
    expect(heroVisual(withSkin('human', 'moss')).skin).toBe(defaultSkin('human')!.color);
    expect(heroVisual(withSkin('orc', 'forest')).skin).toBe(skinPaletteOf('orc')!.find((t) => t.id === 'forest')!.color);
  });
  it('the fur folk carry no skin', () => {
    expect(heroVisual(withSkin('whiskerfolk', 'tan')).skin).toBeUndefined();
    expect(heroVisual(withSkin('hopling')).skin).toBeUndefined();
  });
  it('the visual cache key changes with the tone, and not when the tone is the default one', () => {
    expect(heroVisualKey(withSkin('human', 'pale'))).not.toBe(heroVisualKey(withSkin('human', 'deep')));
    expect(heroVisualKey(withSkin('human', 'fair'))).toBe(heroVisualKey(withSkin('human')));
  });
  it('previews take the tone from the choices', () => {
    expect(previewVisual('elf', 'fighter', 'archer', { skin: 'umber' }).skin).toBe(skinPaletteOf('elf')!.find((t) => t.id === 'umber')!.color);
  });
  it('scaled and skin-coloured parts follow the tone; dragonborn hair is the scale crest', () => {
    const blue = heroLook(withSkin('dragonborn', 'blue'));
    const gold = heroLook(withSkin('dragonborn', 'gold'));
    expect(blue.attachments[0]!.color).not.toBe(gold.attachments[0]!.color);
    expect(blue.hair).toBeDefined();
    const ear = (id: string) => heroLook(withSkin('elf', id)).attachments.find((p) => p.shape === 'cone')!.color;
    expect(ear('deep')).toBe(skinPaletteOf('elf')!.find((t) => t.id === 'deep')!.color);
    expect(heroLook(withSkin('human', 'tan')).hair).toBeUndefined();
  });
});
