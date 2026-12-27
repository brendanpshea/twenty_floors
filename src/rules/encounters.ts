import { quicken } from './morale';
import { LOOKOUTS, canPostLookouts, lookoutKinds, pickLookouts } from './lookouts';
import { applyBossKit, bossKitFor, toughenLateBoss, type BossKit } from './bossKits';
import { lairSpec } from '../core/lair';
import { nameBoss } from './bossNames';
import type { Rng } from '../core/rng';
import type { Creature, FloorPlan, MonsterDef, MonsterTactic, SpawnPost, SpawnSlot, ThemeId } from '../core/types';
import { flexibleAlternative, isFlexible, tacticOf } from './tactics';
import { flagPool } from './util';
import { THEME_TUNING, type ThemeTuning } from './encounterTable';
import { templatesFor, type EncounterTemplate } from './encounterTemplates';
import { instantiateMonster } from './monster';
import { SWARM_TUNING, extraSwarmCells, pickSwarm, swarmBudget, swarmCandidates } from './swarm';
import { CASTER_SCREEN, pickCasterScreen, placeScreen, screenCasters, screenKinds as screenKindsOf } from './casterScreen';
import { LAIR_TUNING } from '../core/lair';
import { buildLairEncounters } from './lairEncounters';

export interface PlacedMonster {
  creature: Creature;
  roomId: number;
  /** Part of a swarm room's crowd (src/rules/swarm.ts). */
  swarm?: boolean;
  /** Part of a caster-screen room (src/rules/casterScreen.ts): the caster or one of the creatures in front of it. */
  screen?: 'caster' | 'screen';
  /** One of a room's lookouts, who run for help (src/rules/lookouts.ts). */
  lookout?: boolean;
}

export interface EncounterTuning {
  budgetByLevel: number[];
  soloFactor: number;
  /**
   * HOUSE RULE (fewer, more dangerous enemies): the budget of an ordinary room as a multiple of the tuned one, by depth (last value repeats).
   * The tuned budgets were found with groups of three to five; one or two strong creatures are weaker than their XP says (fewer turns),
   * except against a hero of the first levels, whom a single brute can fell. Crowds (swarms, caster screens) keep the tuned budget.
   */
  fewFactor: number[];
  roomRoleFactor: { entrance: number; combat: number; treasure: number; passage: number; boss: number };
  perDistance: number;
  distanceBase: number;
  distanceCap: number;
  overshoot: number;
  /** The first monster of a room may cost up to this multiple of the budget. */
  firstOvershoot: number;
  maxMonstersPerRoom: number[];
  maxOverLevel: number;
  /** Up to this floor a monster AT the floor's number (CR 1+) also counts against maxOverLevel. */
  heavyAtLevelUpTo: number;
  /** Boss room: at most this many extra monsters, by depth (index depth-1, last value repeats). */
  maxBossMinions: number[];
  /** Ordinary combat rooms get at least this many monsters when there are enough slots (by depth, last value repeats); a fraction is the chance of one more, e.g. 1.6 = 60% of rooms get two. */
  minMonstersPerRoom: number[];
  /** A group is not topped up to the minimum size once its XP already exceeds the budget by this factor (keeps one big monster alone). */
  topUpLimit: number;
  /** Chance that each possible boss escort actually appears, by depth (same indexing). */
  bossMinionChance: number[];
  roleWeight: { minion: number; standard: number; elite: number; boss: number };
  /** Extra selection weight multiplier per monster id (default 1). */
  monsterWeight: Record<string, number>;
  /**
   * The hero gains a level per floor, so a monster far below the floor's level is not a threat
   * worth a turn: ordinary monsters need a CR of at least floor(depth x this). 0.25 lets a
   * CR 1 monster appear up to floor 7 and a CR 2 monster up to floor 11. If no monster of the
   * theme is that strong, the rule is waived for the floor rather than leaving rooms empty.
   */
  minCrPerDepth: number;
  /**
   * A floor's boss is a boss-role monster of the theme with a CR between depth x these two
   * factors (picked by the floor's dice when several fit, the nearest one when none does), so a
   * theme works at whatever depth it turns up. `bossByDepth` overrides it.
   */
  bossCrBand: [number, number];
  /** At most this many kinds of ordinary monster per floor; a larger cast is sampled per floor. */
  maxCastSize: number;
  /**
   * The upper edge of a floor's cast: an ordinary monster may cost at most this many times the
   * floor's room budget (budgetByLevel), so a theme's tougher monsters wait for deeper floors.
   */
  castBudgetFactor: number;
  /**
   * The lower edge, on the same scale: an ordinary monster worth less than this share of the
   * floor's room budget is not worth a turn and is left out (waived if nothing else is left).
   */
  castFloorFactor: number;
  /**
   * From this depth on, a theme's lesser bosses (not this floor's boss, challenge rating at most
   * depth x eliteBossCr and below the boss's own) join the regular cast as elites.
   */
  eliteBossFromDepth: number;
  eliteBossCr: number;
  /** Monsters that only appear in ordinary rooms from this depth on (default: always). */
  monsterMinDepth: Record<string, number>;
  /** Monsters that stop appearing in ordinary rooms after this depth (default: never). */
  monsterMaxDepth: Record<string, number>;
  /** Explicit boss monster id for a depth (any monster of the theme); otherwise the theme's boss-role monster. */
  bossByDepth: Partial<Record<number, string>>;
  /**
   * Room budget and boss for a theme at a depth, for every pairing a randomized run can produce
   * (see planRunThemes). Generated by the tuner in src/balance/tune.ts; where a pairing has an
   * entry it replaces budgetByLevel and bossByDepth.
   */
  themeTuning: ThemeTuning;
  /**
   * Re-tune correction: a multiplier on the floor's level budget per depth (index depth-1; 1 when missing). The theme table and
   * the quick party model proved a poor guide for the real engine, so the real-engine measurements of src/balance set this.
   */
  depthScale: number[];
  /**
   * Budget multiplier for ordinary combat rooms by depth (index depth-1; 1 when missing). Floors 1-3 have more
   * combat rooms on the main path (src/gen/graph.ts EARLY_MAIN_COMBAT), so each fight is smaller and the floor's
   * total encounter XP stays about where it was with fewer rooms.
   */
  combatFactorByDepth: number[];
  /**
   * Weak monsters that belong to a theme but sit below its cast window (CR under floor(depth x minCrPerDepth), or
   * cheaper than castFloorFactor x the floor's budget), so no ordinary room would ever field them. Each boss-room
   * escort has `escortExtraChance` to be one of these instead of the regular pick (an old retainer, a pet, a hanger-on
   * of the boss). They still have to be CR <= depth and fit the boss-room budget. Ids must be monsters of the theme.
   */
  escortExtras: Partial<Record<ThemeId, string[]>>;
  /** Chance that a boss-room escort of a theme with escortExtras is swapped for one of them (own dice, the main stream is untouched). */
  escortExtraChance: number;
  /** From this floor on, a boss-room escort extra must have a challenge rating of at least `escortExtraMinCr`: no weak filler (a CR 1/8 kobold) beside a deep boss. */
  escortExtraStrongFrom: number;
  escortExtraMinCr: number;
  /**
   * HOUSE RULE (bosses as elites): a boss-role monster may stand in an ordinary room, as an elite, on floors from `from` in the listed
   * themes (its own theme or one that borrows it), never as the floor's own boss. It is drawn like any elite: within the floor's budget and
   * cast window. This is also how monsters whose home floor is early or whose theme has no deep floor reach the deep floors.
   */
  bossElites: Record<string, { from: number; themes: ThemeId[] }>;
  /** From this depth the boss room's escorts may be of any role and one more than `maxBossMinions` (the boss room is the peak). */
  richEscortsFromDepth: number;
}

