import type { Creature, MonsterDef, PlayerCharacter } from '../core/types';
import { effectiveAbilities } from './character';
import { MONSTERS } from '../data/monsters';
import { handlingBonus } from './cage';
import { socialSkill } from './perks';
import { skillProficiency } from './expertise';
import { PARLEY_TALKERS } from './parley';
import { BEASTLIKE, NO_SPEECH } from '../data/talk';
import { abilityMod, proficiencyForLevel } from './util';
import { MASK_OF_MANY_FACES } from '../data/warlock';

/**
 * DISGUISE PARLEY (HOUSE RULE, original; warlock only). The invocation Mask of Many Faces (SRD 5.2) lets a Warlock cast Disguise Self (SRD, 1st level
 * illusion) at will, with no slot. HOUSE RULE: every Warlock has it for free from level 2 (an extra invocation: it uses no invocation pick). A disguised Warlock who comes within reach of a group that has not noticed it can TALK instead of fighting:
 * one Influence action (SRD 5.2: a Charisma (Deception) check, DC 15 or the monster's Intelligence score, whichever is higher). Three asks, by
 * how much they ask of the group. HOUSE RULE: the tiers add to the DC:
 *   Ignore me  (+0):  the group lets the hero pass for now. It stays on the floor, half asleep: it wakes and joins a fight that starts within 8 cells of it
 *                      (noise), and it turns on the hero, alerted (no surprise for the hero), when a fight starts in its sight (the disguise drops).
 *   Leave the level (+5): the group walks to the floor's way in and leaves the floor.
 *   Attack the other group (+6): the group marches to the nearest other group and they fight each other, played out on the map.
 *                      The hero may watch or join; survivors are hostile to the hero as usual. While it brawls, the group wears the green "borrowed side" ring (src/render/statusMarks.ts).
 * One group, one talk (the asks, the rolls and the other ways to talk are in src/rules/talk.ts): a failed ask is answered by an Intelligence (Investigation) check of the group's sharpest mind against the Warlock's spell
 * save DC (Disguise Self, SRD: a creature can use its action to inspect the disguise and see through it with an Investigation check). On a success the
 * hero is found out and the group gets a surprise round; otherwise the hero may ask once more (+5 to the DC for every failure) or back off.
 *
 * Who cannot be talked to: the mindless (Intelligence 3 or less, oozes, constructs, plants, elementals, beasts and the undead that do not speak),
 * creatures that see through illusions (Truesight), groups that already fought the hero on this floor, and bosses (no ask at all). No XP rule of its own:
 * a creature that leaves or dies is handled as the engine already handles one that fled or fell.
 * Pure rules and tuning here; the flow is src/game/disguiseTalk.ts.
 */
export const DISGUISE_TUNING = {
  /** Master switch (false: no talk anywhere; the harness knob FIT_NO_DISGUISE sets it through DISGUISE_CONTROL). */
  enabled: true,
  /** The Influence action's base DC. */
  baseDc: 15,
  /** HOUSE RULE: what each ask adds to the DC. */
  tier: { ignore: 0, leave: 5, join: 6, attack: 6 } as Record<TalkAsk, number>,
  /** Added to the DC for every failed ask on the same group. */
  failStep: 5,
  /** An ignored group wakes and joins a fight that begins within this many cells of it (straight line). */
  noiseCells: 8,
  /** The free invocation (level) that gives the Warlock Disguise Self at will. */
  minLevel: MASK_OF_MANY_FACES.minLevel,
};

/** Test and measurement control (the balance harness's FIT_NO_DISGUISE): 'off' turns the talk off everywhere. */
export const DISGUISE_CONTROL: { mode: 'auto' | 'off' } = { mode: 'auto' };

/**
 * PLAIN TALK and beasts (HOUSE RULE; who may try what is src/rules/talk.ts): the DC an ask adds, the miss that makes them strike first, and what a
 * family's favourite skill takes off the DC.
 */
