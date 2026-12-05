import { ATTUNEMENT_LIMIT, type CompanionState, type PlayerCharacter } from '../core/types';
import { collarId, glovesId, ringProtectionId, rodId } from '../data/magicItems';
import { getItem } from './items';

/**
 * The design gear schedule: what a hero of each level is assumed to carry (the balance floor fit gives it for free) and what
 * the smith's gates must therefore follow (rules/smith.ts reads `heavy`, `medium` and the +N lists below). Heavy armor climbs chain mail, splint at 3, plate at 5, and medium armor
 * scale mail, breastplate at 3, half plate at 5; +1 armor from 5, +2 from 10, +3 from 16; +1 weapons from 4, +2 from 9,
 * +3 from 15; a +1 shield from 8 and +2 from 13; worn magic items from 5 (`worn`). The balance harness plays it as `scheduleGear` (FIT_SMITH=1 plays the gold-bought version instead),
 * the smith opens each step at its level and sells it for gold, and the economy test checks that the gold of the floors reaches it in about two slots of three.
 */
export const GEAR_SCHEDULE = {
  heavy: { base: ['chain_mail', 'splint', 'plate'], from: [1, 3, 5] },
  medium: { base: ['scale_mail', 'breastplate', 'half_plate'], from: [1, 3, 5] },
  armorBonus: [[5, 1], [10, 2], [16, 3]] as [number, number][],
  weaponBonus: [[4, 1], [9, 2], [15, 3]] as [number, number][],
  shieldBonus: [[8, 1], [13, 2]] as [number, number][],
  /**
   * Worn magic items a hero is assumed to have found in boss chests by a level (about one every three floors; never more
   * than the three it can attune to). Each list replaces the one before it.
   */
  worn: [
    [5, ['cloak_of_protection']],
    [7, ['cloak_of_protection', 'stone_of_good_luck']],
    [10, ['cloak_of_protection', 'stone_of_good_luck', 'ring_of_protection']],
    [13, ['cloak_of_protection', 'ring_of_protection', 'belt_of_giant_strength_hill']],
    [16, ['cloak_of_protection', 'ring_of_protection', 'belt_of_giant_strength_fire']],
  ] as [number, string[]][],
  /**
   * The same list for a Dexterity build: Gloves of the Lynx (Dexterity 21) in the place of the hill giant belt and Gloves of the
   * Panther (23) in that of the fire giant belt, one step below the belts' 21 and 25 (the Cat, 19, would be a step the Strength
   * schedule does not have: it has nothing in the belt slot before 13).
   */
  wornDex: [
    [5, ['cloak_of_protection']],
    [7, ['cloak_of_protection', 'stone_of_good_luck']],
    [10, ['cloak_of_protection', 'stone_of_good_luck', 'ring_of_protection']],
    [13, ['cloak_of_protection', 'ring_of_protection', glovesId(21)]],
    [16, ['cloak_of_protection', 'ring_of_protection', glovesId(23)]],
  ] as [number, string[]][],
  /**
   * The Bound Blade Warlock (HOUSE RULE patron, src/data/boundBlade.ts) walks the martial medium-armor and shield path (`medium`, `armorBonus`, `weaponBonus`, `shieldBonus` above:
   * its scale mail, longsword and shield climb with the Ranger's and the Paladin's) and wears the Cloak (5), the Amulet of Health (8: no giant belt helps a Charisma fighter, and
   * the Amulet is the Warlock's own item) and the Ring of Protection (10). The Luckstone and the Rod of the Pact Keeper (a spell bonus, no use to a blade) are left out.
   */
  bladeWorn: [
    [5, ['cloak_of_protection']],
    [8, ['cloak_of_protection', 'amulet_of_health']],
    [10, ['cloak_of_protection', 'amulet_of_health', 'ring_of_protection']],
  ] as [number, string[]][],
  /**
   * What a hero with no shield gets in the place of the +N shield (+1 from 8, +2 from 13): a bow hero Bracers of Archery from 5
   * (+2 damage on every arrow); a two-weapon hero the Scimitar of Speed from 16, in the off hand (+2, Nick, and a bonus attack with
   * the full modifier). The Oathbow is NOT scheduled: next to the +3 longbow it is worse on average (see the note on scheduledWorn).
   */
  bracersFrom: 5,
  speedFrom: 16,
  /**
   * The casters (Cleric, Warlock) wear no +N armor beyond what their armor allows and no +N weapon, so they get the Ring of
   * Protection in its +1/+2/+3 tiers on the weapon-bonus steps (HOUSE RULE for +2 and +3) and the Amulet of Health from 8 (Con 19).
   * With the Cloak (5) and the Luckstone (7) that is more than three: `casterDropFirst`.
   */
  casterRing: [[4, 1], [9, 2], [15, 3]] as [number, number][],
  amuletFrom: 8,
  casterWorn: [[5, ['cloak_of_protection']], [7, ['cloak_of_protection', 'stone_of_good_luck']]] as [number, string[]][],
  /**
   * Very rare and legendary finds for the casters: the Staff of Power (+2 AC, saves and spell attacks, four spells) from 11 and the
   * Robe of the Archmagi (+2 spell DC and attack, advantage on saves against spells; the Warlock's base AC 15 + Dexterity) from 17.
   * Three attunements, so each class gives something up (`casterDropFirst`).
   */
  casterStaffFrom: 11,
  casterRobeFrom: 17,
  /**
   * Caster drop order (id prefixes) when the list asks for more than three attunements. Cleric: Luckstone, Cloak, then the Amulet
   * (from 17: Ring +3, Staff of Power, Robe). Warlock: Luckstone, Cloak, the Ring (the Staff gives the same +2 and more), then the Amulet
   * (from 17: Rod +3, Staff of Power, Robe). The Rod is the Warlock's alone and never goes; the Wand of the War Mage is left to chests
   * (the Rod gives the same attack bonus and the DC besides).
   */
  casterDropFirstWarlock: ['stone_of_good_luck', 'cloak_of_protection', 'ring_of_protection', 'amulet_of_health'],
  casterDropFirstCleric: ['stone_of_good_luck', 'cloak_of_protection', 'amulet_of_health'],
  /**
   * Charged items for the Warlock (the weakest class: it runs out of Pact slots and hit points in room fights). Not worn: they work from the pack.
   * `pack`: no attunement (the Wand of Magic Missiles is SRD no-attunement; the Elemental Gems are used up, one of each kind a floor).
   * `wand`: [fromLevel, wandId, replaces] entries for ONE wand that needs attunement by a spellcaster, taking the place of the first worn
   * attunement in `replaces` (HOUSE RULE swap: the SRD wands need attunement and the Warlock's three are full from 5). The table is EMPTY because
   * the swap measured worse: Wand of Web at 5 and Fireballs at 9 over the Cloak and the Ring cost the Warlock 6 to 10 points a floor on floors
   * 5-10 (the AC and saves are worth more than five charges). The attunement wands stay loot, weighted for the Warlock in lootFit.
   */
  casterCharged: {
    pack: [
      [3, ['wand_of_magic_missiles']],
      [5, ['wand_of_magic_missiles', 'elemental_gem_earth', 'elemental_gem_water', 'elemental_gem_fire']],
    ] as [number, string[]][],
    wand: [] as [number, string, string[]][],
  },
  /** An attunement is dropped in this order when the list asks for more than ATTUNEMENT_LIMIT: the weakest first. */
  dropFirst: ['stone_of_good_luck', 'ring_of_protection', 'cloak_of_protection'],
  /**
   * The Collar of Protection the companion is assumed to wear by floor (found in chests: +1 from floor 6, +2 from 11, +3 from 16).
   * The harness uses the plain +1 id and a representative resistance (fire) for the others; the resistance matters little to a measurement.
   */
  collar: [[6, 1], [11, 2], [16, 3]] as [number, 1 | 2 | 3][],
};