/**
 * All encounter tuning lives here (mutable so the balance harness can try
 * variants). Tune with src/balance, not by feel.
 */
export const ENCOUNTER_TUNING: EncounterTuning = {
  /**
   * XP budget for one room at hero level N (index N-1). Floors 1-3 were tuned
   * with the whole-floor simulation in src/balance for a solo hero; from level
   * 4 the SRD 5.2 "Low" per-character budgets (250, 500, 600 ...) are scaled
   * by 0.65 until those floors are tuned the same way.
   */
  // Floors 1 to 3 on their fixed themes use these two; every other pairing has a themeTuning entry.
  budgetByLevel: [36, 169, 137, 320, 1625, 2535, 3185, 4100, 4900, 5930, 9500, 12870, 14030, 15100, 21450, 13585, 16965, 27300, 32175, 22460],
  /** Global multiplier on every budget. */
  soloFactor: 1,
  /** Budget multiplier by room role. 0 = never spawn. */
  roomRoleFactor: { entrance: 0, combat: 1, treasure: 0.75, passage: 0.5, boss: 0.3 },
  fewFactor: [1, 0.75, 0.8, 1.3, 1.35, 1.1, 1.5, 2, 1.4, 1.6, 1.7, 2, 2, 2, 2, 2.2, 1.8, 2.5, 2.2, 2],
  /** Budget grows by this much per room-graph step from the entrance... */
  perDistance: 0.08,
  /** ...starting from this base multiplier, capped at distanceCap. */
  distanceBase: 0.85,
  distanceCap: 1.3,
  /** A group may overshoot its budget by this fraction (the first monster may always be at most 1.5x). */
  overshoot: 1.1,
  firstOvershoot: 2.2,
  // HOUSE RULE (docs/DESIGN.md, "Short, sharp fights"): fewer, more dangerous enemies. Crowds are the rare swarm and caster-screen rooms.
  maxMonstersPerRoom: [2],
  /** At most this many monsters with CR above the hero's level per room. */
  maxOverLevel: 1,
  heavyAtLevelUpTo: 3,
  maxBossMinions: [1, 2, 2, 2, 2, 3, 3, 3, 3, 4],
  minMonstersPerRoom: [1.2],
  topUpLimit: 1.8,
  bossMinionChance: [0.25, 0.8, 0.8, 0.4, 0.6, 1],
  /** Selection weight by role. */
  roleWeight: { minion: 1, standard: 1, elite: 0.5, boss: 0 },
  minCrPerDepth: 0.25,
  bossCrBand: [0.5, 0.75],
  maxCastSize: 4,
  castBudgetFactor: 2.2,
  castFloorFactor: 0.28,
  eliteBossFromDepth: 4,
  eliteBossCr: 0.8,
  // Casts are chosen by CR for the floor, not listed per depth, so a theme can appear anywhere.
  // The Scaleborn (src/data/monsters/scaleborn.ts, CR 3 to 7) wait for the floor that matches their CR: they join the peaks, ruin, hell and (the Stalker) ice casts from there.
  // The Priest (CR 2, two radiant bolts a turn, Spirit Guardians) joined the crypt and hell casts as a controller: a level 2 hero cannot take a lone Priest in an ordinary room (floor 2 crypt: a third of those rooms killed the hero), so it waits for floor 4.
  // The Lich is only ever a floor's own boss, never an elite of an ordinary room.
  monsterMinDepth: { lich: 21, priest: 4, rimescale_stalker: 5, venomscale_whisperer: 8, cinderscale_ravager: 10, stormscale_windfist: 12, mirescale_bloodcaller: 14 },
  // Re-tune (real engine, expert hero + companion): a pack of fire-breathing hounds kills a level 12+ party even at a tenth of the budget.
  monsterMaxDepth: { hell_hound: 11 },
  // The fixed run's boss order: on the second floor of a two-floor theme both bosses can fit the
  // band, and the same boss twice running would be a let-down. Randomized runs will replace this
  // table together with themeForDepth.
  bossByDepth: { 4: 'green_hag', 5: 'otyugh', 6: 'shambling_mound', 7: 'treant', 8: 'pirate_captain', 9: 'assassin', 10: 'stone_golem', 11: 'archmage', 12: 'clay_golem', 13: 'fire_giant', 14: 'remorhaz', 15: 'adult_white_dragon', 16: 'storm_giant', 17: 'adult_green_dragon', 18: 'marilith', 19: 'balor', 20: 'adult_red_dragon' },
  themeTuning: THEME_TUNING,
  // Floors 11-20 at 70% of their tuned budgets: those floors were tuned against the plate-and-shield Champion alone, and
  // every other build (Paladin, archers, Wizard Knight) failed them. Measured at 80% and 65% (12 runs a floor, floors
  // 11/14/17/20): shield Fighter 79% and 81%, Wizard Knight 75% and 81%, Paladin 54% and 65%, Fighter archer 29% and 50%.
  // Retuned for the longer floors (one short rest per long rest, 1-2 more fights; 29 November 2026): quick passes of 12 runs a
  // floor with the shield Fighter, Paladin, Ranger archer and Wizard Knight put floors 4-18 and 20 at about 60-80% first-attempt
  // clears on average. Floors 15 and 19 sit near 85% and barely respond to the scale (their bosses decide them).
  // Floors 5, 18 and 19 lowered again (27 December 2026) with heroes who pay for their gear (FIT_SKILLS, docs/BALANCE.md).
  depthScale: [1, 1, 1, 0.55, 0.4, 0.68, 0.95, 0.83, 0.7, 0.95, 0.68, 0.45, 0.5, 0.39, 0.53, 0.62, 0.6, 0.9, 0.76, 0.69],
  combatFactorByDepth: [0.65, 0.52, 0.47],
  richEscortsFromDepth: 6,
  // Found by the reachability audit (src/rules/reachability.test.ts): each of these monsters has the theme but never passed the cast
  // window of any floor that theme can take, so they serve as boss-room escorts instead (flavour first: kobolds for dragons, retainers for bandit chiefs).
  escortExtras: {
    crypt: ['skeleton', 'zombie', 'cultist', 'swarm_of_bats'],
    depths: ['stirge', 'animated_flying_sword', 'darkmantle'],
    sewers: ['giant_frog'],
    marsh: ['crocodile', 'stirge'],
    drowned: ['crocodile', 'merrow', 'sea_hag', 'specter'],
    fungal: ['violet_fungus'],
    library: ['rug_of_smothering', 'doppelganger'],
    forest: ['satyr'],
    hold: ['scout', 'bandit', 'guard', 'hobgoblin_warrior', 'worg'],
    foundry: ['magma_mephit', 'animated_flying_sword', 'azer_sentinel'],
    ice: ['ice_mephit', 'white_dragon_wyrmling', 'polar_bear', 'saber_toothed_tiger'],
    hell: ['cultist', 'imp', 'bearded_devil', 'hell_hound', 'barbed_devil', 'vrock'],
    necropolis: ['skeleton', 'zombie', 'specter', 'shadow', 'cultist', 'animated_armor'],
    peaks: ['giant_goat', 'giant_eagle', 'harpy', 'hippogriff', 'giant_vulture', 'griffon'],
  },
  escortExtraChance: 0.2,
  escortExtraStrongFrom: 15,
  escortExtraMinCr: 3,
  bossElites: {
    shield_guardian: { from: 9, themes: ['library', 'foundry', 'hold', 'ruin', 'ice', 'necropolis'] },
    clay_golem: { from: 13, themes: ['foundry', 'ruin', 'ice', 'lair', 'necropolis'] },
    stone_golem: { from: 14, themes: ['library', 'foundry', 'ruin', 'ice', 'lair', 'necropolis'] },
    fire_giant: { from: 14, themes: ['foundry', 'ruin', 'lair'] },
    cloud_giant: { from: 15, themes: ['ruin', 'peaks', 'ice'] },
    iron_golem: { from: 17, themes: ['foundry', 'ruin', 'lair'] },
    storm_giant: { from: 17, themes: ['ruin', 'peaks', 'lair'] },
    vampire: { from: 16, themes: ['ruin', 'library'] },
    mummy_lord: { from: 17, themes: ['ruin', 'lair'] },
    vampire_spawn: { from: 14, themes: ['necropolis'] },
    rakshasa: { from: 17, themes: ['ruin', 'library', 'hold'] },
  },
  // The bosses borrowed as elites (bossElites) are drawn at 0.6: measured on floors 15-19 (128 runs per floor and variant) the clears moved by about 2 points.
  monsterWeight: { giant_spider: 0.1, bugbear_warrior: 0.5, wolf: 0.4, goblin_warrior: 0.4, giant_rat: 0.5, efreeti: 0.3, erinyes: 0.3, horned_devil: 0.4, young_brass_dragon: 0.5, otyugh: 0.5, shield_guardian: 0.6, clay_golem: 0.6, stone_golem: 0.6, fire_giant: 0.6, cloud_giant: 0.6, iron_golem: 0.6, storm_giant: 0.6, vampire: 0.6, mummy_lord: 0.6, rakshasa: 0.6 },
};

