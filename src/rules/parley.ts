import { Rng, hashSeed } from '../core/rng';
import type { Creature, FloorPlan, MonsterDef } from '../core/types';
import { ENCOUNTER_TUNING, type PlacedMonster } from './encounters';
import { instantiateMonster } from './monster';
import { generateName, nameBoss, type BossFamily } from './bossNames';
import { PARLEY_FLAG, flagPool, isParleyAlly } from './util';

/**
 * PARLEY (HOUSE RULE, original; docs/DESIGN.md "Parley"). On some floors the foe that carries the floor's key is a TALKER, an intelligent
 * creature, and it offers a game of knights and knaves instead of a fight (src/puzzles/knights). Win: the key, and the talker joins the
 * hero for the rest of the floor (the mirror of escape.ts, where the key-holder flees and joins the boss). Lose: the fight starts at once
 * and the foes get a free surprise round. A parley floor has no bane for the boss (parley replaces it).
 *
 * Pure rules and tuning here; the floor decision is src/gen/parley.ts (from the seed), the flow is src/game/parley.ts.
 */
export const PARLEY_TUNING = {
  /** Master switch: false turns parley off everywhere (the floors are then as they were, banes and all). */
  enabled: true,
  /** The share of floors with a foe-carried key (from `minFloor`) that offer a parley. */
  chance: 0.3,
  /** The share of chess-minded talkers (CHESS_TALKERS) that offer chess rather than knights and knaves. */
  chessChance: 0.75,
  minFloor: 3,
  /** No parley on the last floor (the lair) or the floors the key never reaches. */
  maxFloor: 19,
  /** The bot plays parley: it wins with a logistic chance around this rating (a decent player, on the 1..10 scale) ... */
  botRating: 5.5,
  /** ... and this slope (per rating point). */
  botSlope: 0.9,
  /** The ally leaves the hero after a fight when it is at or below this share of its hit points (0: it stays until it falls or the floor ends). */
  allyLeavesAt: 0,
  /** A multiplier on the ally's hit points when it joins. */
  allyHp: 1,
  /**
   * The hero's social skill (perks.ts `socialSkill`): each point gives the talker that joins `allyHpPerPoint` more hit points. After a lost game one
   * check against `graceDc` + floor / 4 keeps the peace long enough to draw: no surprise round. A won game against `giftDc` + floor / 4 brings a gift (a consumable).
   */
  allyHpPerPoint: 0.04,
  graceDc: 11,
  giftDc: 14,
};

/** The social check after a parley (see PARLEY_TUNING): 'grace' after a loss, 'gift' after a win. */
export function parleyCheck(rng: Rng, bonus: number, depth: number, kind: 'grace' | 'gift'): { total: number; dc: number; success: boolean } {
  const dc = (kind === 'grace' ? PARLEY_TUNING.graceDc : PARLEY_TUNING.giftDc) + Math.floor(depth / 4);
  const total = rng.die(20) + bonus;
  return { total, dc, success: total >= dc };
}

/** Test and measurement control, like KIT_CONTROL: 'auto' rolls from the seed, 'on' makes every floor with a foe-carried key a parley floor, 'off' none. */
export const PARLEY_CONTROL: { mode: 'auto' | 'on' | 'off' } = { mode: 'auto' };

/**
 * The creatures that may offer a parley: intelligent talkers only. Never beasts, oozes, plants, constructs, elementals or mindless undead
 * (the zombies, skeletons and the like), and no dragons of the lair. Ids of the monster list (src/data/monsters).
 */
