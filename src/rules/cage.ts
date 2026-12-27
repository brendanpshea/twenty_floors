import { Rng, hashSeed } from '../core/rng';
import type { Creature, GridPos, PlayerCharacter, ThemeId } from '../core/types';
import { MONSTERS } from '../data/monsters';
import { classFor, preparedAt } from './classes';
import { effectiveAbilities } from './character';
import { skillProficiency } from './expertise';
import { casterFor, getSpell } from './spells';
import { lowestSlot } from './slots';
import { abilityMod, proficiencyForLevel } from './util';

/**
 * THE LOCKED CAGE out of combat (src/core/objects.ts kind 'cage'; the flow is src/game/cage.ts). In a fight the cage is an object to break
 * (src/rules/combat.ts), as before. Between fights the hero can try the lock, bend the bars, break it, cast Knock, or calm or befriend the
 * beast inside. SRD 5.2 where it applies, HOUSE RULE where marked:
 *   Pick the lock  SRD: Dexterity check, plus Proficiency with Thieves' Tools (the Criminal background has it), DC 15. A try that misses by 5 or more
 *                  jams the lock. HOUSE RULE: a plain miss allows one retry at Disadvantage; a second miss jams it. A jammed lock cannot be picked.
 *   Force it       SRD: Strength (Athletics) check, DC 20, to bend the bars. HOUSE RULE: two tries, loud (see NOISE).
 *   Break it       HOUSE RULE: smash it open at once. The beast comes out hostile, but the hero's side acts first (the stealth Ambush turn). Loud.
 *   Knock          SRD (2nd level): the lock opens, no roll. SRD: it makes a loud knock, audible 300 ft: loud. The beast inside is still hostile.
 *   Calm           SRD Influence: Wisdom (Animal Handling) vs DC 13 (HOUSE RULE; the SRD's is 15) or the beast's Intelligence, whichever is higher. A calm beast leaves the floor when the cage
 *                  is opened QUIETLY (the lock picked); a loud opening startles it into a fight. One try.
 *   Befriend       HOUSE RULE: Animal Handling vs DC 17, one try. The beast joins the hero for the rest of the floor (the parley ally, src/rules/parley.ts), heartier the better the hero handles animals.
 *   Animal Friendship (SRD 1st level, Ranger): a beast of Intelligence 3 or less makes a Wisdom save against the spell save DC; charmed, it joins as above.
 *                  HOUSE RULE: the caged group acts as one (one save for all). Uses a slot.
 *   Speak with Animals (SRD 1st level ritual, Ranger): no slot. HOUSE RULE: Advantage on Calm and Befriend, and the beast tells one thing about the floor.
 * HOUSE RULE: on warrens and hold floors a cage sometimes holds a PRISONER instead of a beast. Prisoners never fight and are not in fights: freeing one
 * (lock, bars, Knock) pays a reward (a potion, gold or a hint, from the seed), and the prisoner walks out of the floor.
 */
export const CAGE = {
  lockDc: 15,
  forceDc: 20,
  calmDc: 13,
  befriendDc: 17,
  /** A pick that misses by this much jams the lock. */
  jamBy: 5,
  /** Tries to bend the bars. */
  forceTries: 2,
  /** A loud opening wakes groups this many cells from the cage (the same 8 as the disguise talk's noise). */
  noiseCells: 8,
  /** The share of cages on warrens and hold floors that hold a prisoner. */
  prisonerChance: 0.25,
  prisonerThemes: ['warrens', 'hold'] as readonly ThemeId[],
  /** Who a prisoner may be (ids of the monster list), by their short names. */
  prisoners: ['guard', 'bandit'] as readonly string[],
};

/** Hidden flag of a beast released by Break it: its fight opens with the hero's free turn. Cleared when the fight ends. */
export const CAGE_BREAK_FLAG = '_cagebreak';

export type CageStatus = 'locked' | 'jammed' | 'open';
export type CageMood = 'wild' | 'calm' | 'friend';
export type CageHow = 'pick' | 'force' | 'knock' | 'break';

