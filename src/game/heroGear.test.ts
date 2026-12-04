import { describe, expect, it } from 'vitest';
import { ARMOR, SHIELDS } from '../data/items';
import { MAGIC_ITEMS } from '../data/magicItems';
import { CLASSES } from '../rules/classes';
import { armorStyle, gearLook, heroBody, magicGlow, weaponKind } from './heroGear';
import { heroVisual, heroVisualKey, kitVisual } from './heroLook';
import type { PlayerCharacter } from '../core/types';

type Eq = PlayerCharacter['equipped'];
const look = (equipped: Eq, species = 'human') => {
  const model = heroBody({ equipped });
  return { model, ...gearLook(equipped, model, species) };
};
const pc = (species: string, equipped: Eq) => ({ build: { speciesId: species, choices: {} } as unknown as PlayerCharacter['build'], equipped });

describe('armour styles', () => {
  it('gives every SRD armour its own style and the body of its outfit', () => {
    const styles = ARMOR.map((a) => armorStyle(a.id));
    expect(new Set(styles).size).toBe(ARMOR.length);
    expect(styles).not.toContain('none');
    for (const a of ARMOR) {
      const body = heroBody({ equipped: { armor: a.id, mainHand: 'longsword' } });
      if (a.armor!.category === 'light') expect(['hero_rogue', 'hero_barbarian']).toContain(body);
      else expect(body).toBe(a.id === 'hide' ? 'hero_barbarian' : 'hero_knight');
    }
    expect(armorStyle(undefined)).toBe('none');
    expect(armorStyle('not_an_item')).toBe('none');
  });
  it('reads a magic variant by its base armour', () => {
    const runed = MAGIC_ITEMS.find((i) => i.kind === 'armor' && i.baseId);
    expect(runed).toBeTruthy();
    expect(armorStyle(runed!.id)).toBe(armorStyle(runed!.baseId));
  });
});

describe('armour on the knight body', () => {
  it('tints the heavier sets differently and shows the helmet only with the heavy ones', () => {
    const bodies = ['chain_shirt', 'scale_mail', 'breastplate', 'half_plate', 'ring_mail', 'chain_mail', 'splint'].map((a) => look({ armor: a, mainHand: 'longsword', offHand: 'shield' }).dress?.body);
    expect(new Set(bodies).size).toBe(bodies.length);
    expect(look({ armor: 'chain_shirt', mainHand: 'longsword' }).hide).toContain('=knight_helmet');
    expect(look({ armor: 'half_plate', mainHand: 'longsword' }).hide).toContain('=knight_helmet');
    for (const a of ['ring_mail', 'chain_mail', 'splint', 'plate']) expect(look({ armor: a, mainHand: 'longsword' }).hide).not.toContain('=knight_helmet');
  });
  it('lets horned and snouted species go bareheaded in heavy armour', () => {
    expect(look({ armor: 'plate', mainHand: 'longsword' }, 'dragonborn').hide).toContain('=knight_helmet');
    expect(look({ armor: 'plate', mainHand: 'longsword' }, 'tiefling').hide).toContain('=knight_helmet');
    expect(look({ armor: 'plate', mainHand: 'longsword' }, 'human').hide).not.toContain('=knight_helmet');
  });
});

describe('light armour and none', () => {
  it('paints leathers on the rogue rig', () => {
    for (const a of ['padded', 'leather', 'studded_leather']) {
      const l = look({ armor: a, mainHand: 'shortsword' });
      expect(l.model).toBe('hero_rogue');
      expect(l.dress?.flat).toBe(true);
    }
    expect(new Set(['padded', 'leather', 'studded_leather'].map((a) => look({ armor: a, mainHand: 'dagger' }).dress?.body)).size).toBe(3);
  });
  it('dresses hide as the barbarian furs', () => {
    const l = look({ armor: 'hide', mainHand: 'greataxe' });
    expect(l.model).toBe('hero_barbarian');
    expect(l.dress?.body).toBeDefined();
  });
  it('shows robes for a caster with no armour and a plain barbarian without it', () => {
    expect(look({ mainHand: 'quarterstaff' }).model).toBe('hero_mage');
    expect(look({ mainHand: 'quarterstaff' }).accessories).toContain('staff');
    expect(look({}).model).toBe('hero_mage');
    expect(look({ mainHand: 'greataxe' }).model).toBe('hero_barbarian');
    expect(look({ mainHand: 'greataxe' }).dress).toBeUndefined();
  });
  it('puts the archer in painted metal with shoulder plates when armoured', () => {
    const l = look({ armor: 'scale_mail', mainHand: 'shortsword', ranged: 'longbow' });
    expect(l.model).toBe('hero_rogue_bow');
    expect(l.dress?.flat).toBe(true);
    expect(l.accessories).toContain('hero_pauldrons');
    expect(look({ armor: 'leather', mainHand: 'shortsword', ranged: 'shortbow' }).accessories).not.toContain('hero_pauldrons');
  });
});

