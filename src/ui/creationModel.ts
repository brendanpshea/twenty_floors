/** Pure creation logic, driven only by `CreationOptions` (so classes added to the rules show up without UI changes). */
import { defaultAbilityPlan, type AbilityPlan } from '../core/abilityPlan';
import type { ChoiceOption, ClassInfo } from '../core/types';
import { defaultSkin, isSkinId, skinForFace, skinPaletteOf } from '../core/skin';
import { defaultFace, heroFaces } from './portraits';

export const STYLE_KEY = 'fightingStyle';
export const KIT_KEY = 'startingKit';
export const SUBCLASS_KEY = 'subclass';

export interface ClassCard {
  /** Stable DOM key. */
  key: string;
  classId: string;
  /** Absent for a class without subclasses. */
  subclassId?: string;
  /** "Fighter · Champion" when the class has several subclasses, else the class name. */
  title: string;
  /** The subclass name for a single-subclass class, else the subclass summary. */
  subtitle?: string;
}

/** One card per (class, subclass) pair; a class with one or no subclass is a single card. */
export function classCards(classes: readonly ClassInfo[]): ClassCard[] {
  const out: ClassCard[] = [];
  for (const c of classes) {
    const subs = c.subclasses ?? [];
    if (subs.length <= 1) {
      const s = subs[0];
      out.push({ key: `class-${c.id}`, classId: c.id, ...(s ? { subclassId: s.id, subtitle: s.name } : {}), title: c.name });
    } else {
      for (const s of subs) out.push({ key: `class-${c.id}-${s.id}`, classId: c.id, subclassId: s.id, title: `${c.name} · ${s.name}`, subtitle: s.summary });
    }
  }
  return out;
}

/** The level-1 fighting styles a class offers (empty when it has none). */
export function stylesOf(cls: ClassInfo): ChoiceOption[] {
  return cls.styles ?? cls.choices.find((c) => c.key === STYLE_KEY)?.options ?? [];
}

/** All kits of a class, from its starting-kit choice. */
export function kitsOf(cls: ClassInfo): ChoiceOption[] {
  return cls.choices.find((c) => c.key === KIT_KEY)?.options ?? [];
}

/** Kit ids that fit a style, default first. Without styles (or an unmapped one) every kit of the class. */
export function kitIdsForStyle(cls: ClassInfo, styleId: string | undefined, subclassId?: string): string[] {
  // A subclass that names its kits (the Warlock's patrons) offers only those.
  const own = subclassId ? cls.subclasses?.find((s) => s.id === subclassId)?.kitIds : undefined;
  const all = kitsOf(cls).map((k) => k.id).filter((id) => !own || own.includes(id));
  const mapped = styleId ? cls.styleKits?.[styleId] : undefined;
  const ids = (mapped ?? []).filter((id) => all.includes(id));
  return ids.length > 0 ? ids : all;
}

/** Default ability plan for a class card and style. */
export function planFor(cls: ClassInfo, subclassId: string | undefined, styleId: string | undefined, standardArray?: readonly number[]): AbilityPlan {
  return defaultAbilityPlan(cls, subclassId, styleId, standardArray);
}

/** The face to keep when the species is (re)picked: the current one if it belongs to the species, else the species' first face. */
export function faceFor(speciesId: string, current: string): string {
  return heroFaces(speciesId).includes(current) ? current : defaultFace(speciesId);
}

/**
 * The skin tone to hold for a species, a face and what is picked now: the tone the player picked by hand while it is still a tone
 * of the species, else the one nearest to the face's painting, else the species' default. Undefined for the fur folk (no skin).
 */
export function skinChoiceFor(speciesId: string, face: string, current: string | undefined, picked: boolean): string | undefined {
  if (!skinPaletteOf(speciesId)) return undefined;
  if (picked && isSkinId(speciesId, current)) return current;
  return skinForFace(face) ?? defaultSkin(speciesId)?.id;
}
