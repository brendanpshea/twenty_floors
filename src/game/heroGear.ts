import { hasInfernalMantle } from '../data/warlock';
import type { HeroDress, ItemDef, ItemRarity, PlayerCharacter, VisualPart } from '../core/types';
import { getItem } from '../rules/items';

/**
 * What the hero's gear looks like on the mini: a pure function of the equipped items. The body model gives the outfit
 * (knight = plate, rogue = leathers, barbarian = furs, mage = robes), tints and rig pieces refine it, and a few coded
 * accessories fill the gaps (a shield on an archer, a greatsword, a staff). src/game/heroLook.ts folds the result into the
 * VisualSpec; src/render/modelCache.ts draws it. Nothing here touches rendering.
 */

export type HeroBody = 'hero_knight' | 'hero_barbarian' | 'hero_rogue' | 'hero_mage';

/** The armour looks we draw, one per SRD armour; anything else falls back on its category. */
export type ArmorStyle = 'none' | 'padded' | 'leather' | 'studded' | 'hide' | 'chainShirt' | 'scale' | 'breastplate' | 'halfPlate' | 'ringMail' | 'chainMail' | 'splint' | 'plate';

const STYLE_BY_ID: Record<string, ArmorStyle> = {
  padded: 'padded',
  leather: 'leather',
  studded_leather: 'studded',
  hide: 'hide',
  chain_shirt: 'chainShirt',
  scale_mail: 'scale',
  breastplate: 'breastplate',
  half_plate: 'halfPlate',
  ring_mail: 'ringMail',
  chain_mail: 'chainMail',
  splint: 'splint',
  plate: 'plate',
};
const STYLE_BY_CATEGORY = { light: 'leather', medium: 'chainShirt', heavy: 'chainMail' } as const;

/** The item itself, or for a magic variant the mundane item it is based on. */
function baseOf(item: ItemDef | undefined): ItemDef | undefined {
  return item?.baseId ? (getItem(item.baseId) ?? item) : item;
}

export function armorStyle(armorId: string | undefined): ArmorStyle {
  const item = armorId ? getItem(armorId) : undefined;
  if (!item?.armor) return 'none';
  const base = baseOf(item)!;
  return STYLE_BY_ID[base.id] ?? STYLE_BY_ID[item.id] ?? STYLE_BY_CATEGORY[item.armor.category];
}

const METAL: ReadonlySet<ArmorStyle> = new Set(['chainShirt', 'scale', 'breastplate', 'halfPlate', 'ringMail', 'chainMail', 'splint', 'plate']);
/** Styles that put on the knight's helmet; the lighter metal ones go bareheaded so the face and the species' ears and horns read. */
const HELMED: ReadonlySet<ArmorStyle> = new Set(['ringMail', 'chainMail', 'splint', 'plate']);

export type WeaponKind = 'sword' | 'greatsword' | 'dagger' | 'axe' | 'club' | 'staff' | 'wand' | 'bow' | 'other';

const WEAPON_KIND: Record<string, WeaponKind> = {
  longsword: 'sword', shortsword: 'sword', rapier: 'sword', scimitar: 'sword', whip: 'sword', sickle: 'sword',
  greatsword: 'greatsword',
  dagger: 'dagger',
  handaxe: 'axe', battleaxe: 'axe', greataxe: 'axe',
  club: 'club', greatclub: 'club', mace: 'club', morningstar: 'club', flail: 'club', warhammer: 'club', maul: 'club', light_hammer: 'club', war_pick: 'club',
  quarterstaff: 'staff', spear: 'staff', javelin: 'staff', pike: 'staff', glaive: 'staff', halberd: 'staff', lance: 'staff', trident: 'staff',
};

export function weaponKind(id: string | undefined): WeaponKind | undefined {
  const item = id ? getItem(id) : undefined;
  if (!item) return undefined;
  const base = baseOf(item)!;
  if (/wand/.test(base.id)) return 'wand';
  if (!item.weapon) return undefined;
  return WEAPON_KIND[base.id] ?? WEAPON_KIND[item.id] ?? (item.weapon.melee ? 'sword' : 'other');
}