export const PARLEY_TALKERS: readonly string[] = [
  // Humanoids: captains, priests, mages, duellists.
  'bandit_captain', 'priest', 'hobgoblin_captain', 'knight', 'guard_captain', 'warrior_veteran', 'cultist_fanatic', 'mage', 'archmage',
  'pirate_captain', 'assassin', 'gladiator', 'druid', 'battle_mage', 'arena_champion', 'nightblade', 'blackguard', 'warlord', 'dragonsworn_knight',
  // Fey and hags.
  'green_hag', 'sea_hag', 'night_hag', 'dryad', 'satyr', 'centaur_trooper',
  // Fiends and their kin: devils, rakshasa, nagas, sphinx, oni.
  'imp', 'incubus', 'lamia', 'spirit_naga', 'guardian_naga', 'sphinx_of_lore', 'oni', 'rakshasa', 'bearded_devil', 'barbed_devil', 'chain_devil', 'glabrezu', 'erinyes', 'ice_devil', 'medusa',
  // Undead that think: vampires, wights, a banshee, a lich.
  'vampire_spawn', 'vampire', 'wight', 'wight_lord', 'banshee_queen', 'lich',
];

/** Creature types a talker is never (a belt-and-braces check for the tests, and for any future entry added by hand). */
export const NEVER_TALKERS: readonly string[] = ['beast', 'ooze', 'plant', 'construct', 'elemental'];

/**
 * Chess-minded talkers (HOUSE RULE): the ones that would rather play chess than knights and knaves. Wizards and liches, the old and
 * learned undead, nagas and the sphinx, and the knights and captains who drill with a board. On a floor whose key is carried by one of
 * these the game is chess `PARLEY_TUNING.chessChance` of the time; every other talker plays knights and knaves.
 */
export const CHESS_TALKERS: readonly string[] = [
  'mage', 'archmage', 'battle_mage', 'lich', 'wight_lord', 'wight', 'vampire', 'vampire_spawn', 'banshee_queen', 'sphinx_of_lore', 'spirit_naga', 'guardian_naga',
  'sea_hag', 'night_hag', 'knight', 'guard_captain', 'warlord', 'dragonsworn_knight', 'priest', 'rakshasa', 'oni', 'nightblade',
];

export type ParleyGame = 'knights' | 'chess';

/** Which game this floor's talker offers, from the floor seed. Deterministic. */
export function parleyGame(seed: number, defId: string): ParleyGame {
  if (!CHESS_TALKERS.includes(defId)) return 'knights';
  return new Rng(hashSeed(seed, 'parley:game')).chance(PARLEY_TUNING.chessChance) ? 'chess' : 'knights';
}

export const isTalkerDef = (defId: string): boolean => PARLEY_TALKERS.includes(defId);

export { PARLEY_FLAG, isParleyAlly };

/** Whether this floor offers a parley, from its seed. Needs a foe-carried key (the plan's lock and its key are already placed). Deterministic. */
export function parleyFloor(plan: Pick<FloorPlan, 'seed' | 'depth' | 'theme' | 'lair' | 'lock'>): boolean {
  if (!PARLEY_TUNING.enabled || PARLEY_CONTROL.mode === 'off') return false;
  if (plan.lair || plan.theme === 'lair' || plan.depth < PARLEY_TUNING.minFloor || plan.depth > PARLEY_TUNING.maxFloor) return false;
  if (!plan.lock || plan.lock.key.in !== 'carrier') return false;
  if (PARLEY_CONTROL.mode === 'on') return true;
  return new Rng(hashSeed(plan.seed, 'parley')).chance(PARLEY_TUNING.chance);
}

const strengthOf = (m: PlacedMonster, defs: readonly MonsterDef[]): number => defs.find((d) => d.id === m.creature.defId)?.xp ?? m.creature.maxHp;

/**
 * Make the floor's key-carrier a talker, before the floor is built (so the game and the balance harness agree). In the key's room the
 * strongest talker already there carries it; with none, the strongest foe of the room (never the boss) is swapped for a talker of about
 * its strength that the floor's theme and depth allow, named like a boss (a made-up name and epithet). Returns the carrier's id, or null
 * when the floor is no parley floor or has nobody to swap. Mutates `placed` (one creature may be replaced). Deterministic from the plan.
 */