/** The collar the schedule gives the companion on a floor, or undefined before the first one. */
export function scheduledCollar(depth: number): string | undefined {
  const tier = GEAR_SCHEDULE.collar.reduce<1 | 2 | 3 | undefined>((v, [from, t]) => (depth >= from ? t : v), undefined);
  return tier === undefined ? undefined : collarId(tier, 'fire');
}

/** A companion state wearing the collar the schedule expects on this floor (unchanged before the first one). */
export function withScheduledCollar(state: CompanionState, depth: number): CompanionState {
  const collar = scheduledCollar(depth);
  return collar ? { ...state, collar } : state;
}

/** What the schedule needs to know about a hero: whether it is a Dexterity build, and its style. See gearBuildOf (gearBuild.ts). */
export interface GearBuild {
  /** Dexterity is the main score (an archer, a finesse fighter): Gloves of Dexterity in the place of the giant belts. */
  dex: boolean;
  /** 'bow': shoots a longbow or shortbow; 'twoWeapon': two Light weapons; 'none': the rest (shield or two-handed). */
  style: 'none' | 'bow' | 'twoWeapon';
  /** A Warlock: the Rod of the Pact Keeper (+1 from 4, +2 from 9, +3 from 15, the weapon bonus steps) is worn in the place of a +N weapon. */
  rod?: boolean;
  /** A Bound Blade Warlock: the blade list (`GEAR_SCHEDULE.bladeWorn`), the martial armor, weapon and shield path. */
  blade?: boolean;
  /** A Cleric or Warlock: the caster list (Ring of Protection +1..+3 and the Amulet of Health) in place of the martial one. */
  caster?: boolean;
}