export const PLAIN_TALK = { enabled: true, angerBy: 5, likes: 3, tier: { ignore: 0, leave: 3, join: 5, attack: 99 } as Record<TalkAsk, number> };

/** Every member of the group is a beast, or as good as one (no boss): it is handled, not talked to. */
export const isBeastGroup = (group: readonly Creature[]): boolean =>
  group.length > 0 && group.every((c) => c.resources['_boss'] === undefined && (BEASTLIKE.includes(c.defId ?? '') || MONSTERS.find((d) => d.id === c.defId)?.type === 'beast'));

export type TalkAsk = 'ignore' | 'leave' | 'join' | 'attack';
export const TALK_ASKS: readonly TalkAsk[] = ['ignore', 'leave', 'join', 'attack'];

/** The hidden flags of a talked-to monster (they ride in the creature diff of the resume snapshot). */
export const TALKED_FLAG = '_talked';
export const IGNORED_FLAG = '_ignored';
/** A group member found the hero out (the fight that follows opens with the foes' surprise round), and a brawler walking for the hero's side in a group fight. */
export const FOUND_FLAG = '_foundout';
export const BRAWL_FLAG = '_brawl';
export const hasTalkFlag = (c: { resources: Record<string, unknown> }, flag: string): boolean => c.resources[flag] !== undefined;

/** The Warlock has Disguise Self at will (the free invocation from level 2), and the feature is on. Other classes never do. */
export function canDisguise(pc: PlayerCharacter): boolean {
  if (!DISGUISE_TUNING.enabled || DISGUISE_CONTROL.mode === 'off') return false;
  return pc.build.classId === 'warlock' && pc.level >= DISGUISE_TUNING.minLevel;
}

/** Creatures that see through illusions (Truesight in the SRD stat block; the engine's stat blocks drop it, so the ids are listed here). */
export const TRUESIGHT_DEFS: readonly string[] = ['glabrezu', 'erinyes', 'sphinx_of_lore', 'lich', 'pit_fiend', 'marilith', 'horned_devil', 'archmage', 'rakshasa'];

/** Types that are never talked to; undead only when they speak (the parley talkers: vampires, wights, liches...). */
const MINDLESS_TYPES: readonly string[] = ['ooze', 'construct', 'plant', 'elemental', 'beast'];

/** Why this creature cannot be talked to, or null when it can. */
export function noTalkReason(c: Creature, def?: MonsterDef): string | null {
  if (c.resources['_boss'] !== undefined) return 'boss';
  const type = def?.type ?? '';
  if (c.abilities.int <= 3) return 'mindless';
  if (MINDLESS_TYPES.includes(type)) return 'mindless';
  if (type === 'undead' && !PARLEY_TALKERS.includes(c.defId)) return 'mindless';
  if (NO_SPEECH.includes(c.defId ?? '')) return 'mindless';
  if (TRUESIGHT_DEFS.includes(c.defId)) return 'truesight';
  return null;
}

/** A group can be talked to when every member can (one mindless or sharp-eyed member gives it away). `alerted` are the ones that already fought the hero. */
export function groupTalkable(group: readonly { creature: Creature; def?: MonsterDef | undefined }[], alerted: (c: Creature) => boolean): boolean {
  if (group.length === 0) return false;
  if (isBeastGroup(group.map((m) => m.creature))) return group.every((m) => !alerted(m.creature) && !hasTalkFlag(m.creature, TALKED_FLAG));
  return group.every((m) => !alerted(m.creature) && !hasTalkFlag(m.creature, TALKED_FLAG) && noTalkReason(m.creature, m.def) === null);
}