export function planParleyCarrier(plan: FloorPlan, placed: PlacedMonster[], defs: readonly MonsterDef[]): string | null {
  const key = plan.lock?.key;
  if (!plan.parley || key?.in !== 'carrier') return null;
  const isBoss = (m: PlacedMonster): boolean => m.creature.resources['_boss'] !== undefined;
  const room = placed.filter((m) => m.roomId === key.room && !isBoss(m));
  const pool = room.length > 0 ? room : placed.filter((m) => !isBoss(m) && m.roomId !== plan.lock?.room);
  const strongest = (list: PlacedMonster[]): PlacedMonster | undefined => list.reduce<PlacedMonster | undefined>((b, m) => (b === undefined || strengthOf(m, defs) > strengthOf(b, defs) ? m : b), undefined);
  const talker = strongest(pool.filter((m) => isTalkerDef(m.creature.defId)));
  if (talker) return talker.creature.id;
  const victim = strongest(pool);
  if (!victim) return null;
  const rng = new Rng(hashSeed(plan.seed, 'parley:swap'));
  const target = strengthOf(victim, defs);
  const fits = (d: MonsterDef): boolean => {
    if (!isTalkerDef(d.id) || plan.depth < (ENCOUNTER_TUNING.monsterMinDepth[d.id] ?? 1) || plan.depth > (ENCOUNTER_TUNING.monsterMaxDepth[d.id] ?? Infinity)) return false;
    return d.cr <= Math.max(1, plan.depth * 1.3) + 2;
  };
  let cands = defs.filter((d) => fits(d) && d.themes.includes(plan.theme));
  if (cands.length === 0) cands = defs.filter(fits);
  if (cands.length === 0) return null;
  const scored = cands.map((d) => ({ d, s: Math.abs(Math.log(Math.max(1, d.xp) / Math.max(1, target))) + rng.next() * 0.35 })).sort((a, b) => a.s - b.s || (a.d.id < b.d.id ? -1 : 1));
  const def = (scored[0] as { d: MonsterDef }).d;
  const fresh = instantiateMonster(def, victim.creature.id, { ...victim.creature.pos });
  nameBoss(fresh, hashSeed(plan.seed, 'parley:name'), undefined, def.type);
  victim.creature = fresh;
  return fresh.id;
}

/** The talker becomes the hero's ally for the rest of the floor, heartier for a hero good with people (`social`). Mutates and returns it. */
export function makeParleyAlly(c: Creature, social = 0): Creature {
  c.faction = 'ally';
  c.resources[PARLEY_FLAG] = flagPool('parley');
  const hp = PARLEY_TUNING.allyHp * (1 + PARLEY_TUNING.allyHpPerPoint * Math.max(0, social));
  if (hp !== 1) {
    const full = c.hp >= c.maxHp;
    c.maxHp = Math.max(1, Math.round(c.maxHp * hp));
    c.hp = full ? c.maxHp : Math.min(c.hp, c.maxHp);
  }
  return c;
}

/** Whether an ally at this hit point share leaves the hero after a fight (PARLEY_TUNING.allyLeavesAt). */
export const allyLeaves = (c: Pick<Creature, 'hp' | 'maxHp'>): boolean => PARLEY_TUNING.allyLeavesAt > 0 && c.hp > 0 && c.hp <= c.maxHp * PARLEY_TUNING.allyLeavesAt;

/** The chance the bot wins a parley at a puzzle difficulty (1..10): logistic around PARLEY_TUNING.botRating. */
export function botWinChance(difficulty: number): number {
  return 1 / (1 + Math.exp(-PARLEY_TUNING.botSlope * (PARLEY_TUNING.botRating - difficulty)));
}

// ---------------------------------------------------------------------------------------------------- the voice