/** The level budget for a floor: the theme's own figure at this depth if it has one. */
export function levelBudgetAt(depth: number, theme?: ThemeId): number {
  const scale = ENCOUNTER_TUNING.depthScale[Math.min(Math.max(depth, 1), 20) - 1] ?? 1;
  const own = theme ? ENCOUNTER_TUNING.themeTuning[theme]?.[depth]?.budget : undefined;
  if (own !== undefined) return own * scale;
  const table = ENCOUNTER_TUNING.budgetByLevel;
  return (table[Math.min(Math.max(depth, 1), table.length) - 1] as number) * scale;
}

/** The budget multiple of a room with few monsters (ENCOUNTER_TUNING.fewFactor). */
export function fewFactorAt(depth: number): number {
  const t = ENCOUNTER_TUNING.fewFactor;
  return t[Math.min(Math.max(depth, 1), t.length) - 1] as number;
}

export function minMonstersAt(depth: number): number {
  const t = ENCOUNTER_TUNING.minMonstersPerRoom;
  return t[Math.min(Math.max(depth, 1), t.length) - 1] as number;
}

export function maxMonstersAt(depth: number): number {
  const t = ENCOUNTER_TUNING.maxMonstersPerRoom;
  return t[Math.min(Math.max(depth, 1), t.length) - 1] as number;
}

