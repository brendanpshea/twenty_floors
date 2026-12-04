import type { HeroDress, PlayerCharacter, VisualPart, VisualSpec } from '../core/types';
import { coatFor, furKindOf, FLOPPY_FACES, type FurSpec } from '../core/fur';
import { skinFor, SKIN_KEY } from '../core/skin';
import { CLASSES } from '../rules/classes';
import { getItem } from '../rules/items';
import { gearLook, heroBody, type HeroBody } from './heroGear';

/** What the hero is drawn as: a body model chosen by build, proportions by species, small kit-bashed species parts. */
export interface HeroLook {
  model: string;
  /** Height multiplier on the model's own scale. */
  scale: number;
  /** Width relative to height (the body is drawn scale * widthScale wide): above 1 stocky, below 1 slim. */
  widthScale: number;
  /** Skin tone (0xRRGGBB) painted on the head, hands and any bare skin, from the build's skin choice (species default when unset); absent for the fur folk. */
  skin?: number;
  /** Hair colour where the species' hair is not the rig's own (dragonborn crest, tiefling and orc dark hair). */
  hair?: number;
  attachments: VisualPart[];
  /** Armour colours, held-gear glow, hidden rig pieces and coded accessories from the equipped gear (src/game/heroGear.ts). */
  dress?: HeroDress;
  hide: string[];
  accessories: string[];
  /** Fur, ears, muzzle and tail (Whiskerfolk, Hoplings). */
  fur?: FurSpec;
}

export { heroBody };
export type { HeroBody };

/** True when the ranged slot holds a bow (not a crossbow): the archer is drawn with a bow in the off hand (model hero_rogue_bow, same rig as hero_rogue). */
export function hasBow(pc: Pick<PlayerCharacter, 'equipped'>): boolean {
  const it = pc.equipped.ranged ? getItem(pc.equipped.ranged) : undefined;
  return !!it?.weapon && /bow$/i.test(it.id) && !/crossbow/i.test(it.id);
}

// Palette matched to the models' skin and trim.
const HORN = 0x2a1a22;
const BONE = 0xe8dcc0;
const SCALE_RED = 0xb4562e;
const SCALE_DARK = 0x7c3a22;
/** The elf's ear cones are skin-coloured: this stand-in colour is replaced by the hero's tone. */
const EAR = 0xf0c0a0;

