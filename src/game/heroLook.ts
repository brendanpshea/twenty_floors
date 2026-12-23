import type { HeroDress, PlayerCharacter, VisualPart, VisualSpec } from '../core/types';
import { coatFor, furKindOf, FLOPPY_FACES, type FurSpec } from '../core/fur';
import { faceLook, type FolkSpec } from '../core/heroFace';
import { CLASS_LIVERY, type LiverySpec } from '../core/livery';
import { skinFor, SKIN_KEY } from '../core/skin';
import { CLASSES } from '../rules/classes';
import { getItem } from '../rules/items';
import { gearLook, heroBody, shieldFace, wearsHeadgear, type HeroBody } from './heroGear';

/** What the hero is drawn as: a body model chosen by build, proportions by species, small kit-bashed species parts. */
export interface HeroLook {
  model: string;
  /** Height multiplier on the model's own scale. */
  scale: number;
  /** Width relative to height (the body is drawn scale * widthScale wide): above 1 stocky, below 1 slim. */
  widthScale: number;
  /** Skin tone (0xRRGGBB) painted on the head, hands and any bare skin, from the build's skin choice (species default when unset); absent for the fur folk. */
  skin?: number;
  /** Hair colour from the chosen face (src/core/heroFace.ts); absent = the rig's own. */
  hair?: number;
  attachments: VisualPart[];
  /** Armour colours, held-gear glow, hidden rig pieces and coded accessories from the equipped gear (src/game/heroGear.ts). */
  dress?: HeroDress;
  hide: string[];
  accessories: string[];
  /** Species and face pieces: ears, horns, tail, beard, hair. */
  folk?: FolkSpec;
  robe?: VisualSpec['robe'];
  headScale?: number;
  /** Class colours and badge. */
  livery?: LiverySpec;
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

interface SpeciesLook {
  /** Height multiplier. */
  height: number;
  /** Absolute width multiplier (human = 1). */
  width: number;
}

const SPECIES_LOOK: Record<string, SpeciesLook> = {
  human: { height: 1, width: 1 },
  dwarf: { height: 0.85, width: 1.1 },
  elf: { height: 1.03, width: 0.95 },
  halfling: { height: 0.75, width: 0.75 },
  whiskerfolk: { height: 0.97, width: 0.93 },
  hopling: { height: 0.78, width: 0.8 },
  orc: { height: 1.08, width: 1.1 },
  dragonborn: { height: 1.08, width: 1.04 },
  tiefling: { height: 1, width: 1 },
};

const FALLBACK: SpeciesLook = { height: 1, width: 1 };

/** Robe colours by class for a hero on the mage rig, all in the rig's own violet cloth; any other class wears the plain one. */
const ROBE_CLOTH = 0x5a5488;
const ROBES: Record<string, NonNullable<VisualSpec['robe']>> = {
  warlock: { cloth: ROBE_CLOTH, second: 0x2a1c40, trim: 0x5ad0a0 },
  cleric: { cloth: ROBE_CLOTH, second: 0xe0d8c4, trim: 0xe0b040 },
};
const PLAIN_ROBE: NonNullable<VisualSpec['robe']> = { cloth: ROBE_CLOTH, second: 0x343a5c, trim: 0xb8a878 };
/** The mage rig is the smallest and has the roundest head of the hero models: drawn taller, with a smaller head, it reads as a grown caster. */
const MAGE_BUILD = { height: 1.17, head: 0.84 };

const FOLK_KINDS: ReadonlySet<string> = new Set(['human', 'dwarf', 'elf', 'halfling', 'orc', 'dragonborn', 'tiefling']);

/** The species and face as the renderer needs them, or undefined when there is nothing to add to the rig. */
function folkOf(speciesId: string, portrait: unknown, skin: number, covered: boolean): FolkSpec | undefined {
  if (!FOLK_KINDS.has(speciesId)) return undefined;
  const face = faceLook(speciesId, typeof portrait === 'string' ? portrait : undefined);
  const plain = (speciesId === 'human' || speciesId === 'halfling') && !face.beard && (!face.style || face.style === 'short' || face.style === 'bald');
  return plain ? undefined : { kind: speciesId as FolkSpec['kind'], skin, ...face, ...(covered ? { covered } : {}) };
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
  const gear = gearLook(pc.equipped, model, pc.build.speciesId, pc.build.hideHelm === true);
  const portrait = pc.build.portrait;
  const folk = skin ? folkOf(pc.build.speciesId, portrait, skin.color, wearsHeadgear(model, gear.hide)) : undefined;
  // A bald head: the hair swatch is painted in the skin's own tone.
  const looks = faceLook(pc.build.speciesId, typeof portrait === 'string' ? portrait : undefined);
  const hair = skin ? (looks.style === 'bald' ? skin.color : looks.hair) : undefined;
  const mage = model === 'hero_mage';
  const colours = CLASS_LIVERY[pc.build.classId];
  const shield = shieldFace(gear, model);
  const livery: LiverySpec | undefined = colours && {
    ...colours,
    ...(shield ? { shield } : {}),
    ...(model === 'hero_knight' && wearsHeadgear(model, gear.hide) ? { plume: true } : {}),
    ...(mage ? {} : { tabard: true }),
    ...(model === 'hero_knight' ? { rosette: true } : {}),
  };
  return {
    model,
    // A dragonborn's whole head is built in code.
    hide: folk?.kind === 'dragonborn' ? [...gear.hide, '_head'] : gear.hide,
    accessories: gear.accessories,
    ...(gear.dress ? { dress: gear.dress } : {}),
    scale: height * (mage ? MAGE_BUILD.height : 1),
    widthScale: (medium ? 0.95 : sp.width) / height / (mage ? 1.06 : 1),
    ...(mage ? { headScale: MAGE_BUILD.head, robe: ROBES[pc.build.classId] ?? PLAIN_ROBE } : {}),
    ...(fur ? { fur } : {}),
    ...(skin ? { skin: skin.color } : {}),
    ...(hair !== undefined ? { hair } : {}),
    ...(folk ? { folk } : {}),
    ...(livery ? { livery } : {}),
    attachments: gear.parts.map((p) => ({ ...p, pos: [...p.pos], size: [...p.size], ...(p.rot ? { rot: [...p.rot] } : {}) }) as VisualPart),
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
    ...(l.folk ? { folk: l.folk } : {}),
    ...(l.livery ? { livery: l.livery } : {}),
    ...(l.robe ? { robe: l.robe } : {}),
    ...(l.headScale !== undefined ? { headScale: l.headScale } : {}),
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
  return heroVisual({ build: { speciesId, classId, choices, ...(portrait ? { portrait } : {}) } as unknown as PlayerCharacter['build'], equipped: presetEquipment(classId, presetId) });
}

/** The look of a hero that does not exist yet: a species and a starting kit of the class (what the creation preview shows). */
export function kitVisual(speciesId: string, classId: string, kitId: string, choices: Record<string, string> = {}, portrait?: string): VisualSpec {
  const cls = CLASSES.find((c) => c.id === classId) ?? CLASSES[0];
  const kit = cls?.kits.find((k) => k.id === kitId) ?? cls?.kits[0];
  return heroVisual({ build: { speciesId, classId, choices, ...(portrait ? { portrait } : {}) } as unknown as PlayerCharacter['build'], equipped: { ...kit?.equipped } });
}