/** A cage in play (the object's runtime: saved in the resume snapshot as bits). */
export interface CageRuntime {
  status: CageStatus;
  /** Lock picks tried (a first plain miss allows one retry at Disadvantage). */
  picks: number;
  forces: number;
  mood: CageMood;
  calmTried: boolean;
  befriendTried: boolean;
  friendshipTried: boolean;
  /** Speak with Animals was cast here: Advantage on Calm and Befriend. */
  speak: boolean;
  /** Dice rolled here so far (names the rng fork, so a reload does not change a later roll). */
  rolls: number;
  /** The prisoner's monster id, when this cage holds one instead of a beast. */
  captive?: string;
  /** The prisoner of a character's quest (src/game/npc.ts): a person of its own, and the guards' key opens the cage once they are gone. */
  quest?: boolean;
}

export const newCage = (captive?: string): CageRuntime => ({
  status: 'locked', picks: 0, forces: 0, mood: 'wild', calmTried: false, befriendTried: false, friendshipTried: false, speak: false, rolls: 0, ...(captive ? { captive } : {}),
});

/** Whether this cage holds a prisoner (from the floor seed, the cage's id and the theme). Deterministic. */
export function captiveFor(seed: number, objectId: string, theme: ThemeId): string | undefined {
  if (!CAGE.prisonerThemes.includes(theme)) return undefined;
  const rng = new Rng(hashSeed(seed, `cage:captive:${objectId}`));
  if (!rng.chance(CAGE.prisonerChance)) return undefined;
  return rng.pick([...CAGE.prisoners]);
}

// ------------------------------------------------------------------ the hero's numbers

/** Thieves' Tools: the Criminal background (SRD 5.2) has them. No other class or background here does. */
export const hasThievesTools = (pc: PlayerCharacter): boolean => pc.build.backgroundId === 'criminal';

export const lockBonus = (pc: PlayerCharacter): number => abilityMod(effectiveAbilities(pc).dex) + (hasThievesTools(pc) ? proficiencyForLevel(pc.level) : 0);
export const forceBonus = (pc: PlayerCharacter): number => abilityMod(effectiveAbilities(pc).str) + skillProficiency(pc, 'athletics');
export const handlingBonus = (pc: PlayerCharacter): number => abilityMod(effectiveAbilities(pc).wis) + skillProficiency(pc, 'animalHandling');

export type RollMode = 'normal' | 'advantage' | 'disadvantage';

/** The chance a d20 + bonus check reaches the DC, with advantage or disadvantage. */
export function checkOdds(bonus: number, dc: number, mode: RollMode = 'normal'): number {
  const p = Math.max(0, Math.min(1, (21 - (dc - bonus)) / 20));
  return mode === 'advantage' ? 1 - (1 - p) * (1 - p) : mode === 'disadvantage' ? p * p : p;
}

export function rollCheck(rng: Rng, bonus: number, dc: number, mode: RollMode = 'normal'): { roll: number; total: number; dc: number; success: boolean; margin: number } {
  const a = rng.die(20);
  const b = mode === 'normal' ? a : rng.die(20);
  const roll = mode === 'advantage' ? Math.max(a, b) : mode === 'disadvantage' ? Math.min(a, b) : a;
  const total = roll + bonus;
  return { roll, total, dc, success: total >= dc, margin: total - dc };
}

// ------------------------------------------------------------------ what is inside

/** The monster definitions a cage's beasts are (one per held id). */
export const heldDefs = (holds: readonly string[]) => holds.map((id) => MONSTERS.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => m !== undefined);

/** The best Intelligence among the beasts (a prisoner counts as 10). */
export const heldInt = (holds: readonly string[]): number => heldDefs(holds).reduce((m, d) => Math.max(m, d.abilities.int), 1);

export const calmDc = (holds: readonly string[]): number => Math.max(CAGE.calmDc, heldInt(holds));
export const befriendDc = (holds: readonly string[]): number => Math.max(CAGE.befriendDc, heldInt(holds) + 5);