/** A colour scaled by `k` (0..1 darkens). */
export function shade(color: number, k: number): number {
  const ch = (shift: number): number => Math.min(255, Math.round(((color >> shift) & 255) * k));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

interface SpeciesLook {
  /** Height multiplier. */
  height: number;
  /** Absolute width multiplier (human = 1). */
  width: number;
  parts?: VisualPart[];
  /** Hair colour as a function of the skin tone, for species whose hair is not the rig's own. */
  hair?: (skin: number) => number;
}

// Part coordinates are in the model's bone space: head bone origin at the neck, +y up, +z forward (head about 0.5 wide).
const SPECIES_LOOK: Record<string, SpeciesLook> = {
  human: { height: 1, width: 1 },
  dwarf: {
    height: 0.85,
    width: 1.1,
    parts: [
      { shape: 'box', bone: 'head', pos: [0, 0.1, 0.52], size: [0.42, 0.26, 0.14], color: 0x8a4a22 },
      { shape: 'cone', bone: 'head', pos: [0, -0.12, 0.5], size: [0.2, 0.34, 0.2], rot: [Math.PI, 0, 0], color: 0x8a4a22 },
    ],
  },
  elf: {
    height: 1.03,
    width: 0.95,
    parts: [{ shape: 'cone', bone: 'head', pos: [0.55, 0.62, 0], size: [0.1, 0.5, 0.1], rot: [0, 0, -1.2], color: EAR, mirror: true }],
  },
  halfling: { height: 0.75, width: 0.75 },
  whiskerfolk: { height: 0.97, width: 0.93 },
  hopling: { height: 0.78, width: 0.8 },
  orc: {
    height: 1.08,
    width: 1.1,
    hair: () => 0x26261f,
    parts: [{ shape: 'cone', bone: 'head', pos: [0.2, 0.2, 0.55], size: [0.08, 0.3, 0.08], rot: [0.2, 0, 0], color: BONE, mirror: true }],
  },
  dragonborn: {
    height: 1.08,
    width: 1.04,
    hair: (skin) => shade(skin, 0.7),
    parts: [
      { shape: 'box', bone: 'head', pos: [0, 0.2, 0.7], size: [0.26, 0.16, 0.2], color: SCALE_RED },
      { shape: 'cone', bone: 'head', pos: [0.5, 0.35, -0.05], size: [0.1, 0.45, 0.1], rot: [0, 0, -1.9], color: SCALE_DARK, mirror: true },
      { shape: 'cone', bone: 'head', pos: [0, 1.1, -0.25], size: [0.12, 0.4, 0.12], rot: [-0.5, 0, 0], color: SCALE_DARK },
    ],
  },
  tiefling: {
    height: 1,
    width: 1,
    hair: () => 0x2b2030,
    parts: [
      { shape: 'cone', bone: 'head', pos: [0.3, 1.12, 0.05], size: [0.09, 0.55, 0.09], rot: [0.15, 0, -0.3], color: HORN, mirror: true },
      { shape: 'cone', bone: 'hips', pos: [0, 0.05, -0.55], size: [0.07, 1.1, 0.07], rot: [-1.95, 0, 0.35], color: HORN },
    ],
  },
};

const FALLBACK: SpeciesLook = { height: 1, width: 1 };

/** Skin-coloured parts follow the tone: a dragonborn's snout, horns and spines are its scales (lighter snout, darker horns); an elf's ears are its skin. */
function bodyColor(color: number, skin: number): number {
  return color === SCALE_RED ? shade(skin, 0.9) : color === SCALE_DARK ? shade(skin, 0.55) : color === EAR ? skin : color;
}

/** The hero's look: a pure function of the character (species id + gear). Unknown species get human proportions. */
export function heroLook(pc: Pick<PlayerCharacter, 'build' | 'equipped'>): HeroLook {
  const sp = SPECIES_LOOK[pc.build.speciesId] ?? FALLBACK;
  const kind = furKindOf(pc.build.speciesId);
  const choices = pc.build.choices ?? {};
  // Hopling Medium: a taller build than the Small default.
  const medium = pc.build.speciesId === 'hopling' && choices['hoplingSize'] === 'medium';
  const height = medium ? 0.95 : sp.height;
  const face = typeof pc.build.portrait === 'string' ? /_(\d+)$/.exec(pc.build.portrait) : null;
  const fur: FurSpec | undefined = kind
    ? { kind, coat: coatFor(kind, choices['fur']).id, ...(kind === 'rabbit' && face && FLOPPY_FACES.has(Number(face[1])) ? { flop: true } : {}) }
    : undefined;
  const skin = skinFor(pc.build.speciesId, choices[SKIN_KEY]);
  const model = heroBody(pc);
  const gear = gearLook(pc.equipped, model, pc.build.speciesId);
  return {
    model,
    hide: gear.hide,
    accessories: gear.accessories,
    ...(gear.dress ? { dress: gear.dress } : {}),
    scale: height,
    widthScale: (medium ? 0.95 : sp.width) / height,
    ...(fur ? { fur } : {}),
    ...(skin ? { skin: skin.color } : {}),
    ...(skin && sp.hair ? { hair: sp.hair(skin.color) } : {}),
    attachments: [...(sp.parts ?? []), ...gear.parts].map((p) => ({ ...p, pos: [...p.pos], size: [...p.size], ...(p.rot ? { rot: [...p.rot] } : {}), ...(skin ? { color: bodyColor(p.color, skin.color) } : {}) }) as VisualPart),
  };
}

/** The VisualSpec the renderer draws the hero with. */
export function heroVisual(pc: Pick<PlayerCharacter, 'build' | 'equipped'>): VisualSpec {
  const l = heroLook(pc);
  return {
    model: l.model,
    scale: l.scale,
    widthScale: l.widthScale,
    ...(l.skin !== undefined ? { skin: l.skin } : {}),
    ...(l.hair !== undefined ? { hair: l.hair } : {}),
    ...(l.attachments.length ? { parts: l.attachments } : {}),
    ...(l.fur ? { fur: l.fur } : {}),
    ...(l.hide.length ? { hide: l.hide } : {}),
    ...(l.accessories.length ? { accessories: l.accessories } : {}),
    ...(l.dress ? { dress: l.dress } : {}),
  };
}

/** A cache key for what the hero is drawn as: changes exactly when the figure must be rebuilt (a body swap, new armour, a shield). */
export function heroVisualKey(pc: Pick<PlayerCharacter, 'build' | 'equipped'>): string {
  return JSON.stringify(heroVisual(pc));
}

/** The gear a class preset starts with (by its starting-kit choice), for previews before a character exists. */
export function presetEquipment(classId: string, presetId: string): PlayerCharacter['equipped'] {
  const cls = CLASSES.find((c) => c.id === classId) ?? CLASSES[0];
  const kitId = cls?.presets.find((p) => p.id === presetId)?.choices['startingKit'];
  return { ...(cls?.kits.find((k) => k.id === kitId) ?? cls?.kits[0])?.equipped };
}

/** The look of a hero that does not exist yet: a species and a class preset. */
export function previewVisual(speciesId: string, classId: string, presetId: string, choices: Record<string, string> = {}, portrait?: string): VisualSpec {
  return heroVisual({ build: { speciesId, choices, ...(portrait ? { portrait } : {}) } as unknown as PlayerCharacter['build'], equipped: presetEquipment(classId, presetId) });
}

/** The look of a hero that does not exist yet: a species and a starting kit of the class (what the creation preview shows). */
export function kitVisual(speciesId: string, classId: string, kitId: string, choices: Record<string, string> = {}, portrait?: string): VisualSpec {
  const cls = CLASSES.find((c) => c.id === classId) ?? CLASSES[0];
  const kit = cls?.kits.find((k) => k.id === kitId) ?? cls?.kits[0];
  return heroVisual({ build: { speciesId, choices, ...(portrait ? { portrait } : {}) } as unknown as PlayerCharacter['build'], equipped: { ...kit?.equipped } });
}
