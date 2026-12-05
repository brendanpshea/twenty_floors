import type { CombatBeginOptions, Creature, MonsterDef, PlayerCharacter, Skill } from '../core/types';
import type { Rng } from '../core/rng';
import { getBackground } from './backgrounds';
import { hasFeat } from './feats';
import { effectiveAbilities } from './character';
import { classFor, hasClassFeature } from './classes';
import type { RollMode } from './conditions';
import { getItem } from './items';
import { skillProficiency } from './expertise';
import { creatureTactic } from './tactics';
import { abilityMod } from './util';
import { LONG_EARS_BONUS, speciesHasFlag, speciesSkills } from './species';

/**
 * Stealth and surprise (SRD 5.2.1, "Surprise" and the Stealth skill), rolled once when an encounter starts.
 *
 * There is no sneak button: the hero is always moving carefully. As a fight starts the hero makes one Stealth check
 * against each monster's passive Perception; every monster it equals or beats is Surprised (Disadvantage on its
 * Initiative roll). If it beats them all the hero also opens the fight unseen: Advantage on the first attack, which
 * gives the hero away. Ambush types (lurkers, and monsters trained in Stealth) roll the other way, the best of them
 * against the hero's passive Perception; if it equals or beats it, the hero and the companion are Surprised.
 *
 * HOUSE RULE (Ambush): an unseen hero (beat EVERY monster; never a boss) also opens the fight with a free turn of its own,
 * before Initiative order begins: see CombatBeginOptions.ambush and the `ambushTurn` state in combat.ts.
 *
 * Bosses are always alert: an encounter with the floor's boss has no Stealth contest for the hero, and a boss never
 * ambushes. HOUSE RULE (Stalker): a hero with the `ambushBosses` class feature (the Ranger) is the exception: the contest
 * also runs in a boss encounter (the boss and its escorts can be Surprised, and beating all of them opens the Ambush turn).
 * The boss's own ambush of the hero stays impossible. Only the hero rolls; a companion neither helps nor hinders.
 */

/** The hero's side of the contest. */
export interface StealthHero {
  id: string;
  name: string;
  /** Dexterity modifier, plus the proficiency bonus when trained in Stealth. */
  stealthBonus: number;
  /** Disadvantage when the worn armor has the Stealth disadvantage property. */
  stealthMode: RollMode;
  /** 10 + Wisdom modifier, plus the proficiency bonus when trained in Perception. */
  passivePerception: number;
  /** HOUSE RULE (Stalker): bosses are not always alert to this hero (the `ambushBosses` class feature). */
  stalksBosses?: boolean;
  /** Hopling Hard to Surprise: an ambush never leaves the hero Surprised. */
  unsurprisable?: boolean;
}

/** One monster's side of the contest. */
export interface StealthFoe {
  id: string;
  name: string;
  /** A named boss's epithet: its name then reads without "The". */
  epithet?: string;
  passivePerception: number;
  stealthBonus: number;
  /** A lurker, or trained in Stealth: it tries to ambush the hero. */
  ambusher: boolean;
  /** The floor's boss: always alert. */
  boss: boolean;
  /** It already knows where the hero is (an earlier fight): never surprised, never ambushes. */
  alert?: boolean;
}

export interface StealthResult {
  /** Creature ids with Disadvantage on their Initiative roll. */
  surprised: string[];
  /** The hero starts unseen: Advantage on the first attack. */
  heroUnseen: boolean;
  /** The hero's Stealth total, when the hero rolled. */
  heroRoll?: number;
  /** The ambush roll that counted (the group's lowest), and whether it surprised the hero. */
  ambush?: { id: string; name: string; roll: number; success: boolean };
  /** A boss was in the encounter: no hero contest. */
  bossAlert: boolean;
  /** Log lines, with the numbers. */
  lines: string[];
}

export const NO_STEALTH: StealthResult = { surprised: [], heroUnseen: false, bossAlert: false, lines: [] };

/** The skills the hero is trained in: the class picks plus the background's. */
export function heroSkills(pc: PlayerCharacter): Set<Skill> {
  return new Set<Skill>([...pc.build.skills, ...(getBackground(pc.build.backgroundId)?.skills ?? []), ...speciesSkills(pc.build.speciesId)]);
}