const TWO_HANDED_KINDS: ReadonlySet<WeaponKind> = new Set(['greatsword']);
const isTwoHanded = (id: string | undefined): boolean => !!id && !!getItem(id)?.weapon?.properties.includes('twoHanded');

type Equipped = Pick<PlayerCharacter, 'equipped'>['equipped'];

/** Body by outfit, read from the gear so it follows equipment changes: a bow in the ranged slot -> the archer; a weapon in each hand -> the two-knife rogue rig; metal armour -> knight; hide -> furs; leathers -> rogue; none -> robes for a caster, furs for a two-handed brawler, leathers otherwise. */
export function heroBody(pc: Pick<PlayerCharacter, 'equipped'> & { build?: Partial<PlayerCharacter['build']> }): HeroBody | 'hero_rogue_bow' {
  const eq = pc.equipped;
  if (hasBowIn(eq)) return 'hero_rogue_bow';
  // Two blades: the rogue rig carries a knife in each hand, whatever the armour (metal is painted on).
  if (eq.offHand && getItem(eq.offHand)?.kind === 'weapon') return 'hero_rogue';
  // The Fiend's Warlock wears its robes over the leather.
  const robed = !!pc.build?.classId && hasInfernalMantle(pc.build.classId, pc.build.choices) && getItem(eq.armor ?? '')?.armor?.category === 'light';
  const style = robed ? 'none' : armorStyle(eq.armor);
  if (METAL.has(style)) return 'hero_knight';
  if (style === 'hide') return 'hero_barbarian';
  if (style !== 'none') return 'hero_rogue';
  const main = eq.mainHand ? getItem(eq.mainHand) : undefined;
  const hasShield = !!eq.offHand && getItem(eq.offHand)?.kind === 'shield';
  if (isTwoHanded(eq.mainHand) && !eq.offHand) return 'hero_barbarian';
  if (!hasShield && !(main?.weapon?.category === 'martial') && !(eq.offHand && getItem(eq.offHand)?.kind === 'weapon')) return 'hero_mage';
  return 'hero_rogue';
}

function hasBowIn(eq: Equipped): boolean {
  const it = eq.ranged ? getItem(eq.ranged) : undefined;
  return !!it?.weapon && /bow$/i.test(baseOf(it)!.id) && !/crossbow/i.test(it.id);
}

// Rarity glow colours (a subtle emissive wash on the worn armour or the held weapon).
const GLOW: Record<Exclude<ItemRarity, 'common'>, number> = { uncommon: 0x6ad48a, rare: 0x6aa8ff, veryRare: 0xc08aff, legendary: 0xffc84a };

/** The glow colour of a magic item (by rarity, or by its +N when it has no rarity), or undefined for a plain one. */
export function magicGlow(id: string | undefined): number | undefined {
  const it = id ? getItem(id) : undefined;
  if (!it) return undefined;
  if (it.rarity && it.rarity !== 'common') return GLOW[it.rarity];
  const b = it.magicBonus ?? 0;
  return b >= 3 ? GLOW.veryRare : b === 2 ? GLOW.rare : b === 1 ? GLOW.uncommon : undefined;
}