export function bossMinionChanceAt(depth: number): number {
  const t = ENCOUNTER_TUNING.bossMinionChance;
  return t[Math.min(Math.max(depth, 1), t.length) - 1] as number;
}

export function bossMinionLimit(depth: number): number {
  const t = ENCOUNTER_TUNING.maxBossMinions;
  return t[Math.min(Math.max(depth, 1), t.length) - 1] as number;
}

export function roomBudget(
  depth: number,
  roomRole: keyof typeof ENCOUNTER_TUNING.roomRoleFactor,
  distanceFromEntrance: number,
  theme?: ThemeId,
): number {
  const t = ENCOUNTER_TUNING;
  const base = levelBudgetAt(depth, theme);
  const dist = Math.min(t.distanceCap, t.distanceBase + t.perDistance * distanceFromEntrance);
  const combat = roomRole === 'combat' ? (t.combatFactorByDepth[Math.max(depth, 1) - 1] ?? 1) : 1;
  return base * t.soloFactor * t.roomRoleFactor[roomRole] * dist * combat;
}

/** The posts each tactic wants, best first (see SpawnPost). */
const POST_PREFERENCE: Record<MonsterTactic, SpawnPost[]> = {
  archer: ['high', 'back', 'flank', 'escort', 'guard', 'front', 'hidden'],
  caster: ['high', 'back', 'escort', 'flank', 'guard', 'front', 'hidden'],
  brute: ['front', 'guard', 'flank', 'escort', 'back', 'high', 'hidden'],
  guard: ['guard', 'front', 'escort', 'flank', 'back', 'high', 'hidden'],
  skirmisher: ['flank', 'front', 'hidden', 'guard', 'escort', 'back', 'high'],
  lurker: ['hidden', 'flank', 'back', 'guard', 'front', 'escort', 'high'],
  leader: ['back', 'escort', 'high', 'guard', 'flank', 'front', 'hidden'],
  controller: ['back', 'high', 'escort', 'flank', 'guard', 'front', 'hidden'],
};

/** Who picks first: the roles with the narrowest wishes (a lurker needs a hidden spot, a leader a back one). */
const PICK_ORDER: MonsterTactic[] = ['lurker', 'leader', 'controller', 'archer', 'caster', 'skirmisher', 'guard', 'brute'];

/**
 * Match chosen monsters to spawn slots by tactic and post (archers and casters to high and back ground, brutes and
 * guards to the front, skirmishers to the flanks, lurkers to hidden spots, leaders to the back). Uses no randomness:
 * ties go to the earlier slot of the (already shuffled) list. Without posts on the slots it is the old behaviour:
 * the i-th monster takes the i-th slot. Returns one slot per monster, index-aligned with `defs`.
 */
export function assignSlots(defs: MonsterDef[], slots: SpawnSlot[]): SpawnSlot[] {
  if (!slots.some((s) => s.post !== undefined)) return defs.map((_, i) => slots[i] as SpawnSlot);
  const pool = slots.slice();
  const out = new Array<SpawnSlot>(defs.length);
  const order = defs.map((d, i) => ({ d, i, t: tacticOf(d) })).sort((a, b) => PICK_ORDER.indexOf(a.t) - PICK_ORDER.indexOf(b.t) || a.i - b.i);
  for (const { i, t } of order) {
    const pref = POST_PREFERENCE[t];
    let best = -1;
    let bestRank = Infinity;
    pool.forEach((slot, k) => {
      const rank = slot.post === undefined ? 3 : pref.indexOf(slot.post);
      if (rank < bestRank) {
        bestRank = rank;
        best = k;
      }
    });
    out[i] = pool.splice(best, 1)[0] as SpawnSlot;
  }
  return out;
}

/**
 * How a room's group is composed. The budget rules stay those of ENCOUNTER_TUNING; these only weight the choice
 * among the monsters those rules allow. A group is a leader (the first pick), followers that prefer other kinds than
 * the leader and band together, and, behind an all-melee screen, a ranged or casting support. Across a floor, kinds
 * already placed lose weight so a floor shows more of its cast. Every pick is then tilted back to the XP the old
 * role-only weights would have spent on average (see xpNeutral), so composition changes who comes, not how much.
 */
export const GROUP_TUNING = {
  /** Weight multiplier for a follower of the leader's own kind. */
  sameAsLeader: 0.15,
  /** Weight multiplier for a follower dearer than the leader (the leader is the group's strongest, as a rule). */
  dearerFollower: 0.6,
  /** Weight multiplier for a follower of a kind another follower already has (a pack of followers). */
  packBonus: 1.5,
  /** Weight multiplier for a ranged or casting monster while the group has none but has a melee monster. */
  supportBonus: 5,
  /** Leader weight multiplier for a monster that leads one of the theme's templates (src/rules/encounterTemplates.ts). */
  templateLeaderBonus: 2,
  /** Chance that such a leader brings its template's followers. */
  templateChance: 0.7,
  /** Weight multiplier for a member of the leader's template. */
  templateBonus: 8,
  /** Per-floor variety: weight x varietyDecay per ordinary room of this floor that already has the kind... */
  varietyDecay: 0.5,
  /** ...down to this floor. */
  varietyFloor: 0.15,
  /** Strength (0..1) of the XP tilt on the leader pick: 1 keeps its mean XP that of the role-only weights. */
  xpNeutral: 1,
  /** The same for follower picks (a little below 1 so a bugbear may lead skeletons; measured within 5% room XP on floors 1-4). */
  neutralFollowers: 0.85,
};