/** The hero's Stealth bonus, armor penalty and passive Perception (expertise doubles the proficiency, see expertise.ts). */
export function heroStealthProfile(pc: PlayerCharacter, name: string = pc.build.name, id = 'player'): StealthHero {
  const ab = effectiveAbilities(pc);
  const armor = pc.equipped.armor ? getItem(pc.equipped.armor)?.armor : undefined;
  return {
    id,
    name,
    stealthBonus: abilityMod(ab.dex) + skillProficiency(pc, 'stealth'),
    stealthMode: armor?.stealthDisadvantage ? 'disadvantage' : 'normal',
    passivePerception: 10 + abilityMod(ab.wis) + skillProficiency(pc, 'perception') + sharpEyes(pc) + longEars(pc),
    ...(stalks(pc) ? { stalksBosses: true } : {}),
    ...(speciesHasFlag(pc.build.speciesId, 'hardToSurprise') ? { unsurprisable: true } : {}),
  };
}

/** Sharp Eyes (feat): +5 to passive Perception and passive Investigation. */
function sharpEyes(pc: PlayerCharacter): number {
  return hasFeat(pc.build, 'sharp_eyes') ? 5 : 0;
}

/** Hopling Long Ears: +5 to passive Perception (not Investigation). */
function longEars(pc: PlayerCharacter): number {
  return speciesHasFlag(pc.build.speciesId, 'longEars') ? LONG_EARS_BONUS : 0;
}

/** Whether the hero's class feature lets it surprise bosses (HOUSE RULE, Stalker). */
export function stalks(pc: PlayerCharacter): boolean {
  const cls = classFor(pc.build);
  return !!cls && hasClassFeature(cls, pc.level, 'ambushBosses');
}

/**
 * The hero's best passive check for spotting traps and which skill it is: passive Perception or passive Investigation
 * (10 + Int + proficiency if trained), whichever is higher. The SRD detects pits and the like with Investigation.
 */
export function heroTrapSense(pc: PlayerCharacter): { passive: number; skill: 'Perception' | 'Investigation' } {
  const ab = effectiveAbilities(pc);
  const perception = 10 + abilityMod(ab.wis) + skillProficiency(pc, 'perception') + sharpEyes(pc) + longEars(pc);
  const investigation = 10 + abilityMod(ab.int) + skillProficiency(pc, 'investigation') + sharpEyes(pc);
  return investigation > perception ? { passive: investigation, skill: 'Investigation' } : { passive: perception, skill: 'Perception' };
}

/** A monster's passive Perception and Stealth from its stat block (10 + Wis modifier, and Dex modifier, when not printed). */
export function foeStealthProfile(c: Creature, def: MonsterDef | undefined, boss: boolean, alert = false): StealthFoe {
  return {
    id: c.id,
    name: c.name,
    ...(c.epithet ? { epithet: c.epithet } : {}),
    passivePerception: def?.passivePerception ?? 10 + abilityMod(c.abilities.wis),
    stealthBonus: def?.stealth ?? abilityMod(c.abilities.dex),
    ambusher: !boss && (creatureTactic(c) === 'lurker' || def?.stealth !== undefined),
    boss,
    alert,
  };
}

function d20(rng: Rng, mode: RollMode): number {
  const a = rng.die(20);
  if (mode === 'normal') return a;
  const b = rng.die(20);
  return mode === 'advantage' ? Math.max(a, b) : Math.min(a, b);
}

/**
 * The once-per-encounter contest. `party` are the hero's companions (Surprised with the hero by an ambush). Rolls, in
 * order: the hero's Stealth (unless a boss is present and the hero does not stalk bosses, or every monster is already alert), then, if every fresh monster
 * is an ambusher, each one's (the lowest counts). A boss encounter has no hero contest (unless the hero stalks bosses) and no ambush.
 */