export const pickMode = (c: CageRuntime): RollMode => (c.picks > 0 ? 'disadvantage' : 'normal');
export const pickOdds = (pc: PlayerCharacter, c: CageRuntime): number => checkOdds(lockBonus(pc), CAGE.lockDc, pickMode(c));
export const forceOdds = (pc: PlayerCharacter): number => checkOdds(forceBonus(pc), CAGE.forceDc);
export const handlingMode = (c: CageRuntime): RollMode => (c.speak ? 'advantage' : 'normal');
export const calmOdds = (pc: PlayerCharacter, c: CageRuntime, holds: readonly string[]): number => checkOdds(handlingBonus(pc), calmDc(holds), handlingMode(c));
export const befriendOdds = (pc: PlayerCharacter, c: CageRuntime, holds: readonly string[]): number => checkOdds(handlingBonus(pc), befriendDc(holds), handlingMode(c));

/** The result of one try at the lock: success, a miss that allows a retry, or a jam. */
export function rollPick(rng: Rng, pc: PlayerCharacter, c: CageRuntime): { roll: number; total: number; dc: number; success: boolean; jammed: boolean } {
  const r = rollCheck(rng, lockBonus(pc), CAGE.lockDc, pickMode(c));
  const jammed = !r.success && (r.margin <= -CAGE.jamBy || c.picks >= 1);
  return { roll: r.roll, total: r.total, dc: r.dc, success: r.success, jammed };
}

// ------------------------------------------------------------------ spells

export type CageSpell = 'animal_friendship' | 'speak_with_animals' | 'knock';

/** Whether the hero can cast a cage spell now: it is on the class's list at this level, and a slot is there (Speak with Animals is a ritual: none). */
export function cageSpell(pc: PlayerCharacter, id: CageSpell): { ok: true; slot: number | null } | { ok: false; reason: string } {
  const cls = classFor(pc.build);
  const spell = getSpell(id);
  if (!cls || !spell || !preparedAt(cls, pc.level).some((p) => p.spellId === id)) return { ok: false, reason: `You do not know ${spell?.name ?? id}.` };
  if (id === 'speak_with_animals') return { ok: true, slot: null };
  const slot = lowestSlot(pc.resources, spell.level);
  return slot === null ? { ok: false, reason: 'No spell slot left.' } : { ok: true, slot };
}

/** The hero's spell save DC for the cage spells. */
export function cageSaveDc(pc: PlayerCharacter): number {
  const cls = classFor(pc.build);
  return casterFor(cls?.castingAbility ?? 'wis', effectiveAbilities(pc), pc.level).dc;
}

/** The chance a caged beast fails its Wisdom save against Animal Friendship (null when its Intelligence is above 3: the spell does not touch it). */
export function friendshipOdds(pc: PlayerCharacter, holds: readonly string[]): number | null {
  const defs = heldDefs(holds);
  if (defs.length === 0 || defs.some((d) => d.type !== 'beast' || d.abilities.int > 3)) return null;
  const dc = cageSaveDc(pc);
  // The weakest-willed beast stands for the group's one save (HOUSE RULE: it acts as one); a save is d20 + Wisdom modifier + proficiency if proficient.
  const worst = defs.reduce((m, d) => Math.max(m, abilityMod(d.abilities.wis) + (d.saveProficiencies.includes('wis') ? d.proficiencyBonus : 0)), -5);
  return 1 - checkOdds(worst, dc);
}

// ------------------------------------------------------------------ where things are

const DIRS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];

/** A compass word for where `to` lies from `from` (the map's top is north). */
export function compass(from: GridPos, to: GridPos): string {
  const a = Math.atan2(to.y - from.y, to.x - from.x);
  return DIRS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8] as string;
}