const isRanged = (m: MonsterDef): boolean => {
  const tac = tacticOf(m);
  return tac === 'archer' || tac === 'caster' || tac === 'controller' || isFlexible(m);
};

/** Floor context for the group picker: the theme (for templates) and how many ordinary rooms already hold each kind. */
export interface GroupContext {
  theme?: ThemeId;
  used?: Map<string, number>;
}

/** The per-floor variety factor of a monster kind. */
export function varietyWeight(id: string, used: Map<string, number> | undefined): number {
  const n = used?.get(id) ?? 0;
  return Math.max(GROUP_TUNING.varietyFloor, Math.pow(GROUP_TUNING.varietyDecay, n));
}

/**
 * Weights `w` tilted by exp(lambda x xp) so that their mean XP over `cands` moves `strength` of the way to the mean XP under `ref`.
 * Pure arithmetic (no dice). Returns `w` unchanged when all candidates cost the same.
 */
export function xpNeutralWeights(cands: MonsterDef[], ref: number[], w: number[], strength = 1): number[] {
  const xs = cands.map((c) => c.xp);
  const top = Math.max(...xs);
  const lo = Math.min(...xs);
  const sumRef = ref.reduce((a, b) => a + b, 0);
  if (strength <= 0 || top === lo || sumRef <= 0 || w.reduce((a, b) => a + b, 0) <= 0) return w;
  const refMean = ref.reduce((a, r, i) => a + r * (xs[i] as number), 0) / sumRef;
  const tilt = (l: number): number[] => w.map((wi, i) => wi * Math.exp(l * ((xs[i] as number) - lo) / (top - lo)));
  const mean = (ws: number[]): number => ws.reduce((a, wi, i) => a + wi * (xs[i] as number), 0) / ws.reduce((a, b) => a + b, 0);
  const target = mean(w) + strength * (refMean - mean(w));
  let a = -30;
  let b = 30;
  for (let k = 0; k < 40; k++) {
    const mid = (a + b) / 2;
    if (mean(tilt(mid)) < target) a = mid;
    else b = mid;
  }
  return tilt((a + b) / 2);
}

/**
 * Choose the monsters of one ordinary room. The budget rules: the first monster may cost up to budget x firstOvershoot,
 * each later one up to the remaining budget x overshoot, at most maxOverLevel above the hero's level, and the group is
 * topped up to the minimum size with the cheapest legal monsters. Exported for tests.
 */
export function pickGroup(pool: MonsterDef[], maxCount: number, budget: number, depth: number, rng: Rng, ctx: GroupContext = {}): MonsterDef[] {
  const minRaw = minMonstersAt(depth);
  const wantMin = Math.min(Math.floor(minRaw) + (rng.chance(minRaw - Math.floor(minRaw)) ? 1 : 0), maxCount);
  const t = ENCOUNTER_TUNING;
  const g = GROUP_TUNING;
  const chosen: MonsterDef[] = [];
  let remaining = budget;
  let overUsed = 0;
  const minXp = Math.min(...pool.map((m) => m.xp));
  const templates = ctx.theme ? templatesFor(ctx.theme).filter((tp) => tp.members.some((id) => pool.some((x) => x.id === id))) : [];
  let template: EncounterTemplate | undefined;
  const roleWeight = (x: MonsterDef): number => (x.role === 'boss' ? t.roleWeight.elite : t.roleWeight[x.role]) * (t.monsterWeight[x.id] ?? 1);
  // How much a candidate suits the group so far: the leader, then followers and a support.
  const fit = (x: MonsterDef): number => {
    if (chosen.length === 0) return templates.some((tp) => tp.leader === x.id) ? g.templateLeaderBonus : 1;
    const leader = chosen[0] as MonsterDef;
    let w = 1;
    if (x.xp > leader.xp) w *= g.dearerFollower;
    if (x.id === leader.id) w *= g.sameAsLeader;
    else if (chosen.some((f) => f.id === x.id)) w *= g.packBonus;
    if (isRanged(x) && !chosen.some(isRanged) && chosen.some((c) => !isRanged(c))) w *= g.supportBonus;
    if (template?.members.includes(x.id)) w *= g.templateBonus;
    return w;
  };
  const choose = (cands: MonsterDef[], ref: number[]): MonsterDef => {
    const w = cands.map((x, i) => (ref[i] as number) * varietyWeight(x.id, ctx.used) * fit(x));
    const strength = chosen.length === 0 ? g.xpNeutral : g.neutralFollowers;
    return rng.weighted(cands, strength > 0 ? xpNeutralWeights(cands, ref, w, strength) : w);
  };
  // "Over the level": above the floor number; on the early floors (heavyAtLevelUpTo) also at it, so a floor 2 group has
  // one CR 2 heavy at most (two of them, e.g. a Minotaur Skeleton with an Ogre Zombie, killed a level 2 hero half the time).
  const over = (m: MonsterDef): boolean => (depth <= t.heavyAtLevelUpTo ? m.cr >= depth && m.cr >= 1 : m.cr > depth);
  while (chosen.length < maxCount) {
    const cap = chosen.length === 0 ? budget * t.firstOvershoot : remaining * t.overshoot;
    const cands = pool.filter((m) => m.xp <= cap && (!over(m) || overUsed < t.maxOverLevel));
    if (cands.length === 0) break;
    const m = choose(cands, cands.map(roleWeight));
    if (chosen.length === 0) {
      const own = templates.filter((tp) => tp.leader === m.id);
      template = own.length > 0 && rng.chance(g.templateChance) ? rng.pick(own) : undefined;
    }
    chosen.push(m);
    remaining -= m.xp;
    if (over(m)) overUsed++;
    if (remaining < minXp * 0.9) break;
  }
  if (chosen.length === 0) {
    const legal = pool.filter((m) => m.cr <= depth);
    const from = legal.length > 0 ? legal : pool;
    chosen.push(from.reduce((a, b) => (b.xp < a.xp ? b : a)));
  }
  // Populate: top up to the minimum group size with the cheapest legal monsters (of the best-suited kind among them).
  while (chosen.length < wantMin && chosen.reduce((n, m) => n + m.xp, 0) < budget * t.topUpLimit) {
    const overUsedNow = chosen.filter(over).length;
    const cheap = pool.filter((m) => !over(m) || overUsedNow < t.maxOverLevel).sort((x, y) => x.xp - y.xp);
    // Nothing legal to add (every monster of the cast is above the floor and the over-level allowance is spent): stop.
    if (cheap.length === 0) break;
    const lowest = (cheap[0] as MonsterDef).xp;
    const ties = cheap.filter((m) => m.xp === lowest);
    chosen.push(ties.length === 1 ? (ties[0] as MonsterDef) : choose(ties, ties.map(() => 1)));
  }
  return chosen;
}