export function resolveStealth(rng: Rng, hero: StealthHero, foes: readonly StealthFoe[], party: readonly string[] = []): StealthResult {
  const out: StealthResult = { surprised: [], heroUnseen: false, bossAlert: false, lines: [] };
  if (foes.length === 0) return out;
  const fresh = foes.filter((f) => !f.alert);
  const boss = foes.find((f) => f.boss);
  if (boss && !hero.stalksBosses) {
    out.bossAlert = true;
    out.lines.push(`${boss.epithet ? boss.name : `The ${boss.name}`} is alert.`);
  } else if (fresh.length > 0) {
    const roll = d20(rng, hero.stealthMode) + hero.stealthBonus;
    out.heroRoll = roll;
    const beaten = fresh.filter((f) => roll >= f.passivePerception);
    out.surprised.push(...beaten.map((f) => f.id));
    const all = beaten.length === foes.length;
    const list = fresh.map((f) => `${f.name} ${f.passivePerception}${all || beaten.length === 0 ? '' : roll >= f.passivePerception ? ' (surprised)' : ' (alert)'}`).join(', ');
    const armor = hero.stealthMode === 'disadvantage' ? ' (Disadvantage: armor)' : '';
    const verdict = all ? ': surprised.' : beaten.length === 0 ? ': they notice you.' : '.';
    out.lines.push(`Stealth ${roll}${armor} vs passive Perception: ${list}${verdict}`);
    if (all) {
      out.heroUnseen = true;
      out.lines.push('You are unseen.');
    }
  }
  // An ambush needs every fresh monster to be lying in wait, and it surprises only if the hero notices none of them:
  // the lowest roll counts (one clumsy member gives the group away). Boss encounters have no ambush either.
  let best: { f: StealthFoe; roll: number } | undefined;
  if (!boss && fresh.length > 0 && fresh.every((f) => f.ambusher)) {
    for (const f of fresh) {
      const roll = d20(rng, 'normal') + f.stealthBonus;
      if (!best || roll < best.roll) best = { f, roll };
    }
  }
  if (best) {
    const success = best.roll >= hero.passivePerception;
    out.ambush = { id: best.f.id, name: best.f.name, roll: best.roll, success };
    if (success) {
      if (!hero.unsurprisable) out.surprised.push(hero.id);
      out.surprised.push(...party);
      // They were watching: whatever the hero's roll, the hero is not unseen.
      if (out.heroUnseen) {
        out.heroUnseen = false;
        out.lines.pop();
      }
      out.lines.push(`Ambush! ${best.f.name} Stealth ${best.roll} vs passive Perception ${hero.passivePerception}: you're surprised.`);
    } else {
      out.lines.push(`You spot the ${best.f.name} in ambush (Stealth ${best.roll} vs passive Perception ${hero.passivePerception}).`);
    }
  }
  return out;
}


/** The contest for a headless fight (balance harness): monsters looked up by `defId`, no notes. */
export function contestBeginOptions(rng: Rng, pc: PlayerCharacter, hero: Creature, monsters: readonly Creature[], defs: readonly MonsterDef[], boss: boolean, party: readonly string[] = []): CombatBeginOptions {
  const r = resolveStealth(
    rng,
    heroStealthProfile(pc, hero.name, hero.id),
    monsters.filter((m) => !m.dead && m.hp > 0).map((m) => foeStealthProfile(m, defs.find((d) => d.id === m.defId), boss && m.resources['_boss'] !== undefined)),
    party,
  );
  return { surprised: r.surprised, heroUnseen: r.heroUnseen, ...(r.heroUnseen ? { ambush: true } : {}), ...(r.ambush?.success ? { ambushBy: r.ambush.id } : {}) };
}

/**
 * SCOUT: sharp senses show monsters early. A group that has not noticed the hero yet is shown as dim silhouettes once its
 * path distance to the hero is within `AGGRO_RANGE + max(0, passivePerception - 12)` cells (so passive Perception 12 or less
 * adds nothing, 17 adds 5). Passive Perception only (expertise counts), not Investigation. Fog of war is not otherwise lifted.
 */
export const SCOUT = {
  /** Passive Perception below which there is no bonus range. */
  base: 12,
  /** Most extra cells beyond the aggro range. */
  maxExtra: 12,
  /** Silhouette opacity (1 = solid). */
  veil: 0.35,
};

/** Extra cells beyond the aggro range at which the hero scouts a group, from its passive Perception. */
export function scoutExtra(passivePerception: number): number {
  return Math.max(0, Math.min(SCOUT.maxExtra, Math.floor(passivePerception - SCOUT.base)));
}

/** "You hear 3 goblins ahead." / "You hear a goblin ahead." / "You hear something big ahead." (the boss is among them). */
export function scoutLine(names: readonly string[], boss: boolean): string {
  if (boss) return 'You hear something big ahead.';
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  let best = '';
  let bestN = 0;
  for (const [n, k] of counts) if (k > bestN) [best, bestN] = [n, k];
  const total = names.length;
  const lower = best.toLowerCase();
  if (total === 1) return `You hear ${/^[aeiou]/.test(lower) ? 'an' : 'a'} ${lower} ahead.`;
  return `You hear ${total} ${plural(lower)} ahead.`;
}

export function plural(n: string): string {
  if (/(s|x|z|ch|sh)$/.test(n)) return `${n}es`;
  if (/[^aeiou]y$/.test(n)) return `${n.slice(0, -1)}ies`;
  if (/(wolf)$/.test(n)) return n.replace(/wolf$/, 'wolves');
  if (/man$/.test(n)) return n.replace(/man$/, 'men');
  return `${n}s`;
}

/** The hero's Stealth numbers for the combat's Vanish rule (CombatOptions.heroStealth). */
export function heroVanishStealth(pc: PlayerCharacter): { bonus: number; mode: RollMode } {
  const p = heroStealthProfile(pc);
  return { bonus: p.stealthBonus, mode: p.stealthMode };
}
