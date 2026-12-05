import type { ItemDef, PlayerCharacter } from '../core/types';
import { isArcher } from './archer';
import { finalAbilities, toCreature } from './character';
import { GEAR_SCHEDULE, scheduledCharged, scheduledGear, scheduledWorn, type GearBuild, type ScheduledGear } from './gearSchedule';
import { getItem } from './items';

/**
 * The build of a hero as the gear schedule reads it, from its equipment and its scores BEFORE items (so the schedule's own gloves or
 * belts never change the answer). Dexterity build: an archer, Dexterity at least Strength, or a finesse or ranged main weapon.
 * Style: 'bow' for a hero who shoots (isArcher), 'twoWeapon' for two Light weapons, else 'none' (a shield or a two-handed weapon).
 */
export function gearBuildOf(pc: PlayerCharacter): GearBuild {
  const bare: PlayerCharacter = { ...pc, worn: {}, attuned: [] };
  const archer = isArcher(toCreature(bare, { x: 0, y: 0 }));
  const ab = finalAbilities(pc.build);
  const main = pc.equipped.mainHand ? getItem(pc.equipped.mainHand) : undefined;
  const off = pc.equipped.offHand ? getItem(pc.equipped.offHand) : undefined;
  const finesse = main?.weapon?.properties.includes('finesse') === true;
  const dex = archer || ab.dex >= ab.str || finesse || (!main && !!pc.equipped.ranged);
  const light = (i: ItemDef | undefined): boolean => !!i?.weapon?.melee && i.weapon.properties.includes('light');
  const style = archer ? 'bow' : light(main) && light(off) ? 'twoWeapon' : 'none';
  // The Bound Blade Warlock (HOUSE RULE patron) is a Charisma melee fighter on the martial armor, weapon and shield path: no Dexterity gloves, no Rod, no caster list.
  if (pc.build.classId === 'warlock' && pc.build.choices['subclass'] === 'bound_blade') return { dex: false, style: 'none', blade: true };
  const caster = pc.build.classId === 'warlock' || pc.build.classId === 'cleric';
  return { dex, style, ...(pc.build.classId === 'warlock' ? { rod: true } : {}), ...(caster ? { caster: true } : {}) };
}

/** The worn magic items the schedule gives this hero: the build-aware `scheduledWorn`. */
export function scheduledWornFor(pc: PlayerCharacter): string[] {
  const worn = scheduledWorn(pc.level, gearBuildOf(pc));
  // A Cleric attacks with Wisdom (True Strike house rule): a Strength belt or Dexterity gloves do nothing for it, so they are left out.
  return pc.build.classId === 'cleric' ? worn.filter((id) => !id.startsWith('belt_of_giant_strength') && !id.startsWith('gloves_of_dexterity')) : worn;
}

/**
 * The gear the schedule gives this hero: `scheduledGear`, and for a two-weapon hero from 16 the Scimitar of Speed in the off hand
 * in place of the +3 weapon there. (Kept out of `scheduledGear` itself, which the shop reads: the Scimitar is treasure, not stock.)
 */
export function scheduledGearFor(pc: PlayerCharacter): ScheduledGear {
  const out = scheduledGear(pc.level, pc.equipped);
  if (gearBuildOf(pc).style === 'twoWeapon' && pc.level >= GEAR_SCHEDULE.speedFrom && getItem('scimitar_of_speed')) out.offHand = 'scimitar_of_speed';
  return out;
}

/** The charged items the schedule gives this hero beyond `scheduledWornFor` (Warlock only; see GEAR_SCHEDULE.casterCharged). */
export function scheduledChargedFor(pc: PlayerCharacter): { pack: string[]; wand?: { id: string; replaces: string[] } } {
  if (pc.build.classId !== 'warlock' || pc.build.choices['subclass'] === 'bound_blade') return { pack: [] };
  return scheduledCharged(pc.level);
}