/**
 * Populate a floor. Hero level is assumed to equal plan.depth. Only monsters
 * whose themes include plan.theme are used.
 */
/** The boss-role monsters that may stand in an ordinary room of this floor as elites (ENCOUNTER_TUNING.bossElites), whatever their own theme. */
export function borrowedBosses(monsters: MonsterDef[], depth: number, theme: ThemeId, ownBossId?: string): MonsterDef[] {
  const rules = ENCOUNTER_TUNING.bossElites;
  return monsters.filter((m) => {
    const r = rules[m.id];
    return r !== undefined && m.id !== ownBossId && depth >= r.from && r.themes.includes(theme);
  });
}

/** The kit a floor's boss rolls and the boss it belongs to (the tuned boss of the floor; none on the lair floor), or undefined. Also read by the bane placement (src/gen/caches.ts). */
export function floorBossKit(plan: Pick<FloorPlan, 'seed' | 'depth' | 'theme' | 'lair'>): { kit: BossKit; bossId: string } | undefined {
  // Floors 1 and 2 teach the game: no kits there. The lair dragon has no kit, only a bane (its breath element).
  if (plan.depth < 3 && !plan.lair) return undefined;
  const bossId = plan.lair ? lairSpec(plan.lair.colour).adult : ENCOUNTER_TUNING.themeTuning[plan.theme]?.[plan.depth]?.boss ?? ENCOUNTER_TUNING.bossByDepth[plan.depth];
  const kit = bossId ? bossKitFor(plan.seed, bossId, !plan.lair) : undefined;
  return bossId && kit ? { kit, bossId } : undefined;
}