/** Colours multiplied into the rig's palette, per armour. The knight body is grey steel, the rogue's green leather, the barbarian's blue and red wool. */
const DRESS: Partial<Record<HeroBody, Partial<Record<ArmorStyle, HeroDress>>>> = {
  hero_knight: {
    chainShirt: { body: 0xb4c0d0, arms: 0xa4acb8, legs: 0x9a7e60 },
    scale: { body: 0xffd27a, arms: 0xf0c070, legs: 0x9a7e60 },
    breastplate: { body: 0xe8e4d0, arms: 0x9a7e60, legs: 0x9a7e60 },
    halfPlate: { body: 0xdfe4ee, arms: 0xcdd4e0, legs: 0x8e96a4 },
    ringMail: { body: 0x7e7a6c, arms: 0x7e7a6c, legs: 0x72706a },
    chainMail: { body: 0x96a8c4, arms: 0x96a8c4, legs: 0x8a9ab4 },
    splint: { body: 0x70747e, arms: 0x666a74, legs: 0x5e626c },
    plate: {},
  },
  hero_rogue: {
    padded: { flat: true, body: 0xdccfae, arms: 0xcdbf9c },
    leather: { flat: true, body: 0x9a6a3e },
    studded: { flat: true, body: 0x5c4232, arms: 0x4c382a },
    // Metal on the archer's rig (the bow body is the rogue's): painted flat, with shoulder plates below.
    chainShirt: { flat: true, body: 0xaab4c4, arms: 0x9a7e60 },
    scale: { flat: true, body: 0xc8a060, arms: 0xb08e50 },
    breastplate: { flat: true, body: 0xc8c8c0, arms: 0x9a7e60 },
    halfPlate: { flat: true, body: 0xc8ced8, arms: 0xb8bfca },
    ringMail: { flat: true, body: 0x7a766a, arms: 0x6e6a60 },
    chainMail: { flat: true, body: 0x8e9ab0, arms: 0x7f8ba0 },
    splint: { flat: true, body: 0x6a6e78, arms: 0x5e626c },
    plate: { flat: true, body: 0xc4ccd8, arms: 0xb4bcc8 },
  },
  hero_barbarian: {
    hide: { body: 0xc8a878, arms: 0xc8a878, legs: 0xb89868 },
  },
};

/** Rig pieces by body, matched exactly ('=name') in lower case. */
const RIG: Record<HeroBody, { weapon?: string; offWeapon?: string; shield?: string; helm?: string; baked: ReadonlySet<WeaponKind> }> = {
  hero_knight: { weapon: '=1h_sword', shield: '=badge_shield', helm: '=knight_helmet', baked: new Set(['sword']) },
  hero_barbarian: { weapon: '=1h_axe', shield: '=barbarian_round_shield', helm: '=barbarian_hat', baked: new Set(['axe']) },
  hero_rogue: { weapon: '=knife', offWeapon: '=knife_offhand', baked: new Set(['sword', 'dagger']) },
  hero_mage: { weapon: '=1h_wand', helm: '=mage_hat', baked: new Set(['wand', 'dagger']) },
};
const ACCESSORY_FOR: Partial<Record<WeaponKind, string>> = { greatsword: 'greatsword', axe: 'axe', club: 'spiked_club', staff: 'staff', sword: 'cutlass' };

/** Whether a body model with these pieces hidden still has its helmet, hood or hat on. */
export function wearsHeadgear(body: HeroBody | 'hero_rogue_bow', hide: readonly string[]): boolean {
  const helm = RIG[body === 'hero_rogue_bow' ? 'hero_rogue' : body].helm;
  return !!helm && !hide.includes(helm);
}

/** What the gear adds to a body model. */
export interface GearLook {
  dress?: HeroDress;
  /** Rig pieces to hide (exact lower-case mesh names, '=' prefixed). */
  hide: string[];
  /** Coded accessories (src/render/accessories.ts). */
  accessories: string[];
  /** Kit-bashed primitives on bones. */
  parts: VisualPart[];
}

/** Horned and snouted heads never wear the rig's headgear. */
const BAREHEADED: ReadonlySet<string> = new Set(['tiefling', 'dragonborn']);
const HEADGEAR: Partial<Record<HeroBody, 'helmet' | 'hat' | 'hood'>> = { hero_knight: 'helmet', hero_barbarian: 'hood', hero_mage: 'hat' };