/** What a talker says as it offers the game, by family (src/rules/bossNames.ts): short, in its voice, nothing gory. */
const OFFER_LINES: Record<BossFamily, string[]> = {
  humanoid: ['Care for a game? Win and the key is yours.', 'Words before swords. A puzzle, then?', 'Let us settle this with our heads.'],
  fiend: ['A wager, then. Win, and the key is yours.', 'Everything has a price. Name your game.', 'Let us make a small bargain.'],
  hag: ['A riddle, dearie? Win and the key is yours.', 'Sit. Play with me a while.', 'Truths and lies, dearie. Sort them out.'],
  undead: ['A game. I have the time. You do not.', 'Answer true, and I will let you pass.', 'Let us wager on a puzzle.'],
  goblinoid: ['You smart? Sort my games. Win, take the key.', 'Play me. Win, and I let you pass.', 'Liars and truth-tellers. Tell them apart!'],
  giant: ['Small one, a game? Win and the key is yours.', 'I like a puzzle. You try.', 'Play, or fight. Your pick.'],
  beast: ['A game, little one.', 'Play, or fight.', 'Try a riddle.'],
  dragon: ['A game, little thief. Win, and the key is yours.', 'Amuse me. A puzzle.', 'Wager your wits.'],
};

/** What a chess-minded talker says as it sets up the board, by family. */
const CHESS_OFFER_LINES: Partial<Record<BossFamily, string[]>> = {
  humanoid: ['A game of chess? Win and the key is yours.', 'I keep a board. One problem, then?', 'Chess. Solve my problem and pass.'],
  fiend: ['A game of chess. Win, and the key is yours.', 'A problem on the board. Solve it.'],
  hag: ['Chess, dearie? Solve my little problem.', 'Sit. The pieces are waiting.'],
  undead: ['Chess. I have the time. You do not.', 'The board is set. Find the move.'],
  giant: ['Small one, chess? Find the move.'],
};
const CHESS_OFFER_DEFAULT = ['A game of chess? Win and the key is yours.', 'The pieces are set. Find the move.'];

/** A line for the chess offer card; stable for a floor seed. */
export function chessParleyLine(seed: number, family: BossFamily): string {
  return new Rng(hashSeed(seed, 'parleyline')).pick(CHESS_OFFER_LINES[family] ?? CHESS_OFFER_DEFAULT);
}

/** What it says as the hero wins, and as it loses. */
const WIN_LINES = ['Well played. I follow you.', 'You are sharp. I am yours for the day.', 'A fair game. Lead on.'];
const LOSE_LINES = ['Wrong! Now we fight.', 'Too slow. Draw your steel.', 'A pity. Now, the fight.'];

/** A line for the offer card; stable for a floor seed. */
export function parleyLine(seed: number, family: BossFamily): string {
  const rng = new Rng(hashSeed(seed, 'parleyline'));
  return rng.pick(OFFER_LINES[family] ?? OFFER_LINES.humanoid);
}
export const parleyWinLine = (seed: number): string => new Rng(hashSeed(seed, 'parleywin')).pick(WIN_LINES);
export const parleyLoseLine = (seed: number): string => new Rng(hashSeed(seed, 'parleylose')).pick(LOSE_LINES);

/** The pack's own names: never a person in a game or a lesson here (the names come from the game's own made-up name generator). */
export const PACK_NAMES: ReadonlySet<string> = new Set(['Abel', 'Bob', 'Alice', 'Bess', 'Agnes', 'Beatrice', 'Arthur', 'Basil', 'Clara', 'Carol', 'Conrad', 'Cedric']);

/** Made-up names for the people in the practice lessons: the same name source as the parley's, fixed, so the lessons read the same every time. */
export function practiceNames(count = 3): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < count && i < 200; i++) {
    const name = generateName('humanoid', new Rng(hashSeed(1, `parley:practice:${i}`)));
    if (!out.includes(name) && !PACK_NAMES.has(name) && !out.some((o) => o[0] === name[0])) out.push(name);
  }
  return out;
}