export function buildEncounters(plan: FloorPlan, monsters: MonsterDef[], rng: Rng): PlacedMonster[] {
  // The final floor is staged by hand (src/rules/lairEncounters.ts): the dragon's colour, its brood, the antechamber's guardian, the war bands.
  if (plan.lair && LAIR_TUNING.enabled) {
    return buildLairEncounters(plan, monsters, rng, {
      room: (role, distance) => roomBudget(plan.depth, role, distance, plan.theme),
      borrowed: borrowedBosses(monsters, plan.depth, plan.theme),
    });
  }
  const themed = monsters.filter((m) => m.themes.includes(plan.theme));
  if (themed.length === 0) return [];
  const forcedBossId = ENCOUNTER_TUNING.themeTuning[plan.theme]?.[plan.depth]?.boss ?? ENCOUNTER_TUNING.bossByDepth[plan.depth];
  const forcedBoss = forcedBossId ? themed.find((m) => m.id === forcedBossId) : undefined;
  const isBoss = (m: MonsterDef): boolean => (forcedBoss ? m.id === forcedBoss.id : m.role === 'boss');
  const t = ENCOUNTER_TUNING;
  const eliteCr = plan.depth >= t.eliteBossFromDepth && forcedBoss ? Math.min(plan.depth * t.eliteBossCr, forcedBoss.cr - 1) : -1;
  // Bosses of other floors that this floor may field as elites (never its own boss).
  const borrowed = borrowedBosses(monsters, plan.depth, plan.theme, forcedBoss?.id).filter((m) => !themed.some((x) => x.id === m.id));
  const borrowedIds = new Set(borrowedBosses(monsters, plan.depth, plan.theme, forcedBoss?.id).map((m) => m.id));
  const eligible = [...themed, ...borrowed].filter(
    (m) =>
      !isBoss(m) &&
      (m.role !== 'boss' || m.cr <= eliteCr || borrowedIds.has(m.id)) &&
      plan.depth >= (ENCOUNTER_TUNING.monsterMinDepth[m.id] ?? 1) &&
      plan.depth <= (ENCOUNTER_TUNING.monsterMaxDepth[m.id] ?? Infinity),
  );
  // Leave out what the floor cannot afford yet, unless the theme has nothing cheaper...
  const levelBudget = levelBudgetAt(plan.depth, plan.theme);
  const few = fewFactorAt(plan.depth);
  const affordable = eligible.filter((m) => m.xp <= levelBudget * few * t.soloFactor * t.castBudgetFactor);
  const cheapest = Math.min(...eligible.map((m) => m.xp));
  const inReach = affordable.length > 0 ? affordable : eligible.filter((m) => m.xp === cheapest);
  // ...and what the floor has outgrown, unless it has nothing stronger.
  const minCr = Math.floor(plan.depth * t.minCrPerDepth);
  const worth = levelBudget * few * t.soloFactor * t.castFloorFactor;
  const strong = inReach.filter((m) => m.cr >= minCr && m.xp >= worth);
  const fallback = inReach.filter((m) => m.cr >= minCr);
  let regular = strong.length > 0 ? strong : fallback.length > 0 ? fallback : inReach;
  // A big cast is sampled, so two floors of one theme (or two runs) do not field the same monsters.
  if (regular.length > t.maxCastSize) regular = rng.shuffle(regular.slice()).slice(0, t.maxCastSize);
  // Bosses that fit this depth; failing that, the one nearest to fitting.
  let bosses = themed.filter(isBoss);
  if (!forcedBoss && bosses.length > 1) {
    const lo = plan.depth * t.bossCrBand[0];
    const hi = plan.depth * t.bossCrBand[1];
    const miss = (m: MonsterDef): number => (m.cr < lo ? lo - m.cr : m.cr > hi ? m.cr - hi : 0);
    const best = Math.min(...bosses.map(miss));
    bosses = bosses.filter((m) => miss(m) === best);
  }
  const out: PlacedMonster[] = [];
  // Per-floor variety: how many ordinary rooms of this floor already hold each kind.
  const used = new Map<string, number>();
  // HOUSE RULE swarm rooms (src/rules/swarm.ts): the weak kinds the floor may field as a crowd, and how many rooms already are one.
  const swarmKinds = SWARM_TUNING.enabled && plan.depth >= SWARM_TUNING.fromDepth ? swarmCandidates(eligible, regular, plan.depth) : [];
  let swarmRooms = 0;
  // HOUSE RULE caster screens (src/rules/casterScreen.ts): the support casters and the weak kinds the floor may field, and how many rooms already are one.
  const screenOn = CASTER_SCREEN.enabled && plan.depth >= CASTER_SCREEN.fromDepth;
  const screenCasterKinds = screenOn ? screenCasters(eligible, plan.depth, levelBudget, CASTER_SCREEN.casterFloorFactor) : [];
  const screenKinds = screenCasterKinds.length > 0 ? screenKindsOf(eligible, plan.depth) : [];
  let screenRooms = 0;
  // HOUSE RULE lookouts (src/rules/lookouts.ts): weak foes who run for the next room.
  const runKinds = LOOKOUTS.enabled && plan.depth >= LOOKOUTS.fromDepth ? lookoutKinds(eligible, regular) : [];
  const posted = new Set<number>();

  const roomIds = [...new Set(plan.spawns.map((s) => s.roomId))].sort((a, b) => a - b);
  for (const roomId of roomIds) {
    const room = plan.rooms.find((r) => r.id === roomId);
    if (!room || room.role === 'entrance') continue;
    const monsterSlots = rng.shuffle(plan.spawns.filter((s) => s.roomId === roomId && s.role === 'monster'));
    const bossSlots = plan.spawns.filter((s) => s.roomId === roomId && s.role === 'boss');
    const placements: { def: MonsterDef; slot: SpawnSlot; boss?: boolean; screen?: 'caster' | 'screen' }[] = [];
    let swarmRoom = false;
    let lookoutRoom = false;

    let bossDef: MonsterDef | undefined;
    if (room.role === 'boss' || bossSlots.length > 0) {
      const fallback = [...themed].sort((a, b) => b.cr - a.cr)[0];
      bossDef = bosses.length > 0 ? rng.pick(bosses) : fallback;
    }
    if (bossDef) {
      const bossSlot = bossSlots[0] ?? monsterSlots.shift();
      if (bossSlot) placements.push({ def: bossDef, slot: bossSlot, boss: true });
      // Boss escorts must fit the boss-room budget, so a 200 XP "standard" monster is never an escort at low depth.
      const bossScale = ENCOUNTER_TUNING.themeTuning[plan.theme]?.[plan.depth]?.bossScale ?? 1;
      const escortCap = Math.max(roomBudget(plan.depth, 'boss', room.distanceFromEntrance, plan.theme) * 1.2 * bossScale, Math.min(...regular.map((m) => m.xp)));
      const legal = regular.filter((m) => m.cr <= plan.depth && m.xp <= escortCap);
      const minionPool = legal.filter((m) => m.role === 'minion');
      // From floor 4 the boss room is the peak of the floor: escorts of any role (not only minions), one more than before,
      // up to the boss-room budget (re-tune: with minion-only escorts a rested party burst the boss down and lost a tenth of its HP).
      const rich = plan.depth >= ENCOUNTER_TUNING.richEscortsFromDepth;
      const pool = rich && legal.length > 0 ? legal : minionPool.length > 0 ? minionPool : legal.filter((m) => m.role === 'standard');
      const cap = pool.length > 0 ? Math.min(bossMinionLimit(plan.depth) + (rich ? 1 : 0), monsterSlots.length) : 0;
      let n = 0;
      for (let i = 0; i < cap; i++) if (rng.chance(bossMinionChanceAt(plan.depth))) n++;
      const escorts: MonsterDef[] = [];
      let spent = 0;
      for (let i = 0; i < n; i++) {
        const pick = rng.pick(pool);
        if (rich && escorts.length > 0 && spent + pick.xp > escortCap * 1.6) break;
        spent += pick.xp;
        escorts.push(pick);
      }
      // Retainers below the theme's cast window (see ENCOUNTER_TUNING.escortExtras): drawn on a stream of their own so the main one is unchanged.
      const extraIds = t.escortExtras[plan.theme];
      if (extraIds && escorts.length > 0) {
        const strong = plan.depth >= t.escortExtraStrongFrom;
        const extras = themed.filter((m) => extraIds.includes(m.id) && m.cr <= plan.depth && m.xp <= escortCap && (!strong || m.cr >= t.escortExtraMinCr));
        const dice = rng.fork(`escortExtras:${roomId}`);
        if (extras.length > 0) for (let i = 0; i < escorts.length; i++) if (dice.chance(t.escortExtraChance)) escorts[i] = dice.pick(extras);
      }
      const escortSlots = assignSlots(escorts, monsterSlots);
      escorts.forEach((def, i) => placements.push({ def, slot: escortSlots[i] as SpawnSlot }));
    } else if (monsterSlots.length > 0 && regular.length > 0) {
      const budget = roomBudget(plan.depth, room.role, room.distanceFromEntrance, plan.theme);
      if (budget > 0) {
        let group = pickGroup(regular, Math.min(maxMonstersAt(plan.depth), monsterSlots.length), budget * few, plan.depth, rng, { theme: plan.theme, used });
        let slots = monsterSlots;
        // The usual group is always rolled (so the floor's other rooms are the same with swarms on or off); a swarm replaces it. Own dice throughout.
        if (room.role === 'combat' && swarmKinds.length > 0 && swarmRooms < SWARM_TUNING.maxPerFloor) {
          const dice = rng.fork(`swarm:${roomId}`);
          if (dice.chance(SWARM_TUNING.chance)) {
            const extra = extraSwarmCells(plan, roomId, monsterSlots, SWARM_TUNING.maxCount - monsterSlots.length);
            // A crowd needs room to stand: at most one member for every two free cells of the room.
            const roomCells = plan.roomIds.reduce((n, id) => n + (id === roomId ? 1 : 0), 0);
            const limit = Math.min(monsterSlots.length + extra.length, Math.floor(roomCells / 2));
            const swarm = pickSwarm(swarmKinds, plan.theme, swarmBudget(plan.depth, budget), limit, t.monsterWeight, dice);
            if (swarm.length > 0) {
              group = swarm;
              slots = [...monsterSlots, ...extra];
              swarmRooms++;
              swarmRoom = true;
            }
          }
        }
        // The usual group's kinds count for the floor's variety even when a caster screen replaces it, so the other rooms are drawn the same.
        for (const id of new Set(group.map((m) => m.id))) used.set(id, (used.get(id) ?? 0) + 1);
        // HOUSE RULE caster screen (own dice, after the swarm roll; never in a swarm room): a support caster behind a screen of weaker creatures.
        let placed = false;
        if (!swarmRoom && room.role === 'combat' && screenKinds.length > 0 && screenRooms < CASTER_SCREEN.maxPerFloor) {
          const dice = rng.fork(`screen:${roomId}`);
          if (dice.chance(CASTER_SCREEN.chance)) {
            // A crowd needs room to stand: at most one creature for every two free cells of the room.
            const roomCells = plan.roomIds.reduce((n, id) => n + (id === roomId ? 1 : 0), 0);
            const limit = Math.min(CASTER_SCREEN.maxScreen + 1, Math.floor(roomCells / 2));
            const pick = pickCasterScreen(screenCasterKinds, screenKinds, plan.theme, plan.depth, budget, limit, t.monsterWeight, dice);
            // The screen fills the formation's other places first, then free cells next to the caster.
            const spot = pick ? placeScreen(plan, monsterSlots, pick.screen.length, (anchor, want) => extraSwarmCells(plan, roomId, [anchor], want)) : null;
            if (pick && spot) {
              placements.push({ def: pick.caster, slot: spot.caster, screen: 'caster' });
              const screenSlots = assignSlots(pick.screen, spot.screen);
              pick.screen.forEach((def, i) => placements.push({ def, slot: screenSlots[i] as SpawnSlot, screen: 'screen' }));
              screenRooms++;
              placed = true;
            }
          }
        }
        // Rolled (and counted) even where a crowd took the room, so the floor's other rooms are the same with crowds on or off.
        if (runKinds.length > 0 && posted.size < LOOKOUTS.maxPerFloor && canPostLookouts(plan, roomId, posted)) {
          const dice = rng.fork(`lookouts:${roomId}`);
          const pick = dice.chance(LOOKOUTS.chance) ? pickLookouts(runKinds, monsterSlots.length, dice) : [];
          if (pick.length > 0) posted.add(roomId);
          if (pick.length > 0 && !placed && !swarmRoom) {
            group = pick;
            lookoutRoom = true;
          }
        }
        if (!placed) {
          const groupSlots = assignSlots(group, slots);
          group.forEach((def, i) => placements.push({ def, slot: groupSlots[i] as SpawnSlot }));
        }
      }
    }

    // Names: duplicates within a room get a letter suffix.
    const totals = new Map<string, number>();
    for (const p of placements) totals.set(p.def.id, (totals.get(p.def.id) ?? 0) + 1);
    const seen = new Map<string, number>();
    placements.forEach((p, n) => {
      const creature = instantiateMonster(p.def, `m_${roomId}_${n}`, p.slot.pos);
      // The floor's boss carries the hidden `_boss` flag (the combat engine gives it boss momentum from a set depth).
      if (p.boss) {
        creature.resources['_boss'] = flagPool('boss');
        // HOUSE RULE (boss kits): one kit rolled from the floor seed (src/rules/bossKits.ts), the same on every rebuild of the floor.
        const fk = floorBossKit(plan);
        if (fk && fk.bossId === p.def.id) applyBossKit(creature, fk.kit, plan.depth);
        if (!plan.lair) toughenLateBoss(creature, plan.depth);
        // HOUSE RULE (boss names): a made-up name and epithet from the floor seed (src/rules/bossNames.ts).
        nameBoss(creature, plan.seed, fk && fk.bossId === p.def.id && !fk.kit.passive ? fk.kit.id : undefined, p.def.type);
      }
      // A monster with both a good bow and a good sword plays the role its post gives it: archer on a high or back post,
      // the alternative (guard or brute) on a front, guard or flank post. Without a post it keeps its default.
      if (isFlexible(p.def) && p.slot.post !== undefined) {
        const t: MonsterTactic = p.slot.post === 'high' || p.slot.post === 'back' ? 'archer' : p.slot.post === 'front' || p.slot.post === 'guard' || p.slot.post === 'flank' ? flexibleAlternative(p.def) : tacticOf(p.def);
        creature.resources[`_tactic_${t}`] = flagPool(`tactic_${t}`);
      }
      if ((totals.get(p.def.id) ?? 0) > 1 && !creature.epithet) {
        const k = seen.get(p.def.id) ?? 0;
        seen.set(p.def.id, k + 1);
        creature.name = `${p.def.name} ${String.fromCharCode(65 + k)}`;
      }
      quicken(creature, p.boss, plan.depth);
      out.push({ creature, roomId, ...(swarmRoom ? { swarm: true } : {}), ...(p.screen ? { screen: p.screen } : {}), ...(lookoutRoom ? { lookout: true } : {}) });
    });
  }
  return out;
}