/** The headgear this hero is drawn with by default, or undefined when there is none to show or hide. */
export function headgearOf(pc: { build: { speciesId: string }; equipped: Equipped }): 'helmet' | 'hat' | 'hood' | undefined {
  const model = heroBody(pc);
  return wearsHeadgear(model, gearLook(pc.equipped, model, pc.build.speciesId).hide) ? HEADGEAR[model as HeroBody] : undefined;
}

/** Where a class badge sits on the shield this body carries, in the left hand's frame; undefined without a shield. */
export function shieldFace(look: GearLook, bodyKey: HeroBody | 'hero_rogue_bow'): { at: [number, number, number]; radius: number } | undefined {
  if (look.accessories.includes('hero_shield')) return { at: [0, 0.2, 0.2], radius: 0.27 };
  const own = bodyKey === 'hero_rogue_bow' ? undefined : RIG[bodyKey].shield;
  if (!own || look.hide.includes(own)) return undefined;
  return bodyKey === 'hero_knight' ? { at: [0, 0.03, 0.26], radius: 0.25 } : { at: [0, 0.02, 0.35], radius: 0.25 };
}

/** Gear to look, for a body model chosen by `heroBody` (the rogue_bow model shares the rogue's rig). */
export function gearLook(equipped: Equipped, bodyKey: HeroBody | 'hero_rogue_bow', speciesId?: string, hideHelm = false): GearLook {
  const body: HeroBody = bodyKey === 'hero_rogue_bow' ? 'hero_rogue' : bodyKey;
  const rig = RIG[body];
  const style = armorStyle(equipped.armor);
  const hide: string[] = [];
  const accessories: string[] = [];
  const parts: VisualPart[] = [];

  // Armour: palette per body, a helmet only with the heavy sets, a glow for magic armour.
  const base = DRESS[body]?.[style];
  const glow = magicGlow(equipped.armor);
  const shield = equipped.offHand && getItem(equipped.offHand)?.kind === 'shield' ? equipped.offHand : undefined;
  const shieldGlow = magicGlow(shield);
  const weaponGlow = magicGlow(equipped.mainHand) ?? (bodyKey === 'hero_rogue_bow' ? magicGlow(equipped.ranged) : undefined);
  const armGlow = glow ?? shieldGlow;
  const dress: HeroDress = { ...base, ...(armGlow !== undefined ? { glow: armGlow } : {}), ...(weaponGlow !== undefined ? { weaponGlow } : {}) };
  // Horned and snouted heads (tiefling, dragonborn) go bareheaded so the horns and snout are not hidden or poking through.
  const bareHead = hideHelm || BAREHEADED.has(speciesId ?? '');
  if (rig.helm && (bareHead || (body === 'hero_knight' && !HELMED.has(style)))) hide.push(rig.helm);

  // Shoulder plates on the rogue rig in heavier metal (the knight's own are modelled).
  if (body === 'hero_rogue' && (style === 'scale' || style === 'halfPlate' || style === 'splint' || style === 'plate')) accessories.push('hero_pauldrons');

  // Shield: the knight and barbarian carry their own; the lighter bodies get a round one strapped on.
  if (shield) {
    if (!rig.shield && bodyKey !== 'hero_rogue_bow') {
      accessories.push('hero_shield');
      if (rig.offWeapon) hide.push(rig.offWeapon);
    }
  } else if (rig.shield) hide.push(rig.shield);

  // Weapon: the rig's own when it matches the kind, else a coded one (or nothing for bare hands).
  const kind = weaponKind(equipped.mainHand);
  if (!kind) {
    if (rig.weapon) hide.push(rig.weapon);
  } else if (!rig.baked.has(kind)) {
    const acc = ACCESSORY_FOR[kind];
    if (acc) {
      if (rig.weapon) hide.push(rig.weapon);
      accessories.push(acc);
    }
  }
  if (TWO_HANDED_KINDS.has(kind ?? 'other') && rig.offWeapon && !hide.includes(rig.offWeapon)) hide.push(rig.offWeapon);

  return { ...(Object.keys(dress).length ? { dress } : {}), hide, accessories, parts };
}