/**
 * The worn magic items the schedule gives a hero of this level. Without a build: the Strength list, as before.
 *
 * Attunement: a hero attunes to three items at most. The Strength list already uses all three from 10 (cloak, ring, belt from 13),
 * so a style item (bracers or the Scimitar of Speed) costs one attunement: the Luckstone goes first (it gives only +1 to saves),
 * then the Ring of Protection (immunity to two conditions); the Cloak stays.
 *
 * Oathbow, decided by numbers and left out: against a +3 longbow it trades +3 to hit and +3 damage on every arrow for +3d6 (10.5)
 * and advantage on the ONE sworn enemy. With a longbow +3 shot at 65% for 12.5 (8.1 an arrow) against the Oathbow's 4.75 an arrow
 * off the sworn enemy (50%, 9.5) and 15 on it (75%, 20), it wins only while the sworn enemy takes most of the arrows: boss fights
 * (about 1.8 times the +3 bow on the boss, 0.6 times on the rest); in an ordinary group the first creature hit dies early and the
 * rest are shot at 0.6 times. Averaged over a run it is worse than the +3 bow, so the schedule keeps the +3 bow.
 */
export function scheduledWorn(level: number, build: GearBuild = { dex: false, style: 'none' }): string[] {
  if (build.blade) return GEAR_SCHEDULE.bladeWorn.reduce<string[]>((v, [from, ids]) => (level >= from ? [...ids] : v), []);
  if (build.caster) return casterWorn(level, build);
  const table = build.dex ? GEAR_SCHEDULE.wornDex : GEAR_SCHEDULE.worn;
  const out = [...table.reduce<string[]>((v, [from, ids]) => (level >= from ? ids : v), [])];
  if (build.style === 'bow' && level >= GEAR_SCHEDULE.bracersFrom) out.push('bracers_of_archery');
  if (build.style === 'twoWeapon' && level >= GEAR_SCHEDULE.speedFrom) out.push('scimitar_of_speed');
  const rod = build.rod ? at(level, GEAR_SCHEDULE.weaponBonus) : 0;
  if (rod > 0) out.push(rodId(rod as 1 | 2 | 3));
  const attuned = (): string[] => out.filter((id) => getItem(id)?.attunement);
  for (const drop of GEAR_SCHEDULE.dropFirst) {
    if (attuned().length <= ATTUNEMENT_LIMIT) break;
    const i = out.indexOf(drop);
    if (i >= 0) out.splice(i, 1);
  }
  return out;
}