/** The Influence DC for an ask after `fails` failed asks: the higher of 15 and the group's best Intelligence, plus the tier, plus 5 a failure. */
export function talkDc(group: readonly Creature[], ask: TalkAsk, fails: number, mode: 'disguise' | 'plain' | 'beast' = 'disguise'): number {
  const int = group.reduce((m, c) => Math.max(m, c.abilities.int), 0);
  return Math.max(DISGUISE_TUNING.baseDc, int) + (mode !== 'disguise' ? PLAIN_TALK.tier : DISGUISE_TUNING.tier)[ask] + DISGUISE_TUNING.failStep * fails;
}

/** The hero's Charisma (Deception) bonus. */
export function deceptionBonus(pc: PlayerCharacter): number {
  return abilityMod(effectiveAbilities(pc).cha) + skillProficiency(pc, 'deception');
}

/** What the hero adds to an ask: Deception behind a false face, else (or when better) its best social skill. */
export function talkSkill(pc: PlayerCharacter, group: readonly Creature[] = []): { bonus: number; name: string } {
  if (isBeastGroup(group)) return { bonus: handlingBonus(pc), name: 'Animal Handling' };
  const s = socialSkill(pc, effectiveAbilities(pc));
  const d = deceptionBonus(pc);
  if (canDisguise(pc) && d >= s.bonus) return { bonus: d, name: 'Deception' };
  return { bonus: s.bonus, name: s.skill.charAt(0).toUpperCase() + s.skill.slice(1) };
}

/** The Warlock's spell save DC (8 + proficiency + Charisma modifier): what the group's Investigation check must beat to see through Disguise Self. */
export function disguiseSaveDc(pc: PlayerCharacter): number {
  return 8 + proficiencyForLevel(pc.level) + abilityMod(effectiveAbilities(pc).cha);
}

/** The chance a d20 + bonus check reaches the DC (a plain ability check: no automatic hit or miss). */
export const checkChance = (bonus: number, dc: number): number => Math.max(0, Math.min(1, (21 - (dc - bonus)) / 20));

/** The group's best Intelligence modifier (its sharpest mind makes the Investigation check). */
export const groupInvestigation = (group: readonly Creature[]): number => group.reduce((m, c) => Math.max(m, abilityMod(c.abilities.int)), -5);

/** The one of a group that answers "Join me": the strongest. The rest leave. */
export function recruitOf<T extends { creature: Creature }>(group: readonly T[]): T | undefined {
  const worth = (m: T): number => MONSTERS.find((d) => d.id === m.creature.defId)?.xp ?? 0;
  return group.reduce<T | undefined>((b, m) => (!b || worth(m) > worth(b) ? m : b), undefined);
}
/** The hidden mark of a recruit (one a floor). */
export const RECRUIT_FLAG = '_recruit';

/** The nearest other group (by straight distance from a point to each group's centre). Null when there is none. */
export function nearestOtherGroup<T>(from: { x: number; y: number }, groups: readonly { key: T; centre: { x: number; y: number } }[]): T | null {
  let best: { key: T; d: number } | null = null;
  for (const g of groups) {
    const d = Math.max(Math.abs(g.centre.x - from.x), Math.abs(g.centre.y - from.y));
    if (!best || d < best.d) best = { key: g.key, d };
  }
  return best ? best.key : null;
}

/** An ignored group within the noise range of a fight's place joins it, alerted. */
export const wakesFor = (monsterPos: { x: number; y: number }, fightPos: { x: number; y: number }): boolean =>
  Math.max(Math.abs(monsterPos.x - fightPos.x), Math.abs(monsterPos.y - fightPos.y)) <= DISGUISE_TUNING.noiseCells;

/** Log lines (short, plain). */
export const TALK_LINES = {
  join: (who: string): string => `${who} joins you for this floor.`,
  ignore: (who: string, one: boolean): string => `${who} ${one ? 'lets' : 'let'} you pass.`,
  leave: (who: string, one: boolean): string => `${who} ${one ? 'heads' : 'head'} for the way out.`,
  attack: (who: string, other: string, one: boolean): string => `${who} ${one ? 'storms' : 'storm'} off toward ${other}.`,
  seen: 'They see through you!',
};
