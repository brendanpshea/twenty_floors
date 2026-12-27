import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PlayerCharacter } from '../core/types';
import { FACE_COUNTS } from '../core/heroFace';
import { defaultSkin, skinPaletteOf } from '../core/skin';
import { applyGearIntent, helmModel } from './gear';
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
    const fiend = pc('human', { armor: 'leather', mainHand: 'quarterstaff' });
    expect(heroBody({ ...fiend, build: { ...fiend.build, classId: 'warlock', choices: { subclass: 'fiend' } } })).toBe('hero_mage'); // robes over the leather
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
    const folk = (id: string) => heroLook(pc(id, DEFENDER)).folk;
    for (const id of ['dwarf', 'elf', 'orc', 'dragonborn', 'tiefling']) expect(folk(id)?.kind).toBe(id);
    expect(folk('human')).toBeUndefined();
    expect(folk('halfling')).toBeUndefined();
    expect(heroLook(pc('dragonborn', DEFENDER)).hide).toContain('_head');
  });
  it('treats unknown species as human and returns fresh arrays', () => {
    expect(heroLook(pc('gnome', GREAT))).toMatchObject({ model: 'hero_knight', scale: 1, widthScale: 1, attachments: [] });
    const a = heroVisual(pc('orc', GREAT));
    a.folk!.skin = 99;
    expect(heroVisual(pc('orc', GREAT)).folk!.skin).not.toBe(99);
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
  it('scaled and skin-coloured parts follow the tone', () => {
    const blue = heroLook(withSkin('dragonborn', 'blue'));
    const gold = heroLook(withSkin('dragonborn', 'gold'));
    expect(blue.folk!.skin).not.toBe(gold.folk!.skin);
    expect(heroLook(withSkin('elf', 'deep')).folk!.skin).toBe(skinPaletteOf('elf')!.find((t) => t.id === 'deep')!.color);
    expect(heroLook(withSkin('human', 'tan')).hair).toBeUndefined();
  });
});

describe('hero face and robe', () => {
  const faced = (speciesId: string, portrait: string, equipped: PlayerCharacter['equipped'] = DEFENDER) => ({ build: { speciesId, portrait } as PlayerCharacter['build'], equipped });
  it('there is a look for every painted hero face', () => {
    for (const [species, n] of Object.entries(FACE_COUNTS)) {
      for (let i = 1; i <= n; i++) expect(existsSync(`public/assets/portraits/hero_${species}_${i}.webp`), `${species} ${i}`).toBe(true);
      expect(existsSync(`public/assets/portraits/hero_${species}_${n + 1}.webp`), `${species} ${n + 1} has no look`).toBe(false);
    }
  });
  it('the chosen face sets hair, beard and horns, and changes the cache key', () => {
    expect(heroVisual(faced('human', 'hero_human_2')).folk).toMatchObject({ beard: 'full', style: 'long' });
    expect(heroVisual(faced('dwarf', 'hero_dwarf_5')).folk!.beard).toBeUndefined();
    expect(heroVisual(faced('tiefling', 'hero_tiefling_4')).folk!.horns).toBe('tall');
    expect(heroVisualKey(faced('elf', 'hero_elf_1'))).not.toBe(heroVisualKey(faced('elf', 'hero_elf_6')));
    // A face of another species, as in a hand-edited save, falls back on the species.
    expect(heroVisual(faced('dwarf', 'hero_elf_1')).folk).toEqual(heroVisual(faced('dwarf', 'nonsense')).folk);
  });
  it('a hero in robes is as tall as one in mail, with a smaller head', () => {
    const v = heroVisual(faced('human', 'hero_human_1', { mainHand: 'quarterstaff' }));
    expect(v.model).toBe('hero_mage');
    expect(v.robe).toBeDefined();
    expect(v.headScale).toBeLessThan(1);
    expect(v.scale).toBeGreaterThan(1.1);
    expect(heroVisual(faced('human', 'hero_human_1')).robe).toBeUndefined();
  });
});

describe('class colours and the helmet switch', () => {
  const hero = (classId: string, equipped: PlayerCharacter['equipped'] = DEFENDER, speciesId = 'human') => ({ build: { speciesId, classId } as PlayerCharacter['build'], equipped }) as PlayerCharacter;
  it('two classes in the same gear look different', () => {
    expect(heroVisualKey(hero('fighter'))).not.toBe(heroVisualKey(hero('paladin')));
    expect(heroVisualKey(hero('fighter', GREAT))).not.toBe(heroVisualKey(hero('paladin', GREAT)));
    expect(heroVisual(hero('fighter')).livery!.shield).toBeDefined();
    expect(heroVisual(hero('fighter', GREAT)).livery!.shield).toBeUndefined();
  });
  it('the switch hides the helmet and its plume, and brings them back', () => {
    const on = hero('fighter');
    expect(helmModel(on)).toEqual({ helm: { kind: 'helmet', shown: true } });
    const off = applyGearIntent(on, undefined, { type: 'showHelm', show: false }).pc;
    expect(helmModel(off)).toEqual({ helm: { kind: 'helmet', shown: false } });
    expect(heroVisual(off).hide).toContain('=knight_helmet');
    expect(heroVisual(off).livery!.plume).toBeUndefined();
    expect(applyGearIntent(off, undefined, { type: 'showHelm', show: true }).pc).toEqual(on);
    expect(on.build.hideHelm).toBeUndefined();
  });
  it('is offered only where there is headgear to hide', () => {
    expect(helmModel(hero('warlock', { mainHand: 'quarterstaff' })).helm?.kind).toBe('hat');
    expect(helmModel(hero('fighter', { armor: 'hide', mainHand: 'battleaxe' })).helm?.kind).toBe('hood');
    expect(helmModel(hero('ranger', TWO_BLADES)).helm).toBeUndefined();
    expect(helmModel(hero('fighter', DEFENDER, 'dragonborn')).helm).toBeUndefined();
  });
});