function casterWorn(level: number, build: GearBuild): string[] {
  const out = [...GEAR_SCHEDULE.casterWorn.reduce<string[]>((v, [from, ids]) => (level >= from ? ids : v), [])];
  const ring = at(level, GEAR_SCHEDULE.casterRing);
  if (ring > 0) out.push(ringProtectionId(ring as 1 | 2 | 3));
  if (level >= GEAR_SCHEDULE.amuletFrom) out.push('amulet_of_health');
  const rod = build.rod ? at(level, GEAR_SCHEDULE.weaponBonus) : 0;
  if (rod > 0) out.push(rodId(rod as 1 | 2 | 3));
  if (level >= GEAR_SCHEDULE.casterStaffFrom) out.push('staff_of_power');
  if (level >= GEAR_SCHEDULE.casterRobeFrom) out.push('robe_of_the_archmagi');
  const attuned = (): string[] => out.filter((id) => getItem(id)?.attunement);
  const order = build.rod ? GEAR_SCHEDULE.casterDropFirstWarlock : GEAR_SCHEDULE.casterDropFirstCleric;
  for (const drop of order) {
    if (attuned().length <= ATTUNEMENT_LIMIT) break;
    const i = out.findIndex((id) => id.startsWith(drop));
    if (i >= 0) out.splice(i, 1);
  }
  return out;
}

const at = (level: number, steps: [number, number][]): number => steps.reduce((v, [from, n]) => (level >= from ? n : v), 0);
const baseOf = (id: string): string => getItem(id)?.baseId ?? id;
const withBonus = (base: string, n: number): string => (n > 0 && getItem(`${base}_plus${n}`) ? `${base}_plus${n}` : base);

export interface ScheduledGear {
  armor?: string;
  mainHand?: string;
  ranged?: string;
  offHand?: string;
}

/** The armor tier (mundane base id) the schedule has for this armor family at a level. */
export function scheduledArmorBase(level: number, current: string): string {
  const b = baseOf(current);
  for (const fam of [GEAR_SCHEDULE.heavy, GEAR_SCHEDULE.medium]) {
    if (!fam.base.includes(b)) continue;
    let out = fam.base[0] as string;
    fam.base.forEach((id, i) => {
      if (level >= (fam.from[i] as number)) out = id;
    });
    return out;
  }
  return b;
}

/** The item ids the schedule has `equipped` become at `level` (what is not in the schedule is left as it is). */
export function scheduledGear(level: number, equipped: Pick<PlayerCharacter['equipped'], 'armor' | 'mainHand' | 'ranged' | 'offHand'>): ScheduledGear {
  const out: ScheduledGear = {};
  if (equipped.armor) out.armor = withBonus(scheduledArmorBase(level, equipped.armor), at(level, GEAR_SCHEDULE.armorBonus));
  const wb = at(level, GEAR_SCHEDULE.weaponBonus);
  if (equipped.mainHand) out.mainHand = withBonus(baseOf(equipped.mainHand), wb);
  if (equipped.ranged) out.ranged = withBonus(baseOf(equipped.ranged), wb);
  const off = equipped.offHand ? getItem(equipped.offHand) : undefined;
  if (off?.kind === 'shield') out.offHand = withBonus(baseOf(off.id), at(level, GEAR_SCHEDULE.shieldBonus));
  else if (off?.weapon && equipped.offHand) out.offHand = withBonus(baseOf(equipped.offHand), wb);
  return out;
}

/** What the schedule gives a Warlock of this level to carry beyond the worn list: pack items, and the one attuned wand with the attunement it replaces. */
export function scheduledCharged(level: number): { pack: string[]; wand?: { id: string; replaces: string[] } } {
  const pack = GEAR_SCHEDULE.casterCharged.pack.reduce<string[]>((v, [from, ids]) => (level >= from ? ids : v), []);
  const w = GEAR_SCHEDULE.casterCharged.wand.reduce<[number, string, string[]] | undefined>((v, e) => (level >= e[0] ? e : v), undefined);
  return { pack: [...pack], ...(w ? { wand: { id: w[1], replaces: w[2] } } : {}) };
}