describe('shields and weapons', () => {
  it('shows a shield only when one is equipped', () => {
    expect(look({ armor: 'plate', mainHand: 'longsword', offHand: 'shield' }).hide).not.toContain('=badge_shield');
    expect(look({ armor: 'plate', mainHand: 'longsword' }).hide).toContain('=badge_shield');
    expect(look({ armor: 'hide', mainHand: 'greataxe' }).hide).toContain('=barbarian_round_shield');
    expect(look({ armor: 'leather', mainHand: 'shortsword', offHand: 'shield' }).accessories).toContain('hero_shield');
    expect(look({ armor: 'leather', mainHand: 'shortsword', offHand: 'scimitar' }).accessories).not.toContain('hero_shield');
    // The archer's off hand holds the bow: no shield strapped over it.
    expect(look({ armor: 'leather', mainHand: 'shortsword', offHand: 'shield', ranged: 'shortbow' }).accessories).not.toContain('hero_shield');
    for (const s of SHIELDS) expect(look({ armor: 'chain_mail', mainHand: 'longsword', offHand: s.id }).hide).not.toContain('=badge_shield');
  });
  it('draws the weapon kind: the rig own when it matches, a coded one when not, none for bare hands', () => {
    expect(weaponKind('longsword')).toBe('sword');
    expect(weaponKind('greatsword')).toBe('greatsword');
    expect(weaponKind('quarterstaff')).toBe('staff');
    expect(weaponKind('mace')).toBe('club');
    expect(weaponKind('handaxe')).toBe('axe');
    expect(weaponKind('shield')).toBeUndefined();
    expect(look({ armor: 'plate', mainHand: 'longsword' }).accessories).not.toContain('greatsword');
    expect(look({ armor: 'plate', mainHand: 'greatsword' }).accessories).toEqual(['greatsword']);
    expect(look({ armor: 'plate', mainHand: 'greatsword' }).hide).toContain('=1h_sword');
    expect(look({ armor: 'plate', mainHand: 'warhammer' }).accessories).toEqual(['spiked_club']);
    expect(look({ armor: 'plate', mainHand: 'battleaxe' }).accessories).toEqual(['axe']);
    expect(look({ armor: 'plate' }).hide).toContain('=1h_sword');
    expect(look({ armor: 'hide', mainHand: 'greataxe' }).hide).not.toContain('=1h_axe');
    expect(look({ armor: 'hide', mainHand: 'longsword' }).accessories).toEqual(['cutlass']);
  });
  it('keeps both knives for the two-blade rogue and drops the off-hand one for a shield', () => {
    expect(look({ armor: 'leather', mainHand: 'shortsword', offHand: 'scimitar' }).hide).toEqual([]);
    const scaled = look({ armor: 'scale_mail', mainHand: 'shortsword', offHand: 'scimitar' });
    expect(scaled.model).toBe('hero_rogue');
    expect(scaled.dress?.flat).toBe(true);
    expect(look({ armor: 'leather', mainHand: 'shortsword', offHand: 'shield' }).hide).toContain('=knife_offhand');
  });
});

describe('magic gear glow', () => {
  it('glows by rarity and by +N, and not at all for mundane gear', () => {
    expect(magicGlow('chain_mail')).toBeUndefined();
    const plus = MAGIC_ITEMS.filter((i) => i.magicBonus && i.kind === 'armor');
    expect(plus.length).toBeGreaterThan(0);
    for (const i of plus) expect(magicGlow(i.id)).toBeDefined();
    const mundane = look({ armor: 'plate', mainHand: 'longsword' });
    expect(mundane.dress?.glow).toBeUndefined();
    expect(mundane.dress?.weaponGlow).toBeUndefined();
  });
  it('puts the glow on the armour or the weapon it belongs to', () => {
    const arm = MAGIC_ITEMS.find((i) => i.kind === 'armor' && i.magicBonus)!;
    const wep = MAGIC_ITEMS.find((i) => i.kind === 'weapon' && i.magicBonus && i.weapon?.melee)!;
    expect(look({ armor: arm.id, mainHand: 'longsword' }).dress?.glow).toBe(magicGlow(arm.id));
    expect(look({ armor: 'plate', mainHand: wep.id }).dress?.weaponGlow).toBe(magicGlow(wep.id));
    expect(look({ armor: 'plate', mainHand: wep.id }).dress?.glow).toBeUndefined();
  });
});

describe('look as a whole', () => {
  it('changes its key when gear changes and not otherwise', () => {
    const a = pc('human', { armor: 'leather', mainHand: 'shortsword' });
    expect(heroVisualKey(a)).toBe(heroVisualKey(pc('human', { armor: 'leather', mainHand: 'shortsword' })));
    expect(heroVisualKey(a)).not.toBe(heroVisualKey(pc('human', { armor: 'chain_shirt', mainHand: 'shortsword' })));
    expect(heroVisualKey(a)).not.toBe(heroVisualKey(pc('human', { armor: 'leather', mainHand: 'shortsword', offHand: 'shield' })));
    expect(heroVisualKey(a)).not.toBe(heroVisualKey(pc('elf', { armor: 'leather', mainHand: 'shortsword' })));
  });
  it('carries hide, accessories and dress on the VisualSpec', () => {
    const v = heroVisual(pc('human', { armor: 'plate', mainHand: 'greatsword' }));
    expect(v.accessories).toEqual(['greatsword']);
    expect(v.hide).toContain('=1h_sword');
    expect(heroVisual(pc('human', { armor: 'plate', mainHand: 'longsword', offHand: 'shield' })).accessories).toBeUndefined();
  });
  it('gives every class starting kit a valid look', () => {
    for (const c of CLASSES) {
      for (const k of c.kits) {
        const v = kitVisual('human', c.id, k.id);
        expect(v.model).toMatch(/^hero_/);
      }
    }
  });
});