/** What a prisoner gives, from the seed: a potion, gold or a hint. */
export function prisonerReward(seed: number, objectId: string, depth: number): { kind: 'potion'; itemId: string } | { kind: 'gold'; gold: number } | { kind: 'hint' } {
  const rng = new Rng(hashSeed(seed, `cage:reward:${objectId}`));
  const roll = rng.next();
  if (roll < 0.34) return { kind: 'potion', itemId: depth >= 8 ? 'potion_greater_healing' : 'potion_healing' };
  if (roll < 0.67) return { kind: 'gold', gold: Math.round(12 * Math.max(1, depth) * (0.8 + rng.next() * 0.4)) };
  return { kind: 'hint' };
}

// ------------------------------------------------------------------ the bot

/**
 * What the bot does at a cage. A beast cage: Speak with Animals if it can, then Animal Friendship (a beast of
 * Intelligence 3 or less), else Befriend when the odds are fair; once the beast is a friend it opens the lock (the quiet way, else Knock, else Break).
 * A prisoner cage: pick the lock when the odds are fair. Null: leave it.
 */
export function botCageStep(pc: PlayerCharacter, c: CageRuntime, holds: readonly string[]): 'speak' | 'friendship' | 'befriend' | 'pick' | 'knock' | 'force' | 'break' | null {
  if (c.status === 'open') return null;
  const open = (): 'pick' | 'knock' | 'force' | 'break' | null => {
    if (c.status === 'locked' && pickOdds(pc, c) >= 0.3) return 'pick';
    if (cageSpell(pc, 'knock').ok) return 'knock';
    if (c.forces < CAGE.forceTries && forceOdds(pc) >= 0.45) return 'force';
    return c.captive ? null : 'break';
  };
  if (c.captive) return c.status === 'locked' && pickOdds(pc, c) >= 0.5 ? 'pick' : null;
  if (c.mood === 'friend') return open();
  if (!c.speak && cageSpell(pc, 'speak_with_animals').ok) return 'speak';
  if (!c.friendshipTried && friendshipOdds(pc, holds) !== null && (friendshipOdds(pc, holds) as number) >= 0.4 && cageSpell(pc, 'animal_friendship').ok) return 'friendship';
  if (!c.befriendTried && befriendOdds(pc, c, holds) >= 0.45) return 'befriend';
  return null;
}

// ------------------------------------------------------------------ the resume snapshot

/** [status, mood, flags, picks, forces, rolls]: status 0 locked, 1 jammed, 2 open; mood 0 wild, 1 calm, 2 friend; flags: calm 1, befriend 2, friendship 4, speak 8. */
export function cageBits(c: CageRuntime): number[] {
  const status = c.status === 'locked' ? 0 : c.status === 'jammed' ? 1 : 2;
  const mood = c.mood === 'wild' ? 0 : c.mood === 'calm' ? 1 : 2;
  return [status, mood, (c.calmTried ? 1 : 0) | (c.befriendTried ? 2 : 0) | (c.friendshipTried ? 4 : 0) | (c.speak ? 8 : 0), c.picks, c.forces, c.rolls];
}

export function applyCageBits(c: CageRuntime, bits: unknown): void {
  if (!Array.isArray(bits)) return;
  const n = (i: number): number => (typeof bits[i] === 'number' && Number.isFinite(bits[i]) ? (bits[i] as number) : 0);
  c.status = n(0) === 1 ? 'jammed' : n(0) === 2 ? 'open' : 'locked';
  c.mood = n(1) === 1 ? 'calm' : n(1) === 2 ? 'friend' : 'wild';
  const f = n(2);
  c.calmTried = (f & 1) !== 0;
  c.befriendTried = (f & 2) !== 0;
  c.friendshipTried = (f & 4) !== 0;
  c.speak = (f & 8) !== 0;
  c.picks = n(3);
  c.forces = n(4);
  c.rolls = n(5);
}

/** A creature is one of the cage's freed beasts or its prisoner's own (used by the tests). */
export const isCageBorn = (c: Pick<Creature, 'id'>, objectId: string): boolean => c.id.startsWith(`${objectId}_f`);
