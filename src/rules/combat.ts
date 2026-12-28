import { sparesDowned } from './sparing';
import { breaking, isFearless } from './morale';
import type { Rng } from '../core/rng';
import type {
  Ability,
  ActionDef,
  ActiveCondition,
  AttackOutcome,
  CombatApi,
  CombatBeginOptions,
  Command,
  Condition,
  Creature,
  MonsterAura,
  DamageType,
  Faction,
  GameEvent,
  GridPos,
  LairAction,
  LairMarkView,
  NavGrid,
  MonsterRole,
  MonsterDef,
  PassiveEffect,
  ReachableCell,
  ResourcePool,
  RiderState,
  TurnState,
} from '../core/types';
import { getBuff } from '../data/buffs';
import { creatureType, instantiateMonster, isHumanoid } from './monster';
import { MONSTERS } from '../data/monsters';
import { formDef, formSpecOf } from '../data/shapeForms';
import { getItem } from './items';
import {
  INCAPACITATING,
  attackModeFromConditions,
  autoFailsSave,
  d20Probability,
  effectiveSpeed,
  hasCondition,
  isIncapacitated,
  makeCondition,
  mergeMode,
  saveMode,
  singleHitProbability,
  singleSaveProbability,
  type RollMode,
} from './conditions';
import { averageDice, formatDice, parseDice, rollDice } from './dice';
import { SPRING_AWAY_CELLS } from './species';
import { kitOf } from './bossKits';
import { DOMINATED_FLAG, RESCUE_POOL, abilityMod, areAllies, areHostile, chebyshev, flagPool, hasFlag, isAlive, isDominated, isFriendlySide, isObject, isParleyAlly } from './util';
import { FLIGHT, atHeight, isAloft, meleeBlocked } from './flight';
import { chromaticOrbType, fxVal, getSpell, isSpellAction, upcastAction } from './spells';
import { PULL_OUT_ID, SHOVE_PUSH_ID, SHOVE_TRIP_ID, isShove, pullOutAction, shovePushAction, shoveTripAction } from './actions';
import { typeFactor } from './ai';
import { markCast, smiteCast, smiteDice, trivialFight } from './riders';
import { BLADE_TUNING, CURSES_POOL, SHADE_POOL } from '../data/boundBlade';
import { parseRuneFx, runeAction, runeElement } from './runed';
import { CONTROL_RUNES } from '../data/runedWeapons';
import { lowestSlot, spendSlot } from './slots';
import { LASTS_FLAG, SUMMON_FLAG, SUMMON_CAP, SUMMON_FIGHTS, casterProfile, chooseForm, getSummonSpec, isSummon, makeSummon, planSummon, summonCells, summonerOf } from './summon';
import { slimeProof } from './hazardView';
import { avoidsTrap, liveTrapAt, springTrap, rollTrapDice, type TrapInstance, type TrapIO } from './traps';
import { HAZARD_TUNING, iceColdDice, iceEscapeDc, slimeDc, slimeDice, ventDc, ventDice, type PlacedHazard } from '../core/hazards';
import { LAIR_TUNING, type StrikeSpec, type ZoneSpec } from '../core/lair';
import { LAIR_ACTIONS, burstCells, lairActionThreatens, pickLairAction } from './lairActions';
import { ESCAPES, type EscapeSpec } from './escape';
import { OBJECTIVES, RING_ID, RITUAL_ELEMENT, RITUAL_SPIRITS, TOPPLE_ID, type ObjectiveSpec, type ObjectiveView } from './objectives';
import { OBJECT_TUNING, objectKind } from '../core/objects';
import { anchorBoon, burstSpec, releasedCreature } from './objects';
import { brigidDice } from './blessings';
import { TERRAIN_TUNING, isDeadly, pushValue, canShoveSize, climbOutCell, coverBonusFor, flankHelps, fallDice, planPush, slamDice } from './terrain';

/** Per-combat readers that the CombatApi surface has no room for (see `attacksLeft`). */
const attackReaders = new WeakMap<CombatApi, () => number>();
const depthReaders = new WeakMap<CombatApi, number>();
const navReaders = new WeakMap<CombatApi, NavGrid>();

/** Legendary actions: what a condition a target does not have yet is worth, in points of damage, when a legendary option is chosen. */
export const LEGENDARY = { conditionValue: 12 };
/**
 * HOUSE RULE (off until measured): when the hero surprises EVERY enemy (the "unseen" opener), the surprised monsters also
 * lose their first turn. Never in a boss fight unless the hero stalks bosses (Ranger; others meet bosses always alert, so there is no contest). Mutable for the balance harness.
 */
export const SURPRISE = { loseFirstTurn: false };

/**
 * HOUSE RULE tunables for the hero's Ambush turn (the free "round 0" turn after an unnoticed approach).
 * - `secondVolley`: a ranged Attack action taken in the ambush turn comes back once (two volleys).
 * - `advantage`: 'all' = every attack of the ambush turn has advantage; 'first' = only the first attack roll; 'none'.
 * - `oneAttack`: the ambush turn's Attack action is a single attack (Extra Attack does not apply to it).
 */
export const AMBUSH: { secondVolley: boolean; advantage: 'all' | 'first' | 'none'; oneAttack: boolean } = { secondVolley: false, advantage: 'all', oneAttack: true };

/** The floor depth this combat was created for (hazard damage is 1d6 per depth); 1 when none was given. */
export function combatDepth(combat: CombatApi): number {
  return depthReaders.get(combat) ?? 1;
}

/**
 * What a shove or push would do to a target: the hazard it would be forced into and the damage dice (1d6 per floor
 * depth), or null when the action does not push or nothing lies behind the target. For the HUD's target panel.
 * Considers Shove: Push (5 ft), the Push mastery and Thunderwave (10 ft), from the ACTIVE creature's position.
 */
export function pushPreview(combat: CombatApi, actionId: string, targetId: string): PushPreview | null {
  const nav = navReaders.get(combat);
  const c = combat.creature(combat.activeId);
  const t = combat.creature(targetId);
  const a = c ? findAction(c, actionId) : undefined;
  if (!nav || !c || !t || !a) return null;
  const fx = a.effects ?? [];
  const tm = fx.some((e) => e.startsWith('tmOwn:')) && hasFlag(c, 'tacticalMaster') && !hasFlag(c, 'tacticalAuto');
  const cells = fx.includes('shove:push') ? 1 : fx.includes('mastery:push') || fx.includes('thunderwavePush') || tm ? 2 : 0;
  if (cells === 0 || (t.size === 'huge' && !fx.includes('shove:push'))) return null;
  const plan = planPush(nav, (p) => combat.creatures().some((o) => isAlive(o) && o.id !== t.id && o.pos.x === p.x && o.pos.y === p.y), t.pos, Math.sign(t.pos.x - c.pos.x), Math.sign(t.pos.y - c.pos.y), cells);
  const d = combatDepth(combat);
  if (plan.hazard) return { hazard: plan.hazard.kind, damage: `${fallDice(d, plan.hazard.kind === 'fall' ? 'fall' : 'lava')}d6` };
  if (plan.obstacle) return { hazard: plan.obstacle.kind, damage: `${slamDice(d)}d6` };
  if (plan.fragile) return plan.fragile.kind === 'crack' ? { hazard: 'fall', damage: `${fallDice(d, 'fall')}d6` } : { hazard: 'thinIce', damage: `${iceColdDice(d)}d6` };
  if (plan.water) return { hazard: 'water', prone: true };
  if (plan.slid) return { hazard: 'ice' };
  return null;
}

/** What a push would do to its target; see `pushPreview`. */
export interface PushPreview {
  /** 'fall' and 'lava': into the drop or the fire; 'fire' and 'spikes': slammed against it; 'water': knocked Prone; 'ice': slides one more cell. */
  hazard: 'fall' | 'lava' | 'water' | 'ice' | 'fire' | 'spikes' | 'thinIce';
  /** Damage dice, when it hurts ("3d6": 1d6 per depth for fall and lava, 1d6 per two depths for fire and spikes). */
  damage?: string;
  /** True when the target ends Prone (water). */
  prone?: boolean;
}

/** Options for `createCombat`. */
export interface CombatOptions {
  /**
   * The floor depth. HOUSE RULE: a creature forced into a pit or lava takes 1d6 damage per floor depth
   * (bludgeoning from a fall, fire from lava). Default 1.
   */
  depth?: number;
  /**
   * The floor's traps (src/rules/traps.ts). A hero or companion that steps onto a live one sets it off and its move ends;
   * monsters never step onto one (their steps cost Infinity) unless forced there by a push.
   */
  traps?: TrapInstance[];
  /**
   * The hero's Intimidation DC (perks.intimidationDc). When set, the first time the fight's leader (the highest-XP
   * monster that is not a boss) dies, each of its remaining kin of no higher CR that has a mind (Int 4+), is no boss and
   * can be frightened makes a Wisdom save or is Frightened until the end of its next turn. Once per fight; never in a
   * boss fight. Omitted: no Intimidation.
   */
  intimidationDc?: number;
  /**
   * The hero's Stealth numbers (heroStealthProfile: stealthBonus and stealthMode). With them the hero can VANISH: HOUSE RULE, the SRD
   * Hide action made automatic (no action cost). At the end of its turn, if no living enemy has line of sight to it (adjacent
   * enemies always see it), the hero rolls Dexterity (Stealth) once against each enemy's passive Perception; every enemy it meets or
   * beats LOSES TRACK of it (see `lostTrack`). Omitted: no vanish.
   */
  heroStealth?: { bonus: number; mode: RollMode };
  /** The boss room's cells for lair actions (default: the nav grid's `bossRoomCells`). For tests. */
  lairRoom?: readonly GridPos[];
  /** A fight objective (src/rules/objectives.ts): a ritual to stop or an alarm to prevent. It ticks on the lair's count-20 pseudo-turn. */
  objective?: ObjectiveSpec;
  /** The one creature that may leave this fight alive (src/rules/escape.ts): a key-holder's Dimension Door, or a vampire's Misty Escape. Omitted: nobody does. */
  escape?: EscapeSpec;
  /** The floor's way out (its entrance): where a creature charmed by Suggestion walks to, and leaves the dungeon from. Omitted: it just walks away from the party. */
  exit?: GridPos;
  /** The enemies may break and run (src/rules/morale.ts). Omitted: they fight to the last. */
  morale?: boolean;
}

/**
 * Attacks the active creature can still make with its current Attack action(s). A hero with Extra Attack has
 * 1 + extra attacks per Attack action: the first weapon attack uses the action, the others are free while
 * `attacksLeft` is above 0 (movement may come between them). After Action Surge a full new set is available once
 * these are spent. Creatures without Extra Attack: 1 until the action is used, then 0.
 */
export function attacksLeft(combat: CombatApi): number {
  return attackReaders.get(combat)?.() ?? 0;
}

/** Remove a flat modifier from a dice string ("1d8+4" minus 3 is "1d8+1"). Used by Cleave. */
function withoutModifier(dice: string, amount: number): string {
  const p = parseDice(dice);
  return formatDice({ ...p, mod: p.mod - amount });
}

/** Condition ids that take a creature's turn away: the "heavy effect" that Indomitable answers. */
const TURN_LOSING: readonly Condition[] = ['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious'];

/**
 * HOUSE RULE: a ranged attacker standing at least `minSteps` elevation steps
 * above its target gets `bonus` to hit. This is the one place the rule lives.
 */
export const ELEVATION_ATTACK_BONUS = { minSteps: 2, bonus: 1 } as const;

export function elevationAttackBonus(nav: NavGrid, attacker: GridPos, target: GridPos): number {
  const diff = nav.elevationAt(attacker) - nav.elevationAt(target);
  return diff >= ELEVATION_ATTACK_BONUS.minSteps ? TERRAIN_TUNING.heightBonus : 0;
}

/** HOUSE RULE: escaping an indefinite restraint is an action: STR check against this DC. */
export const BREAK_FREE_DC = 12;
export const BREAK_FREE_ID = 'break_free';
/** HOUSE RULE (flight, src/rules/flight.ts): Take Off and Land, free actions of a creature that can fly. */
export const TAKE_OFF_ID = 'take_off';
export const LAND_ID = 'land';

/** Four or more enemies of one kind share a single Initiative roll (SRD 5.2.1 "Group Initiative"-style grouping), so a swarm acts as one block. */
export const GROUP_INITIATIVE_MIN = 4;
const MAX_SKIPPED_TURNS = 100;
/** Weapon Mastery: Slow takes 10 ft (2 cells) off the target's speed. */
const SLOW_CELLS = 2;

function breakFreeAction(): ActionDef {
  return {
    id: BREAK_FREE_ID,
    name: 'Break Free',
    description: `Use your action to struggle free: Strength check against DC ${BREAK_FREE_DC}.`,
    icon: 'special',
    cost: 'action',
    targeting: { kind: 'self' },
    effects: ['breakFree'],
  };
}

/** Fight objectives (src/rules/objectives.ts): a hero-side creature next to a ritual's focus may knock it over; the runner rings the gong. */
function toppleAction(): ActionDef {
  return {
    id: TOPPLE_ID,
    name: 'Knock Over Focus',
    description: `Use your action to knock over the ritual's focus: Strength or Dexterity check against DC ${OBJECTIVES.ritual.toppleDc}. The chant fails.`,
    icon: 'special',
    cost: 'action',
    targeting: { kind: 'self' },
    effects: ['toppleFocus'],
  };
}

function ringAction(): ActionDef {
  return { id: RING_ID, name: 'Ring the Gong', description: 'Use your action to ring the alarm gong.', icon: 'special', cost: 'action', targeting: { kind: 'self' }, effects: ['ringGong'] };
}

function takeOffAction(): ActionDef {
  return { id: TAKE_OFF_ID, name: 'Take Off', description: 'Rise about 15 feet: melee foes without reach or wings cannot hit you, and you cannot melee them. Free, once a turn. Not under a low ceiling.', icon: 'special', cost: 'free', targeting: { kind: 'self' }, effects: ['takeOff'] };
}

function landAction(): ActionDef {
  return { id: LAND_ID, name: 'Land', description: 'Come down to the ground. Free, once a turn.', icon: 'special', cost: 'free', targeting: { kind: 'self' }, effects: ['land'] };
}

function canBreakFree(c: Creature): boolean {
  return c.conditions.some((x) => x.condition === 'restrained' && x.rounds === null);
}

/** The creature's action with this id, including the generated Break Free while it is restrained. */
/** Heracles's blessing: the hero's Shove (Push) is a bonus action. */
function shoveFor(c: Creature, a: ActionDef): ActionDef {
  if (!hasFlag(c, 'heracles') || c.faction !== 'player' || a.id !== SHOVE_PUSH_ID) return a;
  return { ...a, cost: 'bonus', description: a.description.replace('Replace one attack: the', 'Bonus action: the') };
}

export function findAction(c: Creature, id: string): ActionDef | undefined {
  const own = c.actions.find((a) => a.id === id);
  if (own) return own;
  if (id === BREAK_FREE_ID && canBreakFree(c)) return breakFreeAction();
  if (id === PULL_OUT_ID) return pullOutAction();
  if (id === TAKE_OFF_ID) return takeOffAction();
  if (id === LAND_ID) return landAction();
  if (id === TOPPLE_ID) return toppleAction();
  if (id === RING_ID) return ringAction();
  if (id === SHOVE_PUSH_ID) return shoveFor(c, shovePushAction());
  if (id === SHOVE_TRIP_ID) return shoveFor(c, shoveTripAction());
  return undefined;
}

export function actionCost(c: Creature, a: ActionDef): ActionDef['cost'] {
  if (a.id === 'disengage' && c.traits.includes('nimbleEscape')) return 'bonus';
  return a.cost;
}

/**
 * Cells covered by an area. Sphere: all cells within the radius (Euclidean)
 * with sight to the origin. Cone and line are approximations along the vector
 * from the caster toward the point. Walkable cells only.
 */
export function computeAreaCells(
  nav: NavGrid,
  caster: GridPos,
  point: GridPos,
  range: number,
  area: { shape: 'sphere' | 'cone' | 'line'; size: number },
): GridPos[] {
  const out: GridPos[] = [];
  const size = area.size;
  if (area.shape === 'sphere') {
    const origin = range === 0 ? caster : point;
    for (let y = origin.y - size; y <= origin.y + size; y++) {
      for (let x = origin.x - size; x <= origin.x + size; x++) {
        const p = { x, y };
        if (!nav.inBounds(p) || !nav.isWalkable(p)) continue;
        const dx = x - origin.x;
        const dy = y - origin.y;
        if (dx * dx + dy * dy > (size + 0.5) * (size + 0.5)) continue;
        if (!(x === origin.x && y === origin.y) && !nav.hasLineOfSight(origin, p)) continue;
        out.push(p);
      }
    }
    return out;
  }
  let dx = point.x - caster.x;
  let dy = point.y - caster.y;
  if (dx === 0 && dy === 0) return out;
  const len = Math.hypot(dx, dy);
  dx /= len;
  dy /= len;
  for (let y = caster.y - size; y <= caster.y + size; y++) {
    for (let x = caster.x - size; x <= caster.x + size; x++) {
      const p = { x, y };
      if (x === caster.x && y === caster.y) continue;
      if (!nav.inBounds(p) || !nav.isWalkable(p)) continue;
      const rx = x - caster.x;
      const ry = y - caster.y;
      const along = rx * dx + ry * dy;
      const lateral = Math.abs(rx * -dy + ry * dx);
      if (along <= 0.3 || along > size + 0.5) continue;
      const inside = area.shape === 'cone' ? lateral <= along / 2 + 0.35 : lateral < 0.75;
      if (!inside) continue;
      if (!nav.hasLineOfSight(caster, p)) continue;
      out.push(p);
    }
  }
  return out;
}

interface AttackSetup {
  bonus: number;
  mode: RollMode;
  critMin: number;
  /** Cover the target has against this attack (0, 2 or 5), added to its AC. */
  cover: number;
}

/** Creature types Turn the Unholy affects. */
const TURNABLE: readonly string[] = ['undead', 'fiend'];

/** Rounds a hero may stay hidden before the noise of the fight gives its cell away to the searchers. */
export const HUNT_NOISE_ROUNDS = 4;

/** Switches for the balance harness: `deathBurst` false turns every Death Throe (MonsterDef.deathBurst) off. */
export const DEATH_BURST = { enabled: true };

export function createCombat(creatures: Creature[], nav: NavGrid, rng: Rng, options: CombatOptions = {}): CombatApi {
  const all = creatures;
  // Creatures from two rooms can meet in one fight with the same name ("Manticore" twice): later ones take the next free letter.
  for (let i = 0; i < all.length; i++) {
    const c = all[i] as Creature;
    if (c.epithet || !all.slice(0, i).some((o) => o.name === c.name)) continue;
    const base = c.name.replace(/ [A-Z]$/, '');
    for (let k = 1; k < 26; k++) {
      const n = `${base} ${String.fromCharCode(65 + k)}`;
      if (!all.some((o) => o.name === n)) {
        c.name = n;
        break;
      }
    }
  }
  const depth = Math.max(1, Math.floor(options.depth ?? 1));
  /** Stealth (src/rules/stealth.ts): the hero slipped in unseen and has advantage on its first attack, which gives it away. */
  const opener = new Set<string>();
  /**
   * HOUSE RULE (Ambush, see CombatBeginOptions.ambush): true during the hero's free "round 0" turn. Separate from `opener`
   * (which ends on the first attack): this one gives Advantage on ALL the hero's attacks and shuts off enemy reactions.
   */
  let ambushTurn = false;
  /** The ambush turn's second volley (a ranged Attack action taken a second time) has been granted. */
  let ambushVolley = false;
  /** The hero has already made an attack roll in the ambush turn (AMBUSH.advantage 'first'). */
  let ambushStruck = false;
  /**
   * HOUSE RULE (Prepared Hunter, CombatBeginOptions.precast): true while the hero's prepared spells are cast as the fight starts. The
   * hero's turn state is borrowed, a cast costs no action and no slot (the slot was spent out of combat; `prepaidLevel` scales it).
   */
  let precasting = false;
  let prepaidLevel: number | null = null;
  /**
   * VANISH (HOUSE RULE: the SRD Hide action made automatic). Enemies that lost track of the hero -> the cell they last knew it at.
   * They cannot target the hero (attacks and single-target effects; areas still hit if the hero stands in them), walk toward that
   * cell, and have Advantage attacked against them by the hero. An enemy FINDS the hero again when it ends a move, or its turn,
   * with line of sight to the hero's cell (adjacent counts). Attacking reveals the hero to all of them at once.
   */
  const lost = new Map<string, GridPos>();
  /** Where the hero was last seen: its cell at the start of its turn, or where it last attacked from. */
  let heroMark: GridPos | undefined;
  let heroHiddenShown = false;
  /** Creatures Surprised as the fight began (Disadvantage on Initiative). */
  const surprised: string[] = [];
  /** Surprised monsters that lose their first turn (SURPRISE.loseFirstTurn). */
  const lostTurn = new Set<string>();
  /** Cloak of Displacement: wearers whose displacement is up (it ends when they are hit and returns at the start of their turn). */
  const displaced = new Set<string>(all.filter((c) => hasFlag(c, 'displacement')).map((c) => c.id));
  /** Experiment (fallsTakeTurn): creatures in a pit until the end of their next turn, with where they fell in. */
  const pitted = new Map<string, { at: GridPos; origin: GridPos }>();
  const byId = new Map<string, Creature>();
  for (const c of all) byId.set(c.id, c);

  const order: string[] = [];
  let round = 0;
  let idx = 0;
  let began = false;
  let over = false;
  let winner: Faction | null = null;
  const turn: TurnState = { creatureId: '', movementLeft: 0, actionUsed: false, bonusUsed: false };
  const reactionUsed = new Set<string>();
  /** True when the creature cannot take a Reaction now: it has spent it, or it is slowed (HOUSE RULE in conditions.ts). */
  const noReaction = (o: Creature): boolean => reactionUsed.has(o.id) || hasCondition(o, 'slowed');
  const spentRecharge = new Map<string, Set<string>>();
  const slowed = new Map<string, { by: string; cells: number }>();
  /** Weapon Mastery Vex: attacker id -> target it has advantage against, and attacker turn-ends left. */
  /** Weapon Mastery Sap: sapped creature id -> attacker; its next attack roll has disadvantage until that attacker's next turn. */
  const sapped = new Map<string, { by: string }>();
  const vexed = new Map<string, { targetId: string; turnEnds: number }>();
  /** Reckless Attack: creatures that went reckless since their last turn started (advantage both ways). */
  const recklessOn = new Set<string>();
  /** Commander's Strike: creatures that gave up one attack of this turn's Attack action. */
  const forgoOne = new Set<string>();
  /** Commander's Strike: the superiority die an ordered ally adds to the one attack it makes now. */
  const commandDie = new Map<string, string>();
  /** Dust of Appearance: creature id -> the last round it stays revealed (no invisibility, no hiding, no turning invisible). */
  const revealed = new Map<string, number>();
  const isRevealed = (c: Creature): boolean => (revealed.get(c.id) ?? -1) >= round;
  /** Stunning Strike: the round a creature last stunned a target (no chaining on the same target in consecutive rounds, like other turn denial). */
  const stunnedLast = new Map<string, number>();
  /** Death Throe leftovers: cells that burn, ice over or fill with haze, through the end of round `until`. */
  const groundFx: { cells: GridPos[]; kind: 'burning' | 'ice' | 'cloud'; until: number; dc: number; srcId: string }[] = [];
  /** Hunter's Mark of a monster (its bonus action): the extra dice per weapon hit. The mark itself lives in `marks`. */
  const markDice = new Map<string, string>();
  /** Bardic Inspiration: creature id -> the die it may add to one failed attack roll or save. */
  const inspired = new Map<string, string>();
  /** Spell state (all per fight; nothing here outlives the combat). */
  /** Shocking Grasp: creature that cannot make opportunity attacks until the start of its next turn. */
  const noOpportunity = new Set<string>();
  /** Fleetfoot: attacker id -> the creatures it attacked this turn; they cannot make opportunity attacks against it until its next turn starts. */
  const fleetAttacked = new Map<string, Set<string>>();
  /** Chill Touch: creature that cannot regain hit points -> the caster whose next turn start frees it. */
  const noHealing = new Map<string, string>();
  /** Guiding Bolt: the next attack roll against this creature has advantage. */
  const guided = new Map<string, { by: string; turnEnds: number }>();
  /** Bless (+1d4) and Bane (-1d4) on attack rolls and saving throws. */
  const rollMods = new Map<string, { bless: boolean; bane: boolean }>();
  // A potion of Bless or Heroism drunk before the fight.
  for (const c of all) if (hasFlag(c, 'blessed')) rollMods.set(c.id, { bless: true, bane: false });
  /** Concentration: caster id -> what to undo when it ends. The visible state is the hidden `_concentration` pool. */
  const conc = new Map<string, { name: string; onEnd: () => void }>();
  /** Summoned creatures (src/rules/summon.ts): creature id -> its summoner. Summon items used this fight: summoner ids (one summon item per fight). */
  const summonMeta = new Map<string, { summonerId: string }>();
  const summonItemUsed = new Set<string>();
  let summonSeq = 0;
  /** Hunter's Mark (an automatic rider): hero id -> its quarry; `dead` once the quarry fell (the mark can move). Present only while the concentration holds. */
  const marks = new Map<string, { targetId: string; dead: boolean }>();
  /** Bound Blade Warlock (HOUSE RULE, src/data/boundBlade.ts): hero id -> the creature it Branded; `dead` once it fell. Eldritch Smite: the turn it was last used. Shades waiting to rise (hero ids). */
  const brands = new Map<string, { targetId: string; dead: boolean }>();
  const eldritchSmiteUsed = new Map<string, string>();
  const pendingShades: string[] = [];
  const lastDamageType = new Map<string, DamageType>();
  /** Damage types a creature took since the start of its previous turn (for regeneration's stoppedBy). */
  const takenSinceTurn = new Map<string, Set<DamageType>>();
  /** Resistance cantrip on a creature: the type it reduces and the turn it last did so. */
  const resistSpell = new Map<string, { type: DamageType; lastKey: string }>();
  const shielded = new Set<string>();
  /** Paladin: Smite of Protection (+2 AC, half cover, until the paladin's next turn) and the Holy Nimbus owners. */
  const coverUntil = new Map<string, Creature[]>();
  const nimbus = new Map<string, number>();
  const commanded = new Set<string>();
  /** Bestow Curse (from a runed weapon): the cursed creature -> its caster and the last round it lasts. */
  const cursed = new Map<string, { by: string; until: number }>();
  /** Runed weapons: the weapons (by creature and pool) that have fired this fight, and the control effect a weapon still has running (by creature and weapon). */
  const runeUsed = new Set<string>();
  const runeControl = new Map<string, { targetId: string; kind: string }>();
  /** Sleep: creature id -> caster, DC and stage (1 incapacitated, 2 unconscious). */
  const sleepers = new Map<string, { by: string; dc: number; stage: 1 | 2 }>();
  /**
   * Suggestion, Banishment and the Dominate spells (castHold): target id -> the hold on it. All three end with the caster's concentration (or the fight).
   * 'suggestion': Charmed, walks away from the fight (flag `_suggested`). 'banish': out of the fight (`away`, flag `_banished`). 'dominate': fights on the
   * caster's side (faction changed, flag `_dominated`; its former faction is kept to give back).
   */
  const holds = new Map<string, { kind: 'suggestion' | 'banish' | 'dominate' | 'left'; by: string; ability: Ability; dc: number; faction: Faction }>();
  const savageUsed = new Map<string, string>();
  /** Two-weapon fighting: creatures that made a main-hand Light attack this turn / their off-hand attack. */
  const lightMain = new Set<string>();
  const offhandDone = new Set<string>();
  /** Oathbow: attacker id -> its sworn enemy for this fight (kept after the enemy dies: there is no new choice until the next dawn). */
  const sworn = new Map<string, string>();
  const turnKey = (): string => `${round}:${turn.creatureId}`;
  /** Extra Attack: the active creature's Attack action. `left` attacks remain after the action was used. */
  const atk = { open: false, left: 0, loadingUsed: false, battle: false };
  /** Wizard Knight: Surge Step used this turn (turn keys), and Unbalancing Strike marks: target id -> the caster and the turn ends left. */
  const surgeStepUsed = new Set<string>();
  const unbalanced = new Map<string, { byId: string; turnEnds: number }>();
  /** The creature whose action is being resolved (so a save knows who cast the spell). */
  let actor: Creature | null = null;
  /** Thrown weapons used this turn, per item id (a weapon thrown once needs another to throw again). */
  const thrownThisTurn = new Map<string, number>();
  const surgeUsed = new Set<string>();
  /** Studied Attacks (Fighter 13): attacker id -> creature it missed and has advantage against, in its own turn ends. */
  const studied = new Map<string, { targetId: string; turnEnds: number }>();
  /** Tactical Shift / Remarkable Athlete: cells of free (non-provoking) movement left this turn, per creature. */
  const shift = new Map<string, number>();
  /** Peerless Aim (Boon of Combat Prowess), Sneak Attack and Cleave: turn key of the last use, per creature. */
  const peerlessUsed = new Map<string, string>();
  const sneakUsed = new Map<string, string>();
  const cleaveUsed = new Map<string, string>();
  /** Ranger: Colossus Slayer and Superior Hunter's Prey (turn key of the last use), Multiattack Defense (attacker>target -> turn key of the hit), Nature's Veil (turn ends left, flags it added). */
  /** The turn Brigid's fire was last used in (only the hero has it). */
  let brigidUsed = '';
  const colossusUsed = new Map<string, string>();
  const lifedrinkerUsed = new Map<string, string>();
  const preyUsed = new Map<string, string>();
  /**
   * Feats (stage 2). Heavy Hitter: turn key of the last damage bonus, and the creatures whose follow-up attack is open this turn.
   * Long Reach: creatures that attacked with their reach weapon this turn (the butt strike is open). Bulwark: turn key of the last
   * shove. Warden: creatures held at speed 0 until their turn ends. Guarded Mind: creatures hit by a hero with it have disadvantage on
   * their next concentration save (turn ends left of the hero).
   */
  const heavyUsed = new Map<string, string>();
  const heavyBonus = new Set<string>();
  const reachMain = new Set<string>();
  const bulwarkUsed = new Map<string, string>();
  const held = new Set<string>();
  /** Power Word Stun on a creature too strong to be stunned: speed 0 stays through its next turn (held is cleared at each turn start; this brings it back once). */
  const pwHold = new Set<string>();
  const guardedHit = new Map<string, { byId: string; turnEnds: number }>();
  const multiDef = new Map<string, string>();
  const veil = new Map<string, { turnEnds: number; added: string[] }>();
  /** HOUSE RULE: the attack made straight after a Blink Dog teleport counts as made from hiding (advantage). */
  const blinkAdv = new Set<string>();
  /** Death Ward: the first time the creature would drop to 0 HP it drops to 1 instead. */
  /** Legendary creatures that have taken their legendary action since their own last turn. */
  const legendaryUsed = new Map<string, number>();
  /** HOUSE RULE (Downed, not dead): the one rouse without a potion a fight allows (see `rouse`). */
  let houseRouseUsed = false;
  const deathWard = new Set<string>(all.filter((c) => (c.resources['_deathWard']?.current ?? 0) > 0).map((c) => c.id));
  /** Polymorph: creature id -> the function that gives it back its own form. */
  const trueForm = new Map<string, () => void>();
  /** Spirit Guardians: caster id -> the emanation (radius in cells, save DC, damage) that follows them. */
  const auras = new Map<string, { radius: number; dc: number; dice: string; type: DamageType }>();
  /**
   * Conjure Woodland Beings (an emanation around the caster) and Conjure Animals (the same ring around a spectral pack that is a
   * point on the grid, not a creature): owner id -> the effect. Triggers: an enemy ends its turn inside, an enemy moves into it, and
   * the ring moving over an enemy (the caster walking, or the pack moving). Once per creature per turn: `emanationHit`.
   */
  interface Emanation {
    kind: 'beings' | 'pack' | 'elemental';
    name: string;
    radius: number;
    dc: number;
    dice: string;
    type: DamageType;
    ability: Ability;
    half: boolean;
    /** The pack's cell (kind 'pack'). */
    pos?: GridPos;
    /** The turn key in which the pack (or spirit) last moved. */
    movedKey?: string;
    /** Conjure Elemental: the creature the spirit holds Restrained, the 4d8 repeat-save damage, and the name shown ("Fire spirit"). */
    heldId?: string;
    repeatDice?: string;
    label?: string;
  }
  const emanations = new Map<string, Emanation>();
  /** "ownerId|targetId" -> the turn key in which that creature already made the save. */
  const emanationHit = new Map<string, string>();
  /** Monster auras: "ownerId|auraId|targetId" for each creature that passed the save and is immune for the rest of the fight. */
  const auraImmune = new Set<string>();
  let lastAttackMode: RollMode = 'normal';
  let lastAttackOutcome: AttackOutcome = 'miss';
  /** The natural d20 of the last attack roll (Sword of Sharpness, Vorpal Sword and the like act on a natural 20 only). */
  let lastAttackD20 = 0;
  const speedOf = (c: Creature): number => (held.has(c.id) ? 0 : Math.max(0, effectiveSpeed(c) - (hasFlag(c, 'freedom') ? 0 : (slowed.get(c.id)?.cells ?? 0))));
  let events: GameEvent[] = [];

  /** Intimidation (CombatOptions.intimidationDc): the leader is the highest-XP non-boss monster that starts the fight. */
  const isBoss = (c: Creature): boolean => c.resources['_boss'] !== undefined || MONSTERS.find((d) => d.id === c.defId)?.role === 'boss';
  const scare: { leaderId?: string; done: boolean } = { done: false };
  if (options.intimidationDc !== undefined && !all.some((c) => c.faction === 'enemy' && isBoss(c))) {
    let best = -1;
    for (const c of all) {
      if (c.faction !== 'enemy') continue;
      const xp = MONSTERS.find((d) => d.id === c.defId)?.xp ?? 0;
      if (xp > best) {
        best = xp;
        scare.leaderId = c.id;
      }
    }
  }
  function intimidate(): void {
    const leader = scare.leaderId === undefined ? undefined : byId.get(scare.leaderId);
    const dc = options.intimidationDc;
    if (scare.done || !leader || dc === undefined) return;
    scare.done = true;
    const hero = byId.get('player');
    if (!hero || !isAlive(hero)) return;
    const followers = all.filter(
      (c) => c.faction === 'enemy' && c.id !== leader.id && isAlive(c) && c.level <= leader.level && !isBoss(c) && c.abilities.int >= 4 && !immuneTo(c, 'frightened'),
    );
    if (followers.length === 0) return;
    let shaken = 0;
    for (const c of followers) {
      if (rollSave(c, 'wis', dc, 'frightened')) continue;
      // Until the end of its own next turn; the creature whose turn it is now first finishes that one.
      const rounds = c.id === turn.creatureId ? 2 : 1;
      c.conditions = c.conditions.filter((x) => x.condition !== 'frightened');
      c.conditions.push(makeCondition('frightened', rounds, c.id));
      emit({ type: 'conditionAdded', creatureId: c.id, condition: 'frightened' });
      shaken++;
    }
    const plural = /s$/i.test(leader.name) ? leader.name : `${leader.name}s`;
    log(`${hero.name}'s presence shakes the ${plural.toLowerCase()}: ${shaken} frightened.`);
  }

  const emit = (e: GameEvent): void => {
    events.push(e);
    if (e.type === 'death' && e.creatureId === scare.leaderId) intimidate();
  };
  const log = (text: string): void => emit({ type: 'log', text });
  /** A named feature or reaction took effect (structured companion of a log line; see GameEvent 'feature'). */
  const feature = (c: Creature, id: string, label: string, extra: { targetId?: string; amount?: number; detail?: string } = {}): void => {
    const e: GameEvent = { type: 'feature', creatureId: c.id, id, label };
    if (extra.targetId !== undefined) e.targetId = extra.targetId;
    if (extra.amount !== undefined) e.amount = extra.amount;
    if (extra.detail !== undefined) e.detail = extra.detail;
    emit(e);
  };

  const active = (): Creature => byId.get(turn.creatureId) as Creature;
  const occupiedBy = (p: GridPos, exceptId?: string): Creature | undefined =>
    all.find((c) => isAlive(c) && c.id !== exceptId && c.pos.x === p.x && c.pos.y === p.y);
  /** Halfling Nimbleness: a halfling may move through (not stop in) the space of a creature larger than itself. */
  const SIZE_RANK: Record<string, number> = { tiny: 0, small: 1, medium: 2, large: 3, huge: 4 };
  const stepsThrough = (mover: Creature, o: Creature | undefined): boolean =>
    o !== undefined && hasFlag(mover, 'nimbleness') && (SIZE_RANK[o.size] ?? 2) > (SIZE_RANK[mover.size] ?? 2);

  // ------------------------------------------------------------------ rolls

  // ------------------------------------------------------------------ traps

  /** The rules' trap resolver wired to this fight's saves, damage and conditions. */
  const trapIO: TrapIO = {
    inCombat: true,
    nav,
    roll: (dice) => rollTrapDice(rng, dice),
    creaturesIn: (cells) => all.filter((o) => isAlive(o) && cells.some((p) => p.x === o.pos.x && p.y === o.pos.y)),
    areaCells: (shape, origin, toward, size) => computeAreaCells(nav, origin, toward, 0, { shape, size }),
    save: (c, ability, dc, origin) => rollSave(c, ability, dc, undefined, { origin }),
    areaDamage: (c, amount, saved, half) => {
      if (half && hasFlag(c, 'evasion') && !isIncapacitated(c)) {
        feature(c, 'evasion', 'Evasion', { amount: saved ? amount : amount - Math.floor(amount / 2) });
        return saved ? 0 : Math.floor(amount / 2);
      }
      // Bulwark (feat): a successful Dexterity save against half damage takes none (trap saves are Dexterity).
      if (saved && half && hasFlag(c, 'bulwarkSave') && !isIncapacitated(c)) {
        feature(c, 'bulwarkSave', 'Bulwark', { amount: Math.floor(amount / 2) });
        return 0;
      }
      return saved ? (half ? Math.floor(amount / 2) : 0) : amount;
    },
    damage: (c, amount, type) => dealDamage(c, amount, type, undefined, false),
    condition: (c, condition, escapeDc) => {
      if (hasCondition(c, condition)) return;
      const cond = makeCondition(condition, null);
      if (escapeDc !== undefined) cond.escapeDc = escapeDc;
      c.conditions.push(cond);
      emit({ type: 'conditionAdded', creatureId: c.id, condition });
    },
    isAlive,
    note: log,
    emit,
  };

  /** A creature stepped (or was forced) onto a live trap: it goes off. A pit also ends the creature's whole move for the turn. */
  function triggerTrap(c: Creature, t: TrapInstance, heading: GridPos): void {
    const out = springTrap(t, c, trapIO, heading);
    if (out.endsMove && c.id === turn.creatureId) turn.movementLeft = 0;
  }

  // ------------------------------------------------------------------ floor hazards (src/core/hazards.ts)

  /** The floor's vents, cracked tiles and thin ice, when it has any (they ride on the nav grid). */
  const hz = nav.hazards;
  /** Creatures in the freezing water of broken thin ice -> the cell that broke. */
  const icy = new Map<string, GridPos>();
  const airborne = (c: Creature): boolean => hasFlag(c, 'flying') || hasFlag(c, 'hover');

  // ------------------------------------------------------------------ flight (src/rules/flight.ts): aloft creatures

  /** HOUSE RULE: a flier (hover: the flight passive; flying: the Sphinx and the Pseudodragon) may be ALOFT, about 15 feet up (src/rules/flight.ts). */
  const canFly = (c: Creature): boolean => hasFlag(c, 'hover') && c.faction !== 'object';
  const lowCeilingHere = (p: GridPos): boolean => nav.lowCeilingAt?.(p) === true;
  /** Take Off and Land, once each turn (a free action). */
  const flightMoved = new Set<string>();
  const cantReachSaid = new Set<string>();
  const wingsLeft = (c: Creature): number => c.resources['_wings']?.current ?? 1;

  function land(c: Creature, why: 'chosen' | 'ceiling'): void {
    delete c.resources['_aloft'];
    feature(c, 'land', 'Lands', {});
    log(why === 'ceiling' ? `${c.name} ducks under the low ceiling and lands.` : `${c.name} lands.`);
  }

  /** Flight is gone while aloft (spell ended, knocked down, helpless): a fall of 1d6, Prone. A creature already down just lands. */
  function fall(c: Creature): void {
    delete c.resources['_aloft'];
    if (!isAlive(c)) return;
    FLIGHT.stats.falls += 1;
    feature(c, 'fall', 'Falls', {});
    log(`${c.name} falls out of the air.`);
    if (!c.downed) dealDamage(c, rollDice(rng, FLIGHT.fallDice).total, 'bludgeoning', undefined, false);
    if (isAlive(c) && !hasCondition(c, 'prone')) {
      c.conditions.push(makeCondition('prone', null));
      emit({ type: 'conditionAdded', creatureId: c.id, condition: 'prone' });
    }
  }

  /** Called after every command and at each turn start: anyone aloft who can no longer stay up comes down. */
  function settleAloft(): void {
    for (const c of all) {
      if (!isAloft(c)) continue;
      if (!isAlive(c)) delete c.resources['_aloft'];
      else if (c.downed || !canFly(c) || hasCondition(c, 'prone') || isIncapacitated(c) || effectiveSpeed(c) <= 0) fall(c);
    }
  }

  function takeOffCheck(c: Creature): { ok: boolean; reason?: string } {
    if (!FLIGHT.enabled) return { ok: false, reason: 'Flight is off' };
    if (!canFly(c)) return { ok: false, reason: 'You cannot fly' };
    if (isAloft(c)) return { ok: false, reason: 'Already aloft' };
    if (flightMoved.has(turnKey())) return { ok: false, reason: 'One take-off or landing a turn' };
    if (hasCondition(c, 'prone') || isIncapacitated(c) || effectiveSpeed(c) <= 0) return { ok: false, reason: 'You cannot rise' };
    if (lowCeilingHere(c.pos)) return { ok: false, reason: 'The ceiling is too low' };
    if (c.resources['_wings'] !== undefined && !flightFlagFromSpell(c) && !wingsSpent.has(c.id) && wingsLeft(c) <= 0) return { ok: false, reason: 'The boots are spent until a long rest' };
    return { ok: true };
  }
  /** Winged Boots charge: the first Take Off of a fight spends one (not when a spell or potion gives the flight too). */
  const wingsSpent = new Set<string>();
  const flightFlagFromSpell = (c: Creature): boolean => c.resources['_flySpell'] !== undefined;

  function takeOff(c: Creature): void {
    c.resources['_aloft'] = { name: 'Aloft', current: 1, max: 0, refresh: 'longRest' };
    flightMoved.add(turnKey());
    const w = c.resources['_wings'];
    if (w && !flightFlagFromSpell(c) && !wingsSpent.has(c.id)) {
      wingsSpent.add(c.id);
      w.current -= 1;
    }
    FLIGHT.stats.takeOffs += 1;
    feature(c, 'takeOff', 'Rises', {});
    log(`${c.name} rises into the air.`);
  }

  const sameCell = (a: GridPos, b: GridPos): boolean => a.x === b.x && a.y === b.y;

  /** A vent erupts: everything on it and next to it makes a Dexterity save, half damage on a success (fire or cold by the vent). */
  function eruptVent(v: PlacedHazard): void {
    if (!hz) return;
    const cells = hz.zone(v);
    const type: DamageType = v.element === 'cold' ? 'cold' : 'fire';
    hz.stats.eruptions += 1;
    emit({ type: 'hazardFx', fx: 'ventErupt', ids: [v.id], at: { x: v.pos.x, y: v.pos.y }, cells: cells.map((p) => ({ x: p.x, y: p.y })) });
    log(`The ${v.label} erupts!`);
    const hit = all.filter((o) => isAlive(o) && cells.some((p) => sameCell(p, o.pos)));
    if (hit.length === 0) return;
    const amount = rollDice(rng, `${ventDice(depth)}d6`).total;
    for (const t of hit) {
      if (!isAlive(t)) continue;
      const saved = rollSave(t, 'dex', ventDc(depth), undefined, { origin: v.pos });
      const dmg = trapIO.areaDamage ? trapIO.areaDamage(t, amount, saved, true) : saved ? Math.floor(amount / 2) : amount;
      hz.stats.eruptionHits += 1;
      if (dmg > 0 || !saved) dealDamage(t, dmg, type, undefined, false);
    }
  }

  // ------------------------------------------------------------------ the dragon's lair (src/core/lair.ts, floor 20)

  const lair = hz?.lair;

  /** Everything standing on these cells makes a save against `dice` of `type` (the lair's strikes and zones): half on a save. */
  function lairHit(cells: GridPos[], ability: 'dex' | 'con', dc: number, dice: string, type: DamageType, origin: GridPos, label: string, counter: 'strikeHits' | 'zoneHits'): void {
    if (!lair) return;
    const hit = all.filter((o) => isAlive(o) && cells.some((p) => sameCell(p, o.pos)));
    if (hit.length === 0) return;
    const amount = rollDice(rng, dice).total;
    for (const t of hit) {
      if (!isAlive(t)) continue;
      const saved = rollSave(t, ability, dc, undefined, { origin });
      const dmg = trapIO.areaDamage ? trapIO.areaDamage(t, amount, saved, true) : saved ? Math.floor(amount / 2) : amount;
      lair.stats[counter] += 1;
      log(`${t.name} is caught by the ${label}.`);
      if (dmg > 0 || !saved) dealDamage(t, dmg, type, undefined, false);
    }
  }

  /** The start of a round in the dragon's room: what was announced lands, zones hurt, a tremor shakes, and the next round's marks are drawn. */
  function lairRound(): void {
    if (!lair || !LAIR_TUNING.enabled) return;
    if (round <= 1) lair.reset();
    const heroes = all.filter((o) => isAlive(o) && isFriendlySide(o) && lair.inLair(o.pos));
    if (heroes.length === 0 || round < 1) {
      if (lair.marks.length > 0 || lair.tremorDue > 0) {
        lair.reset();
        emit({ type: 'lairFx', fx: 'clear' });
      }
      return;
    }
    // 1. What was announced lands.
    for (const m of lair.dueStrikes(round)) {
      const sp = m.spec as StrikeSpec;
      lair.stats.strikes += 1;
      emit({ type: 'lairFx', fx: 'strike', cells: m.cells.map((p) => ({ x: p.x, y: p.y })), element: m.element });
      lairHit(m.cells, 'dex', sp.dc, sp.dice, m.element, m.cells[Math.floor(m.cells.length / 2)] as GridPos, sp.label, 'strikeHits');
    }
    for (const m of lair.hurtingZones(round)) {
      const sp = m.spec as ZoneSpec;
      lairHit(m.cells, sp.ability, sp.dc, sp.dice, m.element, m.cells[0] as GridPos, sp.label, 'zoneHits');
    }
    if (lair.tremorDue === round) {
      lair.tremorDue = 0;
      lair.stats.tremors += 1;
      emit({ type: 'lairFx', fx: 'tremor' });
      log('The lair shakes!');
      for (const o of all) {
        if (!isAlive(o) || airborne(o) || !lair.inLair(o.pos) || hasCondition(o, 'prone')) continue;
        if (rollSave(o, 'dex', LAIR_TUNING.tremor.dc)) continue;
        lair.stats.tremorFalls += 1;
        o.conditions.push(makeCondition('prone', null));
        emit({ type: 'conditionAdded', creatureId: o.id, condition: 'prone' });
      }
    }
    lair.expire(round);
    if (!all.some((o) => isAlive(o) && isFriendlySide(o)) || !all.some((o) => isAlive(o) && o.faction === 'enemy')) return;
    // 2. The next round's marks.
    const live = all.filter((o) => isAlive(o) && isFriendlySide(o) && lair.inLair(o.pos));
    if (round >= LAIR_TUNING.firstRound && live.length > 0) {
      const taken: GridPos[] = [];
      const strikes: StrikeSpec[] = [];
      const colourStrike = lair.spec.strike;
      for (let i = 0; i < LAIR_TUNING.stalactite.count; i++) strikes.push(LAIR_TUNING.stalactite);
      if (colourStrike) for (let i = 0; i < colourStrike.count; i++) strikes.push(colourStrike);
      const aim = (): GridPos | null => {
        const anchor = (rng.pick(live) as Creature).pos;
        return rng.chance(LAIR_TUNING.aimChance) ? { x: anchor.x, y: anchor.y } : lair.centreNear(anchor, LAIR_TUNING.scatter, rng, taken);
      };
      for (const sp of strikes) {
        const centre = aim();
        if (!centre) continue;
        taken.push(centre);
        lair.add('strike', lair.area(centre, sp.radius, (p) => nav.isWalkable(p)), sp.element, round + 1, round + 1, sp);
      }
      const zs = lair.spec.zone;
      if (zs && round % zs.every === 0 && lair.activeZones().length < zs.maxActive) {
        for (let i = 0; i < zs.count; i++) {
          const centre = aim();
          if (!centre) continue;
          taken.push(centre);
          lair.add('zone', lair.area(centre, zs.radius, (p) => nav.isWalkable(p)), zs.element, round + 1, round + zs.lasts, zs);
        }
      }
      if (lair.tremorDue === 0 && round >= LAIR_TUNING.tremor.fromRound && rng.chance(LAIR_TUNING.tremor.chance)) {
        lair.tremorDue = round + 1;
        emit({ type: 'lairFx', fx: 'tremor', primed: true });
        log('The ground trembles: brace yourself!');
      }
      if (lair.marks.some((m) => m.kind === 'strike' && m.due === round + 1)) log('Marked cells are about to be struck!');
    }
    emit({
      type: 'lairFx',
      fx: 'show',
      marks: lair.marks.flatMap((m) =>
        m.cells.map((cell) => ({ cell: { x: cell.x, y: cell.y }, kind: m.kind, element: m.element, primed: m.kind === 'strike' || m.due > round, label: m.spec.label })),
      ),
    });
  }

  // ------------------------------------------------------------------ lair actions (src/rules/lairActions.ts, docs/BOSS_KITS.md)

  const lairRoomCells: readonly GridPos[] = options.lairRoom ?? nav.bossRoomCells ?? [];
  const lairRoomKeys = new Set(lairRoomCells.map((p) => p.y * nav.width + p.x));
  const inLairRoom = (p: GridPos): boolean => lairRoomKeys.has(p.y * nav.width + p.x);
  /** The pseudo-turn's place in the initiative order: this many creatures act before it (count 20, losing ties). */
  let lairSlot: number | undefined;
  let lairFiredRound = -1;
  let lairLastId: string | undefined;
  let lairPending: { action: LairAction; bossId: string; cells: GridPos[] } | undefined;
  const lairGround: { id: number; action: LairAction; cells: GridPos[]; until: number; srcId: string }[] = [];
  let lairGroundSeq = 0;
  const lairHitKey = new Map<string, string>();
  const lairDefOf = (c: Creature): LairAction[] | undefined => (c.faction === 'enemy' && c.resources['_boss'] !== undefined ? MONSTERS.find((m) => m.id === c.defId)?.lair?.actions : undefined);

  /** The boss whose lair is at work: alive, in its boss room, with a hero-side creature in the room too (never on the floor-20 lair, which has its own system). */
  function lairBoss(): Creature | undefined {
    if (LAIR_ACTIONS.mode === 'off' || lairSlot === undefined || hz?.lair || lairRoomKeys.size === 0) return undefined;
    const boss = all.find((c) => isAlive(c) && !isSummon(c) && lairDefOf(c) !== undefined && inLairRoom(c.pos));
    return boss && all.some((o) => isAlive(o) && isFriendlySide(o) && inLairRoom(o.pos)) ? boss : undefined;
  }

  const lairDc = (dc: number): number => dc + LAIR_ACTIONS.dcBonus;

  /** Make the ground's difficult cells so (and ordinary again when their time is up). */
  function lairSlowSync(): void {
    if (!nav.setSlow) return;
    for (const g of lairGround) nav.setSlow(g.cells, false);
    for (const g of lairGround) if (g.action.ground?.difficult && g.until >= round) nav.setSlow(g.cells, true);
  }

  function lairMarks(): LairMarkView[] {
    const marks: LairMarkView[] = [];
    if (lairPending) for (const p of lairPending.cells) marks.push({ cell: { x: p.x, y: p.y }, kind: 'strike', element: lairPending.action.element, primed: true, label: lairPending.action.name });
    for (const g of lairGround) if (g.until >= round) for (const p of g.cells) marks.push({ cell: { x: p.x, y: p.y }, kind: 'zone', element: g.action.element, primed: false, label: g.action.ground?.label ?? g.action.name });
    return marks;
  }

  /** Everything gone: the fight is over, or the lair has nobody to act on. */
  function lairClear(): void {
    const had = lairPending !== undefined || lairGround.length > 0;
    lairPending = undefined;
    for (const g of lairGround) nav.setSlow?.(g.cells, false);
    lairGround.length = 0;
    if (had) emit({ type: 'lairFx', fx: 'clear' });
  }

  /** What a lair action does to one creature standing in its cells. */
  function lairEffect(boss: Creature, a: LairAction, t: Creature, origin: GridPos): void {
    if (!isAlive(t) || (!a.save && !a.damage && !a.condition && !a.shove)) return;
    let saved = false;
    if (a.save) saved = rollSave(t, a.save.ability, lairDc(a.save.dc), a.condition?.condition, { origin });
    if (a.damage) {
      const raw = Math.round(rollDice(rng, a.damage.dice).total * LAIR_ACTIONS.damageFactor);
      const half = a.save?.halfOnSave === true;
      const dmg = trapIO.areaDamage ? trapIO.areaDamage(t, raw, saved, half) : saved ? (half ? Math.floor(raw / 2) : 0) : raw;
      log(`${t.name} is caught by ${a.name}.`);
      if (dmg > 0 || !saved) dealDamage(t, dmg, a.damage.type, boss.id, false);
    } else if (!saved) log(`${t.name} is caught by ${a.name}.`);
    if (!isAlive(t) || saved) return;
    if (a.condition) {
      const sv = a.save;
      addCondition(t, { condition: a.condition.condition, ...(a.condition.rounds > 0 ? { rounds: a.condition.rounds } : {}), ...(a.condition.saveEnds && sv ? { saveEnds: { ability: sv.ability, dc: lairDc(sv.dc) } } : {}) }, boss);
    }
    if (a.shove) forcedMove(t, boss, Math.sign(t.pos.x - boss.pos.x) * Math.sign(a.shove), Math.sign(t.pos.y - boss.pos.y) * Math.sign(a.shove), Math.abs(a.shove));
  }

  /** Ground left by a lair action touches a creature that starts its turn on it or steps onto it (once a turn for each patch). */
  function lairGroundHit(c: Creature, at: GridPos): void {
    for (const g of lairGround) {
      const spec = g.action.ground;
      if (!spec || g.until < round || !isAlive(c) || c.faction === 'enemy' || !g.cells.some((p) => sameCell(p, at))) continue;
      const key = `${c.id}|${g.id}`;
      if (lairHitKey.get(key) === turnKey()) continue;
      lairHitKey.set(key, turnKey());
      const boss = byId.get(g.srcId) as Creature;
      if (spec.slick && !airborne(c) && !hasCondition(c, 'prone')) {
        if (!rollSave(c, spec.save?.ability ?? 'dex', lairDc(spec.save?.dc ?? 14))) {
          addCondition(c, { condition: 'prone' }, boss);
          log(`${c.name} slips on the ${spec.label}.`);
        }
        continue;
      }
      if (!spec.damage && !spec.condition) continue;
      const saved = spec.save ? rollSave(c, spec.save.ability, lairDc(spec.save.dc), spec.condition?.condition) : false;
      if (spec.damage) {
        const raw = Math.round(rollDice(rng, spec.damage.dice).total * LAIR_ACTIONS.damageFactor);
        const dmg = saved ? (spec.save?.halfOnSave ? Math.floor(raw / 2) : 0) : raw;
        log(`${c.name} is caught in the ${spec.label}.`);
        if (dmg > 0 || !saved) dealDamage(c, dmg, spec.damage.type, g.srcId, false);
      }
      if (isAlive(c) && !saved && spec.condition) addCondition(c, { condition: spec.condition.condition, rounds: spec.condition.rounds }, boss);
    }
  }

  /** The cells an action will cover, aimed at the hero's side (null: nowhere to put it). */
  function lairAim(boss: Creature, a: LairAction, heroes: Creature[]): GridPos[] | null {
    const area = a.area;
    if (!area) return [];
    const ok = (p: GridPos): boolean => nav.inBounds(p) && nav.isWalkable(p) && inLairRoom(p);
    const cells = new Map<number, GridPos>();
    const put = (list: GridPos[]): void => {
      for (const p of list) cells.set(p.y * nav.width + p.x, p);
    };
    if (area.shape === 'around') put(burstCells(boss.pos, area.radius, (p) => ok(p) && !sameCell(p, boss.pos)));
    else if (area.shape === 'line') {
      const target = (rng.pick(heroes) as Creature).pos;
      put(computeAreaCells(nav, boss.pos, target, 0, { shape: 'line', size: area.length }).filter(inLairRoom));
    } else {
      const centres: GridPos[] = [];
      for (let i = 0; i < (area.count ?? 1); i++) {
        const anchor = (rng.pick(heroes) as Creature).pos;
        let centre: GridPos | undefined = rng.chance(LAIR_ACTIONS.aimChance) ? { x: anchor.x, y: anchor.y } : undefined;
        if (!centre) {
          const near = lairRoomCells.filter((p) => chebyshev(p, anchor) <= LAIR_ACTIONS.scatter && !centres.some((q) => sameCell(q, p)));
          centre = near.length > 0 ? (rng.pick(near) as GridPos) : { x: anchor.x, y: anchor.y };
        }
        centres.push(centre);
        put(burstCells(centre, area.radius, ok));
      }
    }
    return cells.size > 0 ? [...cells.values()] : null;
  }

  /** The summon of a lair action: scaled spirits answer on the boss's side (the summon system, src/rules/summon.ts). */
  function lairSummon(boss: Creature, a: LairAction): void {
    const s = a.summon;
    if (!s) return;
    const fake: ActionDef = { id: 'lair_summon', name: a.name, description: a.warn, icon: 'special', cost: 'free', targeting: { kind: 'self' } };
    for (let i = 0; i < (s.count ?? 1); i++) castSummon(boss, fake, `aid:${s.template}:${s.level}:0:${s.name}`);
  }

  /** What was announced lands. */
  function lairLand(boss: Creature, p: { action: LairAction; cells: GridPos[] }): void {
    const a = p.action;
    log(a.lands ?? `${a.name}!`);
    if (p.cells.length > 0) {
      emit({ type: 'lairFx', fx: 'strike', cells: p.cells.map((c) => ({ x: c.x, y: c.y })), element: a.element, label: a.name });
      const origin = boss.pos;
      const hit = all.filter((o) => isAlive(o) && o.faction !== 'enemy' && p.cells.some((c) => sameCell(c, o.pos)));
      for (const t of hit) lairEffect(boss, a, t, origin);
      if (a.ground) lairGround.push({ id: ++lairGroundSeq, action: a, cells: p.cells, until: round + a.ground.rounds, srcId: boss.id });
    }
    if (a.summon && isAlive(boss)) lairSummon(boss, a);
  }

  /** The boss's lair takes its turn: what was announced lands, the next action is announced. */
  function lairTurn(): void {
    objectiveTurn();
    if (over) return;
    const boss = lairBoss();
    if (!boss) {
      if (obj.phase === 'over' || objSpec === undefined) lairClear();
      return;
    }
    const actions = lairDefOf(boss) as LairAction[];
    if (lairPending && lairPending.bossId === boss.id) lairLand(boss, lairPending);
    lairPending = undefined;
    for (let i = lairGround.length - 1; i >= 0; i--) if ((lairGround[i] as { until: number }).until < round) lairGround.splice(i, 1);
    lairSlowSync();
    if (checkOver()) return;
    const heroes = all.filter((o) => isAlive(o) && isFriendlySide(o) && inLairRoom(o.pos));
    if (heroes.length > 0 && round >= LAIR_ACTIONS.firstRound) {
      for (let tries = 0; tries < 3 && !lairPending; tries++) {
        // A boss with three spirits at its side calls no more.
        const a = pickLairAction(sideSummons(boss).length >= SUMMON_CAP ? actions.filter((x) => !x.summon) : actions, lairLastId, rng);
        if (!a) break;
        const cells = lairAim(boss, a, heroes);
        if (!cells) continue;
        lairLastId = a.id;
        lairPending = { action: a, bossId: boss.id, cells };
        log(a.warn);
      }
    }
    emit({ type: 'lairFx', fx: 'show', marks: lairMarks(), ...(lairPending ? { label: lairPending.action.warn } : {}) });
  }

  /** The lair's turn, if it falls at this place in the order and has not acted this round (round 0, the hero's ambush turn, has none). */
  function lairTurnIfDue(position: number): void {
    if (lairSlot === undefined || lairSlot !== Math.min(position, order.length) || lairFiredRound === round || round < 1) return;
    lairFiredRound = round;
    lairTurn();
  }

  // ------------------------------------------------------------------ fight objectives (src/rules/objectives.ts)
  const objSpec = OBJECTIVES.mode === 'on' ? options.objective : undefined;
  /** The objective's state. Ritual: 'chant' (the chanter holds the chant), 'idle' (broken, may begin again), 'over'. Alarm: 'run', 'ringing', 'over'. */
  const obj = { phase: (objSpec?.kind === 'alarm' ? 'run' : 'idle') as 'idle' | 'chant' | 'run' | 'ringing' | 'over', progress: 0, startedRound: 1, ringRound: -1 };
  /** (A function, so the checks after a call that may end the objective are not narrowed away.) */
  /** The runner started this turn next to the gong, so it may ring it. */
  let ringOk = false;
  const objOver = (): boolean => obj.phase === 'over';
  const objChanter = (): Creature | undefined => (objSpec?.kind === 'ritual' ? byId.get(objSpec.chanterId) : undefined);
  /** Who still runs for the alarm: the one runner, or every lookout that can. */
  const objRunners = (): Creature[] => (objSpec?.kind === 'alarm' ? (objSpec.lookouts ?? [objSpec.runnerId]).map((id) => byId.get(id)).filter((c): c is Creature => c !== undefined && isAlive(c) && !hasCondition(c, 'petrified')) : []);
  const onFoot = (): boolean => objSpec?.kind === 'alarm' && objSpec.lookouts !== undefined;

  function objectiveText(): { chip: string; tip: string } | undefined {
    if (!objSpec) return undefined;
    if (objSpec.kind === 'ritual') {
      const c = objChanter();
      if (!c) return undefined;
      const n = objSpec.rounds;
      if (obj.phase === 'chant') {
        const last = obj.progress >= n - 1;
        return { chip: `Ritual ${Math.min(obj.progress, n)}/${n}`, tip: `${c.name} is chanting${last ? ' and is nearly done' : ''}. Kill or bind it, knock over its focus (an action next to it), or hurt it so the chant slips.` };
      }
      return { chip: `Ritual 0/${n}`, tip: `${c.name}'s chant is broken. It begins again if it can still chant.` };
    }
    if (obj.phase === 'ringing') return onFoot() ? { chip: 'Help!', tip: 'A lookout got through. More foes are coming in at the doors.' } : { chip: 'Alarm!', tip: 'The gong has rung. More foes are coming in at the doors.' };
    const r = objRunners()[0];
    if (!r) return undefined;
    if (onFoot()) return { chip: `Lookouts ${objRunners().length}`, tip: 'They run to the next room for help. Kill, bind or block every one of them and nobody comes.' };
    return { chip: 'Alarm', tip: `${r.name} runs for the gong. Kill, bind or block it before it rings.` };
  }

  function objectiveView(): ObjectiveView | undefined {
    if (!objSpec || !began || over || obj.phase === 'over' || lairSlot === undefined) return undefined;
    const text = objectiveText();
    if (!text) return undefined;
    const chanter = objChanter();
    const prime = objSpec.kind === 'ritual' ? (chanter && isAlive(chanter) ? [chanter] : []) : obj.phase === 'run' ? objRunners() : [];
    return { kind: objSpec.kind, chip: text.chip, tip: text.tip, at: lairSlot, priorityIds: prime.map((c) => c.id), warning: lairPending !== undefined, cell: objSpec.kind === 'ritual' ? objSpec.focus : objSpec.gong };
  }

  /** The objective is finished: stopped, or done. Clears what it had marked on the board. */
  function objEnd(text: string | undefined, fx: 'ended' | 'done'): void {
    if (!objSpec || obj.phase === 'over') return;
    obj.phase = 'over';
    const c = objChanter();
    if (c && conc.has(c.id)) {
      // The chant ends quietly (no "concentration ends" line: the objective's own line says what happened).
      conc.delete(c.id);
      delete c.resources['_concentration'];
      feature(c, 'concentrationEnd', 'Concentration ends', {});
    }
    if (lairPending) {
      lairPending = undefined;
      emit({ type: 'lairFx', fx: 'clear' });
    }
    if (text) log(text);
    emit({ type: 'objective', fx, kind: objSpec.kind, text: text ?? '' });
  }

  const chanterBound = (c: Creature): boolean => c.conditions.some((x) => x.condition === 'grappled' || x.condition === 'restrained');
  const chanterAble = (c: Creature): boolean => isAlive(c) && !isIncapacitated(c) && !chanterBound(c) && objSpec?.kind === 'ritual' && sameCell(c.pos, objSpec.focus);

  /** The chant is a concentration: it ends by the ordinary rules (damage, incapacity, death), and this is where it is noticed. */
  function chantBroken(c: Creature): void {
    if (obj.phase !== 'chant') return;
    obj.phase = 'idle';
    obj.progress = 0;
    if (lairPending) {
      lairPending = undefined;
      emit({ type: 'lairFx', fx: 'clear' });
    }
    if (!isAlive(c)) {
      objEnd(`${c.name} falls. The chant dies with it.`, 'ended');
      return;
    }
    log(`${c.name}'s chant is broken!`);
    emit({ type: 'objective', fx: 'broken', kind: 'ritual', text: `${c.name}'s chant is broken!` });
  }

  function chantBegin(c: Creature): void {
    obj.phase = 'chant';
    obj.progress = 0;
    obj.startedRound = Math.max(1, round);
    beginConcentration(c, undefined, 'the chant', () => chantBroken(c), 99);
  }

  /** What stops an objective without any one blow: the chanter gone from its focus, bound or held; the runner dead. */
  function objSync(): void {
    if (!objSpec || obj.phase === 'over') return;
    if (objSpec.kind === 'ritual') {
      const c = objChanter();
      if (!c || !isAlive(c) || hasCondition(c, 'petrified')) {
        objEnd(`${c?.name ?? 'The chanter'} falls. The chant dies with it.`, 'ended');
        return;
      }
      if (!sameCell(c.pos, objSpec.focus)) {
        objEnd(`${c.name} is pulled from the circle. The ritual fails.`, 'ended');
        return;
      }
      if (obj.phase === 'chant' && (isIncapacitated(c) || chanterBound(c))) endConcentration(c, chanterBound(c) ? 'held fast' : 'incapacitated');
      return;
    }
    if (obj.phase === 'run' && objRunners().length === 0) objEnd(onFoot() ? 'No lookout is left to call for help.' : 'The runner falls. The alarm is stopped.', 'ended');
  }

  /** The chanter's own turn is spent chanting (true), or the chant is begun again if it was broken and the chanter can still chant. */
  function chantTurn(c: Creature): boolean {
    if (!objSpec || objSpec.kind !== 'ritual' || c.id !== objSpec.chanterId || obj.phase === 'over') return false;
    objSync();
    if (objOver()) return false;
    if (obj.phase === 'idle') {
      if (!chanterAble(c)) return false;
      chantBegin(c);
      log(`${c.name} starts the chant again.`);
      emit({ type: 'objective', fx: 'restart', kind: 'ritual', text: `${c.name} starts the chant again.` });
    }
    if (obj.phase !== 'chant' || isIncapacitated(c)) return false;
    emit({ type: 'turnStart', creatureId: c.id });
    log(`${c.name} chants.`);
    turn.movementLeft = 0;
    return true;
  }

  /** The fight opens: the objective is named, and a ritual is already under way. */
  function objectiveOpen(): void {
    if (!objSpec) return;
    if (objSpec.kind === 'ritual') {
      const c = objChanter();
      if (!c || !isAlive(c)) {
        obj.phase = 'over';
        return;
      }
      chantBegin(c);
      log(`${c.name} begins to chant. Stop the chant!`);
      emit({ type: 'objective', fx: 'start', kind: 'ritual', text: 'Stop the chant!', at: { ...objSpec.focus } });
    } else {
      const r = objRunners()[0];
      if (!r) {
        obj.phase = 'over';
        return;
      }
      const line = onFoot() ? 'Lookouts! They run for help!' : `${r.name} runs for the gong!`;
      log(line);
      emit({ type: 'objective', fx: 'start', kind: 'alarm', text: line, at: { ...objSpec.gong } });
    }
  }

  /** The consequence of a finished chant. */
  function ritualLands(c: Creature, spec: Extract<ObjectiveSpec, { kind: 'ritual' }>): void {
    const R = OBJECTIVES.ritual;
    if (spec.consequence === 'heal') {
      log('A dark glow mends the foes!');
      for (const o of all) {
        if (!isAlive(o) || o.faction !== 'enemy' || o.hp >= o.maxHp) continue;
        const amount = Math.min(Math.max(1, Math.round(o.maxHp * R.healShare)), o.maxHp - o.hp);
        o.hp += amount;
        emit({ type: 'heal', targetId: o.id, amount, hpAfter: o.hp });
      }
    } else if (spec.consequence === 'summon') {
      const template = RITUAL_SPIRITS[spec.theme] ?? 'shadow';
      const level = Math.min(R.summon.max, Math.max(R.summon.base, R.summon.base + Math.floor(depth / R.summon.per)));
      const fake: ActionDef = { id: 'ritual_summon', name: 'Ritual', description: 'The ritual calls a spirit.', icon: 'special', cost: 'free', targeting: { kind: 'self' } };
      castSummon(c, fake, `aid:${template}:${level}:0`);
    } else if (lairPending) {
      lairLand(c, lairPending);
      lairPending = undefined;
      emit({ type: 'lairFx', fx: 'show', marks: lairMarks() });
    }
  }

  /** The telegraph of the last round of the chant: a blast marks its cells, the others only warn. */
  function ritualPrime(c: Creature, spec: Extract<ObjectiveSpec, { kind: 'ritual' }>): void {
    if (spec.consequence !== 'blast') {
      log('The chant is almost done!');
      return;
    }
    const B = OBJECTIVES.ritual.blast;
    const heroes = all.filter((o) => isAlive(o) && isFriendlySide(o));
    if (heroes.length === 0) return;
    const cells = new Map<number, GridPos>();
    for (let i = 0; i < B.bursts; i++) {
      const anchor = (heroes[i % heroes.length] as Creature).pos;
      const centre = i < heroes.length || rng.chance(LAIR_ACTIONS.aimChance) ? anchor : (rng.pick(heroes) as Creature).pos;
      for (const p of burstCells(centre, 1, (q) => nav.inBounds(q) && nav.isWalkable(q))) cells.set(p.y * nav.width + p.x, p);
    }
    const element: DamageType = RITUAL_ELEMENT[spec.theme] ?? 'force';
    const action: LairAction = {
      id: 'ritual_blast',
      name: 'Ritual Blast',
      warn: 'The air crackles around you…',
      lands: 'The ritual breaks over you!',
      element,
      area: { shape: 'burst', radius: 1, count: B.bursts },
      save: { ability: 'dex', dc: B.dcBase + Math.floor(depth / B.dcPer), halfOnSave: true },
      damage: { dice: `${B.diceBase + Math.floor(depth / B.dicePer)}d8`, type: element },
    };
    lairPending = { action, bossId: c.id, cells: [...cells.values()] };
    log('The chant is almost done! Marked cells are about to be struck!');
    emit({ type: 'lairFx', fx: 'show', marks: lairMarks(), label: action.warn });
  }

  /** Once a round, on the lair's count: the clock moves on. */
  function objectiveTurn(): void {
    if (!objSpec || obj.phase === 'over') return;
    objSync();
    if (objOver()) return;
    if (objSpec.kind === 'ritual') {
      const c = objChanter() as Creature;
      if (obj.phase !== 'chant' || obj.startedRound >= round) return;
      obj.progress += 1;
      if (obj.progress >= objSpec.rounds) {
        log(`${c.name}'s chant is complete!`);
        ritualLands(c, objSpec);
        objEnd(undefined, 'done');
        return;
      }
      if (obj.progress === objSpec.rounds - 1) {
        ritualPrime(c, objSpec);
        emit({ type: 'objective', fx: 'primed', kind: 'ritual', text: 'The chant is almost done!', at: { ...objSpec.focus } });
      } else {
        log(`The chant grows (${obj.progress}/${objSpec.rounds}).`);
        emit({ type: 'objective', fx: 'tick', kind: 'ritual', text: `${obj.progress}/${objSpec.rounds}` });
      }
      return;
    }
    if (obj.phase === 'ringing' && round >= obj.ringRound + objSpec.delay) {
      const spec = objSpec;
      const came: Creature[] = [];
      spec.joiners.forEach((j, i) => {
        if (!isAlive(j) || byId.has(j.id)) return;
        const home = spec.entries[i] ?? j.pos;
        const free = (p: GridPos): boolean => nav.inBounds(p) && nav.isWalkable(p) && occupiedBy(p) === undefined && !(options.traps && liveTrapAt(options.traps, p));
        let spot: GridPos | undefined;
        for (let r = 0; r <= 4 && !spot; r++) {
          for (let dy = -r; dy <= r && !spot; dy++) for (let dx = -r; dx <= r && !spot; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r && free({ x: home.x + dx, y: home.y + dy })) spot = { x: home.x + dx, y: home.y + dy };
        }
        if (!spot) return;
        j.pos = spot;
        // A joiner from another room may share a name with one already here ("Goblin" and "Goblin"): give it the next free letter.
        if (!j.epithet && all.some((o) => o.name === j.name)) {
          const base = j.name.replace(/ [A-Z]$/, '');
          for (let k = 1; k < 26; k++) {
            const n = `${base} ${String.fromCharCode(65 + k)}`;
            if (!all.some((o) => o.name === n)) {
              j.name = n;
              break;
            }
          }
        }
        all.push(j);
        byId.set(j.id, j);
        order.push(j.id);
        came.push(j);
        emit({ type: 'join', creatureId: j.id, at: { x: spot.x, y: spot.y }, creature: j });
      });
      log(came.length > 0 ? 'Reinforcements burst in at the doors!' : 'The gong echoes, but nobody comes.');
      objEnd(undefined, 'done');
    }
  }

  /** The runner spends its action at the gong. */
  function ringGong(c: Creature): void {
    if (!objSpec || objSpec.kind !== 'alarm' || obj.phase !== 'run') return;
    obj.phase = 'ringing';
    obj.ringRound = round;
    log(onFoot() ? `${c.name} shouts into the next room! Help is coming.` : `${c.name} strikes the gong! Help is coming.`);
    emit({ type: 'objective', fx: 'ring', kind: 'alarm', text: onFoot() ? 'Help!' : 'Alarm!', at: { ...objSpec.gong } });
  }

  // ------------------------------------------------------------------ escapes (src/rules/escape.ts)

  /** This creature may leave the fight alive: it is the one the game named, and it is a foe. */
  function canEscape(c: Creature): boolean {
    return ESCAPES.enabled && options.escape !== undefined && options.escape.id === c.id && c.faction === 'enemy' && !c.away && !c.dead;
  }

  /** The creature leaves the fight alive. It is out of the initiative like the fallen; the game layer sets it down elsewhere once the fight is over. */
  function escapeFight(c: Creature, kind: 'door' | 'mist'): void {
    c.away = true;
    endConcentration(c, 'left');
    dismissSummonsOf(c.id, 'summoner');
    emit({ type: 'escape', creatureId: c.id, kind, at: { x: c.pos.x, y: c.pos.y } });
    log(kind === 'mist' ? `${c.name} turns to mist and flees!` : `${c.name} steps through a door in the air and is gone!`);
  }

  /** A hero-side creature next to the ritual's focus may knock it over (Strength or Dexterity check). */
  function canTopple(c: Creature): boolean {
    return objSpec?.kind === 'ritual' && obj.phase !== 'over' && isFriendlySide(c) && chebyshev(c.pos, objSpec.focus) <= 1;
  }

  /** The runner may ring the gong from a cell next to it (or on it). */
  function canRing(c: Creature): boolean {
    // The runner must start its turn at the gong: the turn it arrives is spent arriving.
    return objSpec?.kind === 'alarm' && obj.phase === 'run' && (objSpec.lookouts ?? [objSpec.runnerId]).includes(c.id) && ringOk && chebyshev(c.pos, objSpec.gong) <= 1;
  }

  function toppleFocus(c: Creature): void {
    if (!objSpec || objSpec.kind !== 'ritual' || obj.phase === 'over') return;
    const d20 = rng.die(20);
    const ability: Ability = abilityMod(c.abilities.str) >= abilityMod(c.abilities.dex) ? 'str' : 'dex';
    const bonus = abilityMod(c.abilities[ability]);
    const dc = OBJECTIVES.ritual.toppleDc;
    const success = d20 + bonus >= dc;
    emit({ type: 'saveRoll', creatureId: c.id, ability, d20, bonus, total: d20 + bonus, dc, success });
    if (success) objEnd(`${c.name} knocks over the focus! The ritual fails.`, 'ended');
    else log(`${c.name} struggles with the focus.`);
  }

  /** An end the objective itself calls (neither kind so far ends the fight on its own; a later one may: an early win, or a loss). */
  function objEnding(): Faction | undefined {
    return undefined;
  }

  /** A cell a hero-side creature should not end a move on: marked for the next lair turn, or ground that bites. */
  function lairThreatAt(c: Creature, p: GridPos): boolean {
    if (c.faction === 'enemy' || lairSlot === undefined) return false;
    if (lairPending && lairActionThreatens(lairPending.action) && lairPending.cells.some((q) => sameCell(q, p))) return true;
    return lairGround.some((g) => g.until >= round && lairActionThreatens(g.action) && g.cells.some((q) => sameCell(q, p)));
  }

  /** The start of a round: vents due to erupt now do, then the vents that erupt at the start of the next round glow. */
  /**
   * HOUSE RULE (no stalled fights): a hero who stays hidden for `HUNT_NOISE_ROUNDS` rounds in a row gives itself away by the
   * noise of the fight (a loose stone, a breath): every searching enemy learns its cell, and walks there.
   */
  let hiddenRounds = 0;
  function huntNoise(): void {
    if (lost.size === 0) {
      hiddenRounds = 0;
      return;
    }
    if (++hiddenRounds < HUNT_NOISE_ROUNDS) return;
    hiddenRounds = 0;
    const hero = heroOf();
    if (!hero || !isAlive(hero)) return;
    for (const id of [...lost.keys()]) lost.set(id, { x: hero.pos.x, y: hero.pos.y });
  }

  function hazardRound(): void {
    huntNoise();
    objectRound();
    if (!hz) return;
    hz.inCombat = true;
    hz.round = round;
    for (const v of hz.erupting(round)) eruptVent(v);
    if (hz.vents().length > 0) emit({ type: 'hazardFx', fx: 'ventPrime', ids: hz.primed().map((v) => v.id) });
    lairRound();
  }

  /** A cracked tile gives way: it is a chasm from now on, and whoever stands on it falls (the chasm's 2d6 per depth, up to 20d6). */
  function collapseTile(at: GridPos, source?: Creature, origin?: GridPos): void {
    if (!hz) return;
    const h = hz.breakAt(at);
    if (!h) return;
    hz.stats.collapses += 1;
    emit({ type: 'hazardFx', fx: 'collapse', ids: [h.id], at: { x: at.x, y: at.y } });
    log('The cracked floor gives way!');
    for (const o of all) {
      if (!isAlive(o) || !sameCell(o.pos, at)) continue;
      hz.stats.collapseFalls += 1;
      enterHazard(o, source !== o ? source : undefined, nav.hazardAt(at) === 'lava' ? 'lava' : 'fall', at, origin ?? at);
    }
  }

  /** Thin ice breaks under a creature: it is in freezing water, Restrained until it climbs out, and the cell is open water. */
  function breakIce(c: Creature, at: GridPos): void {
    if (!hz) return;
    const h = hz.breakAt(at);
    if (!h) return;
    hz.stats.iceBreaks += 1;
    emit({ type: 'hazardFx', fx: 'iceBreak', ids: [h.id], at: { x: at.x, y: at.y }, creatureId: c.id });
    log(`${c.name} crashes through the ${h.label} into freezing water!`);
    if (immuneTo(c, 'restrained')) return;
    const cond = makeCondition('restrained', null, 'thin_ice');
    cond.escapeDc = iceEscapeDc(depth);
    c.conditions = c.conditions.filter((x) => x.condition !== 'restrained' || x.rounds !== null);
    c.conditions.push(cond);
    emit({ type: 'conditionAdded', creatureId: c.id, condition: 'restrained' });
    icy.set(c.id, { x: at.x, y: at.y });
  }

  /** Once a turn for each creature and slime cell (the key is the creature and the turn). */
  const slimeKey = new Map<string, string>();

  /**
   * Green slime (HOUSE RULE, src/core/hazards.ts): a creature that steps onto a slime cell, is shoved onto it or starts its turn in it makes
   * a Dexterity save or takes acid damage (half on a save). Fliers, hoverers, oozes and creatures immune to acid are not touched.
   */
  function slimeHit(c: Creature, at: GridPos): void {
    if (!hz || !isAlive(c) || airborne(c) || slimeProof(c)) return;
    const h = hz.slimeAt(at);
    if (!h) return;
    if (slimeKey.get(`${c.id}|${h.id}`) === turnKey()) return;
    slimeKey.set(`${c.id}|${h.id}`, turnKey());
    const raw = rollDice(rng, `${slimeDice(depth)}d10`).total;
    const saved = rollSave(c, 'dex', slimeDc(depth), undefined, { origin: h.pos });
    const dmg = trapIO.areaDamage ? trapIO.areaDamage(c, raw, saved, true) : saved ? Math.floor(raw / 2) : raw;
    hz.stats.slimeHits += 1;
    log(`${c.name} is burned by the ${h.label}.`);
    if (dmg > 0 || !saved) dealDamage(c, dmg, 'acid', undefined, false);
  }

  /** A creature ends a move (or is forced) onto a cell: a Large or bigger one, or a shoved one, collapses a cracked tile; any weight breaks thin ice. */
  function settleOnFragile(c: Creature, shoved: boolean, source?: Creature, origin?: GridPos): void {
    if (!hz || !isAlive(c) || airborne(c)) return;
    slimeHit(c, c.pos);
    if (!isAlive(c)) return;
    const kind = hz.fragileAt(c.pos);
    if (kind === 'crack') {
      const t = HAZARD_TUNING.crack;
      if ((t.largeTriggers && (SIZE_RANK[c.size] ?? 2) >= 3) || (t.shoveTriggers && shoved)) collapseTile(c.pos, source, origin);
    } else if (kind === 'thinIce') {
      breakIce(c, c.pos);
    }
  }

  /**
   * A cell a creature would rather not end a move on: thin ice, a cracked tile under a Large or bigger creature (for the hero's side
   * only the ones it has noticed; monsters know their lair), and the zone of a vent that is glowing (unless the vent's element cannot hurt it).
   */
  function unsafeToEnd(c: Creature, p: GridPos): boolean {
    if (lairThreatAt(c, p)) return true;
    if (!hz) return false;
    if (!slimeProof(c) && hz.slimeAt(p)) return true;
    if (!airborne(c)) {
      const fr = hz.fragileAt(p);
      const h = fr ? hz.at(p) : undefined;
      if (h && (c.faction === 'enemy' || hz.spotted.has(h.id))) {
        if (fr === 'thinIce') return true;
        if (fr === 'crack' && (SIZE_RANK[c.size] ?? 2) >= 3) return true;
      }
    }
    const lt = hz.lair?.threatAt(p, round);
    if (lt !== undefined && !c.immunities.includes(lt)) return true;
    const th = hz.threatAt(p);
    return th !== undefined && !c.immunities.includes(th.element === 'cold' ? 'cold' : 'fire');
  }

  /** Thunder shakes a cracked tile loose: the tiles in these cells collapse (after the damage). */
  function thunderOn(cells: GridPos[], source?: Creature): void {
    if (!hz || !HAZARD_TUNING.crack.thunderTriggers) return;
    for (const p of cells) if (hz.fragileAt(p) === 'crack') collapseTile(p, source);
  }

  /** A creature climbs out of the broken ice onto the nearest solid cell. */
  function climbIce(c: Creature): void {
    const at = icy.get(c.id);
    if (!at || !hz) return;
    icy.delete(c.id);
    const out = climbOutCell(nav, (p) => occupiedBy(p, c.id) !== undefined, at, at, (p) => hz.fragileAt(p) !== null);
    if (!out) return;
    hz.stats.climbOuts += 1;
    c.pos = { x: out.x, y: out.y };
    emit({ type: 'move', creatureId: c.id, path: [{ x: out.x, y: out.y }] });
    log(`${c.name} hauls itself out of the water.`);
  }

  /** Start of the turn in freezing water: cold damage (resistance halves it). Out of the water (no longer held) it stops. */
  function iceChill(c: Creature): void {
    if (!icy.has(c.id)) return;
    if (!isAlive(c) || !hasCondition(c, 'restrained')) {
      icy.delete(c.id);
      return;
    }
    const amount = rollDice(rng, `${iceColdDice(depth)}d6`).total;
    log(`${c.name} is numbed by the freezing water.`);
    dealDamage(c, amount, 'cold', undefined, false);
  }

  function rollD20(mode: RollMode, roller?: Creature): { d20: number; dice: number[] } {
    const a = rng.die(20);
    let r: { d20: number; dice: number[] };
    if (mode === 'normal') r = { d20: a, dice: [a] };
    else {
      const b = rng.die(20);
      r = { d20: mode === 'advantage' ? Math.max(a, b) : Math.min(a, b), dice: [a, b] };
    }
    // Halfling Luck: a 1 on the d20 of a D20 Test is rerolled and the new roll is used.
    if (r.d20 === 1 && roller && hasFlag(roller, 'luck')) {
      const again = rng.die(20);
      feature(roller, 'luck', 'Luck');
      log(`${roller.name}'s Luck rerolls a 1 (now ${again}).`);
      return { d20: again, dice: [...r.dice, again] };
    }
    return r;
  }

  function hostileAdjacent(c: Creature): boolean {
    return all.some((o) => isAlive(o) && areHostile(c, o) && !isIncapacitated(o) && chebyshev(c.pos, o.pos) <= 1);
  }

  function packTacticsActive(att: Creature, tgt: Creature): boolean {
    if (!att.traits.includes('packTactics')) return false;
    return all.some(
      (o) =>
        o !== att &&
        isAlive(o) &&
        areAllies(o, att) &&
        !isIncapacitated(o) &&
        chebyshev(o.pos, tgt.pos) <= 1,
    );
  }

  /**
   * HOUSE RULE (Arrow of Slaying, src/rules/arrows.ts): the pack's arrow for this target, when `a` is a longbow or shortbow shot at a
   * boss (an elite when there is no boss among the foes) of the arrow's creature type. The pool is `item:arrow_of_slaying_<type>`.
   */
  function slayingArrow(att: Creature, a: ActionDef, tgt: Creature): { pool: ResourcePool } | undefined {
    if (!a.id.startsWith('atk_') || !isRangedAttack(a)) return undefined;
    const weapon = getItem(a.id.slice('atk_'.length));
    const kind = weapon?.baseId ?? weapon?.id;
    if (kind !== 'longbow' && kind !== 'shortbow') return undefined;
    const type = MONSTERS.find((m) => m.id === tgt.defId)?.type;
    const pool = type ? att.resources[`item:arrow_of_slaying_${type}`] : undefined;
    if (!pool || pool.current <= 0) return undefined;
    const role = roleOf(tgt);
    const bossHere = all.some((o) => isAlive(o) && areHostile(att, o) && roleOf(o) === 'boss');
    if (role !== 'boss' && !(role === 'elite' && !bossHere)) return undefined;
    return { pool };
  }

  /** Defender: how much of the weapon's bonus is moved to Armor Class now (set at the start of the wielder's turn), for an attack with it. */
  const defenderGuard = (att: Creature, a: ActionDef): number => (a.effects?.some((e) => e.startsWith('defender:')) ? (att.resources['_defenderGuard']?.current ?? 0) : 0);

  const isOathbowShot = (a: ActionDef): boolean => a.effects?.some((e) => e.startsWith('sworn:')) === true;

  /**
   * Oathbow, simplified: the first creature the bow hits in a fight becomes the sworn enemy, a boss or elite first when one
   * stands among the foes (so a minion hit while a boss lives is not chosen). Returns whether `tgt` is the sworn enemy now.
   */
  function swearEnemy(att: Creature, tgt: Creature): boolean {
    const have = sworn.get(att.id);
    if (have !== undefined) return have === tgt.id;
    const big = (o: Creature): boolean => roleOf(o) === 'boss' || roleOf(o) === 'elite';
    if (all.some((o) => isAlive(o) && areHostile(att, o) && big(o)) && !big(tgt)) return false;
    sworn.set(att.id, tgt.id);
    log(`Sworn enemy: ${tgt.name}.`);
    return true;
  }

  function attackSetup(att: Creature, tgt: Creature, a: ActionDef): AttackSetup {
    const t = a.targeting;
    const melee = t.kind === 'creature' && t.melee;
    const d = chebyshev(att.pos, tgt.pos);
    // Dust of Appearance: a revealed creature gets nothing from being invisible, as attacker or as target.
    const unveiled = (x: Creature): Creature => (isRevealed(x) && hasCondition(x, 'invisible') ? { ...x, conditions: x.conditions.filter((k) => k.condition !== 'invisible') } : x);
    const cm = attackModeFromConditions(unveiled(att), unveiled(tgt), d <= 1);
    let adv = cm.adv;
    let dis = cm.dis;
    let bonus = a.attack?.bonus ?? 0;
    // Bestow Curse: a cursed creature has disadvantage on attack rolls against its caster.
    const curse = cursed.get(att.id);
    if (curse && curse.by === tgt.id && round <= curse.until) dis = true;
    // Deadeye (feat): ranged weapon attacks ignore cover, long range and nearby foes.
    const deadeye = t.kind === 'creature' && !melee && hasFlag(att, 'deadeye') && isWeaponAttack(a);
    if (t.kind === 'creature' && !melee) {
      // HOUSE RULE (Warlock, Point-Blank Pact): a spell attack is not at disadvantage for a hostile creature next to the caster.
      const pointBlank = hasFlag(att, 'pointBlank') && isSpellAction(a);
      if (hostileAdjacent(att) && !deadeye && !pointBlank) dis = true;
      if (t.longRange !== undefined && d > t.range && !deadeye && !(isOathbowShot(a) && sworn.get(att.id) === tgt.id)) dis = true;
      bonus += elevationAttackBonus(nav, att.pos, tgt.pos);
    }
    // Oathbow: advantage with the bow against the sworn enemy; disadvantage with every other weapon while the sworn enemy lives.
    const swornId = sworn.get(att.id);
    if (swornId !== undefined) {
      if (isOathbowShot(a)) {
        if (swornId === tgt.id) adv = true;
      } else if (isWeaponAttack(a) && isAlive(byId.get(swornId) as Creature)) dis = true;
    }
    if (packTacticsActive(att, tgt)) adv = true;
    // The blessing of Castor and Pollux.
    if (melee && !isObject(tgt) && flankHelps(att, tgt, all)) bonus += TERRAIN_TUNING.flankBonus;
    if (vexed.get(att.id)?.targetId === tgt.id) adv = true;
    // Reckless Attack: advantage on its own melee weapon attacks, and attacks against it have advantage, until its next turn.
    if (recklessOn.has(att.id) && melee && isWeaponLike(a)) adv = true;
    if (recklessOn.has(tgt.id)) adv = true;
    // Sacred Weapon (Paladin, Channel Divinity): the Charisma bonus on melee weapon attack rolls for the rest of the fight.
    if (melee && att.resources['_sacredWeapon'] && isWeaponAttack(a)) bonus += att.resources['_sacredWeapon'].current;
    // Defender: the part of the bonus moved to Armor Class no longer counts on the attack roll.
    bonus -= defenderGuard(att, a);
    // Greater Invisibility: the unseen attacker has advantage.
    if (hasFlag(att, 'attackAdv') && !isRevealed(att)) adv = true;
    if (studied.get(att.id)?.targetId === tgt.id) adv = true;
    if (blinkAdv.has(att.id)) adv = true;
    if (opener.has(att.id)) adv = true;
    if (ambushTurn && att.id === 'player' && (AMBUSH.advantage === 'all' || (AMBUSH.advantage === 'first' && !ambushStruck))) adv = true;
    // Vanish: the hero strikes from hiding at an enemy that lost track of it (the first attack only: rollAttack reveals the hero).
    if (att.id === 'player' && lost.has(tgt.id)) adv = true;
    if (sapped.has(att.id)) dis = true;
    if (guided.has(tgt.id)) adv = true;
    // Multiattack Defense (Ranger 7): after one hit on the wearer this turn, that attacker's other attacks against it have disadvantage.
    if (multiDef.get(`${att.id}>${tgt.id}`) === turnKey()) dis = true;
    // Precise Hunter (Ranger 17): advantage against the creature marked by Hunter's Mark.
    if (hasFlag(att, 'preciseHunter')) {
      const m = marks.get(att.id);
      if (m && !m.dead && m.targetId === tgt.id) adv = true;
    }
    // Elusive (Blink Dog 18): no attack roll has advantage against it while it can act.
    if (hasFlag(tgt, 'elusive') && !isIncapacitated(tgt)) adv = false;
    // SRD Heavy property: disadvantage when the hero lacks the Strength (melee) or Dexterity (ranged) for the weapon.
    if (a.effects?.includes('heavyDisadvantage')) dis = true;
    // Improved and Superior Critical cover weapon attacks, not spell attacks.
    const spellOnly = isSpellAction(a) && !a.effects?.includes('weaponAttack');
    let critMin = spellOnly ? 20 : hasFlag(att, 'crit18') ? 18 : hasFlag(att, 'crit19') ? 19 : 20;
    // Item passive critRange on the weapon (a Vicious or Keen weapon): crits on `from` or higher.
    const cr = a.effects?.find((e) => e.startsWith('crit:'));
    if (cr) critMin = Math.min(critMin, parseInt(cr.slice(5), 10));
    // Brand (Bound Blade Warlock, HOUSE RULE): a weapon attack against the Branded creature is a critical hit on a 19 or 20.
    if (!spellOnly && brandOn(att, tgt)) critMin = Math.min(critMin, BLADE_TUNING.critFrom);
    // Cloak of Displacement: attack rolls against the wearer have disadvantage until it is hit.
    if (displaced.has(tgt.id) && !isIncapacitated(tgt)) dis = true;
    // Potions of Blur and of Protection: attack rolls against the drinker have disadvantage (for Protection, by the warded creature types).
    if (hasFlag(tgt, 'blur') && !isIncapacitated(tgt) && !(hasFlag(tgt, 'unseen') && isRevealed(tgt))) dis = true;
    const attType = MONSTERS.find((m) => m.id === att.defId)?.type;
    if (attType && hasFlag(tgt, `ward_${attType}`)) dis = true;
    // Spellguard Shield: spell attack rolls against the bearer have disadvantage.
    if (hasFlag(tgt, 'spellWard') && isMagical(a) && !a.effects?.includes('weaponAttack')) dis = true;
    // SRD cover: +2 (half) or +5 (three-quarters) to the target's AC against ranged and reach attacks; another creature
    // standing between the two gives half cover. Adjacent targets have none.
    // Oathbow: the sworn enemy gets no benefit from half or three-quarters cover against the bow.
    let cover = t.kind === 'creature' && !deadeye && !(isOathbowShot(a) && swornId === tgt.id) ? coverBonusFor(nav, all, att.pos, tgt.pos) : 0;
    // HOUSE RULE (Kobold Scalewarden, Shield Wall): a creature next to a living ally with the trait has half cover against an attacker farther than one cell away.
    if (t.kind === 'creature' && !deadeye && cover < TERRAIN_TUNING.coverHalf && chebyshev(att.pos, tgt.pos) > 1 && all.some((o) => o !== tgt && isAlive(o) && o.traits.includes('shieldWall') && areAllies(o, tgt) && chebyshev(o.pos, tgt.pos) <= 1)) cover = TERRAIN_TUNING.coverHalf;
    return { bonus, mode: mergeMode(adv, dis), critMin, cover };
  }

  /** Equiprobable outcomes of the Bless/Bane dice on a creature's d20 tests ([0] without either). */
  function modOutcomes(c: Creature): number[] {
    const m = rollMods.get(c.id);
    let outs = [0];
    if (m?.bless) outs = outs.flatMap((o) => [1, 2, 3, 4].map((k) => o + k));
    if (m?.bane) outs = outs.flatMap((o) => [1, 2, 3, 4].map((k) => o - k));
    return outs;
  }

  function rollMod(c: Creature): number {
    const m = rollMods.get(c.id);
    let t = 0;
    if (m?.bless) t += rng.die(4);
    if (m?.bane) t -= rng.die(4);
    return t;
  }

  const canInspire = (c: Creature): boolean => (c.resources['inspiration']?.current ?? 0) > 0;

  function classify(d20: number, bonus: number, ac: number, critMin: number): AttackOutcome {
    if (d20 === 1) return 'fumble';
    if (d20 >= critMin) return 'crit';
    return d20 + bonus >= ac ? 'hit' : 'miss';
  }

  const isRangedAttack = (a: ActionDef): boolean => !!a.attack && a.targeting.kind === 'creature' && !a.targeting.melee;

  /**
   * Shields that draw ranged attacks: an ally of the target standing close enough, with such a shield, becomes the target.
   * The Arrow-Catching Shield does it as a reaction (HOUSE RULE: taken automatically, unless its bearer is below a third of
   * its hit points); the Shield of Missile Attraction's curse always does, for ranged weapon attacks only.
   */
  function interceptor(att: Creature, tgt: Creature, a: ActionDef): Creature | undefined {
    if (!isRangedAttack(a)) return undefined;
    return all.find((o) => {
      const reach = o.resources['_intercept']?.current;
      if (reach === undefined || o === tgt || o === att || !isAlive(o) || isIncapacitated(o) || hasCondition(o, 'slowed')) return false;
      if (isFriendlySide(o) !== isFriendlySide(tgt) || chebyshev(o.pos, tgt.pos) > reach) return false;
      if (hasFlag(o, 'interceptWeaponOnly') && isMagical(a)) return false;
      if (hasFlag(o, 'interceptFree')) return true;
      return !noReaction(o) && o.hp * 3 >= o.maxHp;
    });
  }

  function rollAttack(att: Creature, tgt: Creature, a: ActionDef, reaction: boolean, name: string): AttackOutcome {
    const s = attackSetup(att, tgt, a);
    lastAttackMode = s.mode;
    // Fleetfoot (feat): a creature attacked this turn cannot make opportunity attacks against the attacker until the turn ends.
    if (!reaction && att.id === turn.creatureId && hasFlag(att, 'fleetfoot')) {
      const set = fleetAttacked.get(att.id) ?? new Set<string>();
      set.add(tgt.id);
      fleetAttacked.set(att.id, set);
    }
    // Blade Ward: attack rolls against the warded creature subtract 1d4.
    const bonus = s.bonus + rollMod(att) - (hasFlag(tgt, 'bladeWard') ? rng.die(4) : 0);
    // Arrow-Catching Shield: extra Armor Class against ranged attack rolls.
    const ac = tgt.ac + s.cover + (isRangedAttack(a) ? (tgt.resources['_rangedAc']?.current ?? 0) : 0);
    let r = rollD20(s.mode, att);
    let outcome = classify(r.d20, bonus, ac, s.critMin);
    if (vexed.get(att.id)?.targetId === tgt.id) vexed.delete(att.id);
    if (studied.get(att.id)?.targetId === tgt.id) studied.delete(att.id);
    blinkAdv.delete(att.id);
    if (ambushTurn && att.id === 'player') ambushStruck = true;
    if (opener.has(att.id)) {
      log(`${att.name} strikes from the shadows!`);
      revealOpener(att);
    }
    guided.delete(tgt.id);
    sapped.delete(att.id);
    // Warding Flare (Cleric, Dawnfire Domain): a flare of light imposes disadvantage on an attack that would hit the cleric (a reaction, taken automatically
    // against a foe within 30 ft). Smart: it works on any hit it can turn (advantage cancels to a normal roll; an attack already at disadvantage is left alone),
    // and before level 6 (no short-rest refresh) the last use is kept for crits and big foes. HOUSE RULE: Improved Warding Flare temp HP are 2d6 + WIS + level.
    const flare = tgt.resources['wardingFlare'];
    if (
      (outcome === 'hit' || outcome === 'crit') && flare && flare.current > 0 && s.mode !== 'disadvantage' && !noReaction(tgt) && areHostile(att, tgt) && chebyshev(att.pos, tgt.pos) <= 6 &&
      (flare.current > 1 || hasFlag(tgt, 'improvedFlare') || outcome === 'crit' || roleOf(att) === 'boss' || roleOf(att) === 'elite')
    ) {
      flare.current -= 1;
      const second = rollD20('normal', att);
      r = s.mode === 'advantage' ? second : second.d20 < r.d20 ? second : r;
      outcome = classify(r.d20, bonus, ac, s.critMin);
      feature(tgt, 'wardingFlare', 'Warding Flare', { targetId: att.id });
      log(`${tgt.name}'s Warding Flare dazzles ${att.name}.`);
      // Improved Warding Flare (level 6): temporary hit points too.
      if (hasFlag(tgt, 'improvedFlare')) tgt.tempHp = Math.max(tgt.tempHp, rollDice(rng, '2d6').total + Math.max(0, abilityMod(tgt.abilities.wis)) + (tgt.level ?? 0));
    }
    if ((outcome === 'miss' || outcome === 'fumble') && canInspire(att)) {
      (att.resources['inspiration'] as { current: number }).current -= 1;
      log(`${att.name} spends Heroic Inspiration to reroll (was ${r.d20}).`);
      r = rollD20(s.mode, att);
      outcome = classify(r.d20, bonus, ac, s.critMin);
    }
    // Luck Blade: once a long rest, a missed attack against a boss or elite is rerolled (the second roll is used).
    const luck = att.resources['charge:bladeLuck'];
    if ((outcome === 'miss' || outcome === 'fumble') && luck && luck.current > 0 && (roleOf(tgt) === 'boss' || roleOf(tgt) === 'elite')) {
      luck.current -= 1;
      feature(att, 'bladeLuck', 'Luck Blade', { targetId: tgt.id });
      log(`${att.name}'s Luck Blade rerolls the attack (was ${r.d20}).`);
      r = rollD20('normal', att);
      outcome = classify(r.d20, bonus, ac, s.critMin);
    }
    // Boon of Combat Prowess, Peerless Aim: once per turn, a miss becomes a hit.
    if ((outcome === 'miss' || outcome === 'fumble') && hasFlag(att, 'combatProwess') && peerlessUsed.get(att.id) !== turnKey()) {
      peerlessUsed.set(att.id, turnKey());
      outcome = 'hit';
      feature(att, 'peerlessAim', 'Peerless Aim', { targetId: tgt.id });
      log(`${att.name}'s Peerless Aim turns the miss into a hit.`);
    }
    if (
      outcome === 'hit' &&
      chebyshev(att.pos, tgt.pos) <= 1 &&
      (hasCondition(tgt, 'paralyzed') || hasCondition(tgt, 'unconscious'))
    ) {
      outcome = 'crit';
    }
    // Critical-hit immunity (Adamantine Armor): a critical hit against the wearer is an ordinary hit.
    if (outcome === 'crit' && hasFlag(tgt, 'critImmunity')) outcome = 'hit';
    if ((outcome === 'hit' || outcome === 'crit') && displaced.has(tgt.id)) displaced.delete(tgt.id);
    // Bardic Inspiration: a failed attack roll adds the die the creature was given (spent either way).
    const gift = inspired.get(att.id);
    if (gift && (outcome === 'miss' || outcome === 'fumble') && r.d20 !== 1) {
      inspired.delete(att.id);
      const die = rollDice(rng, gift).total;
      feature(att, 'inspired', 'Inspired', { targetId: att.id, amount: die });
      if (r.d20 + bonus + die >= ac) {
        outcome = 'hit';
        log(`${att.name}'s inspiration (+${die}) turns the miss into a hit.`);
      }
    }
    // Cutting Words: a creature that can see the attacker, within 60 ft, takes its reaction to subtract a die from a hit that is close.
    if (outcome === 'hit') {
      const cutter = all.find((o) => o !== att && (o.resources['_cutting']?.current ?? 0) > 0 && isAlive(o) && !isIncapacitated(o) && !noReaction(o) && areHostile(o, att) && chebyshev(o.pos, att.pos) <= 12 && nav.hasLineOfSight(o.pos, att.pos));
      const margin = r.d20 + bonus - ac;
      if (cutter && margin < parseInt((cutter.resources['_cutting'] as { name: string }).name.slice(1), 10)) {
        const pool = cutter.resources['_cutting'] as { name: string; current: number };
        pool.current -= 1;
        reactionUsed.add(cutter.id);
        const cut = rollDice(rng, `1${pool.name}`).total;
        feature(cutter, 'cuttingWords', 'Cutting Words', { targetId: att.id, amount: cut });
        if (margin - cut < 0) {
          outcome = 'miss';
          log(`${cutter.name}'s Cutting Words spoil ${att.name}'s attack (-${cut}).`);
        } else log(`${cutter.name}'s Cutting Words sting ${att.name} (-${cut}), but the attack still lands.`);
      }
    }
    // Mirror Image: on a hit, each duplicate left rolls a d6; on a 3 or higher one of them takes the hit and is destroyed.
    const images = tgt.resources['_mirror'];
    if ((outcome === 'hit' || outcome === 'crit') && images && images.current > 0) {
      let fooled = false;
      for (let i = 0; i < images.current; i++) if (rng.die(6) >= 3) fooled = true;
      if (fooled) {
        images.current -= 1;
        outcome = 'miss';
        feature(tgt, 'mirrorImage', images.current > 0 ? 'A duplicate is destroyed' : 'The last duplicate is destroyed', { amount: images.current });
        log(`${att.name} strikes one of ${tgt.name}'s duplicates (${images.current} left).`);
      }
    }
    // Armour of Curses (Bound Blade Warlock 10, HOUSE RULE): reaction, when the Branded foe hits the Warlock roll a d6; on the set number or higher the hit is a miss.
    const curses = tgt.resources[CURSES_POOL];
    if ((outcome === 'hit' || outcome === 'crit') && curses && curses.current > 0 && brandOn(tgt, att) && isAlive(tgt) && !isIncapacitated(tgt) && !noReaction(tgt)) {
      curses.current -= 1;
      reactionUsed.add(tgt.id);
      const d = rng.die(6);
      if (d >= BLADE_TUNING.cursesOn) {
        outcome = 'miss';
        feature(tgt, 'armourOfCurses', 'Armour of Curses', { targetId: att.id, amount: d });
        log(`${tgt.name}'s Armour of Curses turns ${att.name}'s blow (d6: ${d}).`);
      } else log(`${tgt.name}'s Armour of Curses fails (d6: ${d}).`);
    }
    // HOUSE RULE: Shield is cast automatically as a reaction when its +5 AC would turn a hit into a miss.
    if (outcome === 'hit' && shieldReady(tgt) && r.d20 + bonus < ac + 5) {
      castShield(tgt);
      outcome = classify(r.d20, bonus, tgt.ac + s.cover, s.critMin);
    }
    // Vanish: an attack gives the hero away. Ghost (feat): a miss from hiding does not.
    if (att.id === 'player' && !(hasFlag(att, 'ghost') && (outcome === 'miss' || outcome === 'fumble'))) revealHero(att);
    lastAttackOutcome = outcome;
    lastAttackD20 = r.d20;
    emit({
      type: 'attackRoll',
      attackerId: att.id,
      targetId: tgt.id,
      actionName: name,
      d20: r.d20,
      dice: r.dice,
      mode: s.mode,
      bonus,
      total: r.d20 + bonus,
      targetAc: tgt.ac + s.cover,
      outcome,
      reaction,
    });
    return outcome;
  }

  /**
   * Whether `o` (a hero) covers `c` with its aura: the hero itself, its companion at any distance (HOUSE RULE: the companion is always in
   * the aura), any other friend within 10 ft (30 ft with Aura Expansion).
   */
  const inAura = (o: Creature, c: Creature): boolean => o.id === c.id || (o.id === 'player' && c.id === 'companion') || chebyshev(o.pos, c.pos) <= (hasFlag(o, 'auraWide') ? 6 : 2);
  /** Paladin auras (Protection, Devotion, Courage): the holder and friends it covers (see `inAura`), while the holder can act. */
  function auraHolders(c: Creature, flag: string): Creature[] {
    return all.filter((o) => isAlive(o) && !isIncapacitated(o) && areAllies(o, c) && o.resources[flag] !== undefined && inAura(o, c));
  }
  /** Aura of Protection: the Charisma bonus (minimum +1) to every saving throw. */
  const auraSaveBonus = (c: Creature): number => auraHolders(c, '_auraProtection').reduce((m, o) => Math.max(m, o.resources['_auraProtection']?.current ?? 0), 0);
  /** Immune to a condition by its own list or by an aura (Aura of Devotion: Charmed; Aura of Courage: Frightened). */
  function immuneTo(c: Creature, cond: Condition, source?: Creature): boolean {
    if (c.conditionImmunities.includes(cond)) return true;
    // Protection from Evil and Good: cannot be Charmed or Frightened by a creature of a warded type.
    if ((cond === 'charmed' || cond === 'frightened') && source && wardsAgainst(c, source)) return true;
    const flag = cond === 'charmed' ? '_auraDevotion' : cond === 'frightened' ? '_auraCourage' : undefined;
    return flag !== undefined && auraHolders(c, flag).length > 0;
  }

  /** Protection from Evil and Good (or the potion): `c` is warded against creatures of `src`'s type. */
  function wardsAgainst(c: Creature, src: Creature): boolean {
    const type = MONSTERS.find((m) => m.id === src.defId)?.type;
    return type !== undefined && hasFlag(c, `ward_${type}`);
  }

  function saveBonus(c: Creature, ability: Ability): number {
    // Item passives (Ring of Protection, Cloak of Protection...) add to every saving throw.
    return abilityMod(c.abilities[ability]) + (c.saveProficiencies.includes(ability) ? c.proficiencyBonus : 0) + (c.resources['_saveBonus']?.current ?? 0) + auraSaveBonus(c);
  }

  /** A friendly Sphinx of Wonder with a Burst of Ingenuity left, close enough (30 ft) to help `c`. */
  function burstHelper(c: Creature): { helper: Creature; bonus: number } | undefined {
    if (!isFriendlySide(c)) return undefined;
    for (const o of all) {
      const pool = o.resources['burstOfIngenuity'];
      if (!pool || pool.current <= 0 || !isAlive(o) || isIncapacitated(o) || noReaction(o) || !isFriendlySide(o)) continue;
      if (chebyshev(o.pos, c.pos) > 6) continue;
      return { helper: o, bonus: hasFlag(o, 'burstGreater') ? 4 : 2 };
    }
    return undefined;
  }

  /**
   * One saving throw. `opts.magical`: the effect is a spell or magical, so Magic Resistance gives advantage.
   * `opts.heavy`: the extra damage a failure costs, for Indomitable's HOUSE RULE automation.
   * Reactions that rescue a failed save, in order: a Sphinx's Burst of Ingenuity (+2, only if that makes it succeed),
   * then the Fighter's Indomitable (reroll with a bonus equal to the level, only against an effect that would take
   * the turn away or deal heavy damage).
   */
  function rollSave(c: Creature, ability: Ability, dc: number, applies?: Condition, opts: { magical?: boolean; heavy?: number; origin?: GridPos; forceDis?: boolean; forceAdv?: boolean; vs?: Creature } = {}): boolean {
    // SRD cover: +2 / +5 to Dexterity saves against an effect with a point of origin on the other side of the cover.
    const cover = ability === 'dex' && opts.origin ? coverBonusFor(nav, all, opts.origin, c.pos) : 0;
    // An object has no saving throws: an area simply damages it.
    if (c.faction === 'object') return false;
    const bonus = saveBonus(c, ability) + cover + (autoFailsSave(c, ability) ? 0 : rollMod(c));
    if (autoFailsSave(c, ability)) {
      emit({ type: 'saveRoll', creatureId: c.id, ability, d20: 0, bonus, total: 0, dc, success: false });
      return false;
    }
    let mode = saveMode(c, ability, applies);
    if (opts.magical && hasFlag(c, 'magicResistance')) mode = mode === 'disadvantage' ? 'normal' : 'advantage';
    // Holy Avenger: the wielder and its friends in the emanation have advantage on saves against spells and magical effects.
    if (opts.magical && mode !== 'advantage' && auraHolders(c, '_holyAura').length > 0) mode = mode === 'disadvantage' ? 'normal' : 'advantage';
    // Protection from Evil and Good: advantage on a save against a Charmed or Frightened condition a warded type put on it.
    if ((applies === 'charmed' || applies === 'frightened') && opts.vs && wardsAgainst(c, opts.vs) && mode !== 'advantage') mode = mode === 'disadvantage' ? 'normal' : 'advantage';
    // Haste (Dexterity) and Enlarge (Strength): advantage on that ability's saves.
    if (hasFlag(c, `saveAdv_${ability}`) && mode !== 'advantage') mode = mode === 'disadvantage' ? 'normal' : 'advantage';
    // Conjure Animals: advantage on Strength saves within 5 feet of the pack.
    const pk = emanations.get(c.id);
    if (ability === 'str' && pk?.kind === 'pack' && pk.pos && chebyshev(pk.pos, c.pos) <= 1 && mode !== 'advantage') mode = mode === 'disadvantage' ? 'normal' : 'advantage';
    // Wizard Knight, Unbalancing Strike: the first save against a spell of the hero who hit it is rolled with disadvantage.
    const unb = unbalanced.get(c.id);
    const unbalancedNow = opts.magical === true && unb !== undefined && actor !== null && actor.id === unb.byId;
    if (unbalancedNow) {
      unbalanced.delete(c.id);
      feature(actor as Creature, 'unbalancingStrike', 'Unbalanced', { targetId: c.id });
    }
    if (opts.forceAdv) mode = mode === 'disadvantage' ? 'normal' : 'advantage';
    if (opts.forceDis || unbalancedNow) mode = mode === 'advantage' ? 'normal' : 'disadvantage';
    const r = rollD20(mode, c);
    let total = r.d20 + bonus;
    const gifted = inspired.get(c.id);
    if (total < dc && gifted) {
      inspired.delete(c.id);
      const die = rollDice(rng, gifted).total;
      total += die;
      feature(c, 'inspired', 'Inspired', { targetId: c.id, amount: die });
      log(`${c.name} adds ${die} from its inspiration to the save.`);
    }
    if (total < dc) {
      const burst = burstHelper(c);
      if (burst && total + burst.bonus >= dc) {
        (burst.helper.resources['burstOfIngenuity'] as { current: number }).current -= 1;
        reactionUsed.add(burst.helper.id);
        total += burst.bonus;
        feature(burst.helper, 'burstOfIngenuity', 'Burst of Ingenuity', { targetId: c.id, amount: burst.bonus });
        log(`${burst.helper.name}'s Burst of Ingenuity adds ${burst.bonus} to ${c.name}'s save.`);
      }
    }
    const first = total >= dc;
    emit({ type: 'saveRoll', creatureId: c.id, ability, d20: r.d20, bonus: total - r.d20, total, dc, success: first });
    if (first) return true;
    // Dark One's Own Luck (Fiend Warlock 6): 1d10 on a failed save that matters, when it can still make the difference.
    const luck = c.resources['darkLuck'];
    if (luck && luck.current > 0 && dc - total <= 8 && (applies !== undefined || (opts.heavy ?? 0) >= Math.max(8, c.maxHp * 0.1))) {
      luck.current -= 1;
      const add = rollDice(rng, '1d10').total;
      feature(c, 'darkLuck', "Dark One's Own Luck", { amount: add });
      log(`Dark One's Own Luck adds ${add} to ${c.name}'s save.`);
      if (total + add >= dc) return true;
    }
    // Luck Blade: once a long rest, a failed save that matters is rerolled (the second roll is used).
    const bl = c.resources['charge:bladeLuck'];
    if (bl && bl.current > 0 && (applies !== undefined || (opts.heavy ?? 0) >= Math.max(10, c.maxHp * 0.1))) {
      bl.current -= 1;
      const again = rollD20('normal', c);
      const ok = again.d20 + bonus >= dc;
      feature(c, 'bladeLuck', 'Luck Blade', {});
      log(`${c.name}'s Luck Blade rerolls the save (was ${r.d20}).`);
      emit({ type: 'saveRoll', creatureId: c.id, ability, d20: again.d20, bonus, total: again.d20 + bonus, dc, success: ok });
      return ok;
    }
    // Ring of Evasion: a failed Dexterity save succeeds instead, for a charge and the reaction.
    const ev = c.resources['charge:evasion'];
    if (ability === 'dex' && ev && ev.current > 0 && !noReaction(c) && (applies !== undefined || (opts.heavy ?? 0) >= Math.max(8, c.maxHp * 0.08))) {
      ev.current -= 1;
      reactionUsed.add(c.id);
      feature(c, 'evasion', 'Ring of Evasion', { amount: ev.current });
      log(`${c.name}'s Ring of Evasion turns the failed save into a success (${ev.current} charge${ev.current === 1 ? '' : 's'} left).`);
      return true;
    }
    // Legendary Resistance: the creature chooses to succeed instead. It keeps its uses for saves that matter: any that
    // would put a condition on it, or cost it a tenth of its hit points or more.
    const lr = c.resources['legendaryResistance'];
    if (lr && lr.current > 0 && (applies !== undefined || (opts.heavy ?? 0) >= c.maxHp * 0.1)) {
      lr.current -= 1;
      feature(c, 'legendaryResistance', `Legendary Resistance (${lr.current} left)`, { amount: lr.current });
      log(`${c.name} uses Legendary Resistance to succeed (${lr.current} left).`);
      return true;
    }
    // Guarded Mind (feat): once per rest, a failed Intelligence, Wisdom or Charisma save succeeds instead. Kept for a save that would
    // put a condition on the hero or deal 15 or more damage.
    const gm = c.resources['guardedMind'];
    if (gm && gm.current > 0 && (ability === 'int' || ability === 'wis' || ability === 'cha') && (applies !== undefined || (opts.heavy ?? 0) >= 15)) {
      gm.current -= 1;
      feature(c, 'guardedMind', 'Guarded Mind', {});
      log(`${c.name}'s Guarded Mind turns the failed save into a success.`);
      return true;
    }
    const ind = c.resources['indomitable'];
    const dangerous = (applies !== undefined && TURN_LOSING.includes(applies)) || (opts.heavy ?? 0) >= Math.max(12, c.maxHp * 0.2);
    if (ind && ind.current > 0 && dangerous) {
      ind.current -= 1;
      const again = rollD20(mode, c);
      const bonus2 = bonus + c.level;
      const total2 = again.d20 + bonus2;
      const ok = total2 >= dc;
      feature(c, 'indomitable', 'Indomitable', { amount: c.level });
      log(`${c.name} is Indomitable: rerolls the save with +${c.level}.`);
      emit({ type: 'saveRoll', creatureId: c.id, ability, d20: again.d20, bonus: bonus2, total: total2, dc, success: ok });
      return ok;
    }
    return false;
  }

  const isMagical = (a: ActionDef): boolean => a.effects?.includes('spell') === true || a.effects?.includes('magic') === true;
  /** The save options for an action: magic for Magic Resistance, expected failure cost for Indomitable. */
  function saveOpts(a: ActionDef, origin?: GridPos): { magical: boolean; heavy: number; origin?: GridPos } {
    const avg = (a.damage ?? []).reduce((s, p) => s + averageDice(p.dice), 0);
    return { magical: isMagical(a), heavy: a.save?.halfOnSave ? avg / 2 : avg, ...(origin ? { origin } : {}) };
  }

  // ------------------------------------------------------- damage and healing

  function dealDamage(target: Creature, raw: number, type: DamageType, sourceId: string | undefined, crit: boolean): void {
    const at = { x: target.pos.x, y: target.pos.y };
    dealDamageInner(target, raw, type, sourceId, crit);
    // Thunder shakes a cracked tile under the creature loose (it falls, if it still stands there).
    if (hz && type === 'thunder' && raw > 0 && hz.fragileAt(at) === 'crack') thunderOn([at], sourceId ? byId.get(sourceId) : undefined);
  }

  function dealDamageInner(target: Creature, raw: number, type: DamageType, sourceId: string | undefined, crit: boolean): void {
    if (!isAlive(target)) return;
    if (target.id === 'player' && raw > 0 && target.resources['_hover'] !== undefined) {
      const src = sourceId !== undefined ? byId.get(sourceId)?.defId ?? sourceId : 'other';
      const key = isAloft(target) ? 'aloft' : `ground_r${Math.min(round, 5)}${lowCeilingHere(target.pos) ? 'low' : ''}`;
      FLIGHT.stats.heroDamage[key] = (FLIGHT.stats.heroDamage[key] ?? 0) + raw;
      if (key === 'aloft') FLIGHT.stats.aloftBy[src] = (FLIGHT.stats.aloftBy[src] ?? 0) + raw;
      else if (round >= 3) FLIGHT.stats.groundBy[src] = (FLIGHT.stats.groundBy[src] ?? 0) + raw;
    }
    let amount = raw;
    // Resistance cantrip: once per turn, reduce damage of the chosen type by 1d4.
    const rs = resistSpell.get(target.id);
    if (rs && rs.type === type && amount > 0 && rs.lastKey !== turnKey()) {
      const cut = rollDice(rng, '1d4').total;
      rs.lastKey = turnKey();
      amount = Math.max(0, amount - cut);
      log(`${target.name}'s Resistance absorbs ${Math.min(cut, raw)} ${type} damage.`);
    }
    // Ironclad (feat, in heavy armor): bludgeoning, piercing and slashing damage drops by the proficiency bonus.
    const ironclad = target.resources['_ironclad']?.current ?? 0;
    if (ironclad > 0 && amount > 0 && (type === 'bludgeoning' || type === 'piercing' || type === 'slashing')) amount = Math.max(0, amount - ironclad);
    let modifier: 'none' | 'resisted' | 'vulnerable' | 'immune' = 'none';
    // A keg or a coil is set off at once by its own kind of damage (any fire at all).
    if (target.faction === 'object' && amount > 0 && !target.immunities.includes(type)) {
      const k = objectKind(target.defId);
      if (k?.ignites?.includes(type)) amount = Math.max(amount, target.hp + target.tempHp);
    }
    if (target.immunities.includes(type)) {
      amount = 0;
      modifier = 'immune';
    } else {
      if (target.resistances.includes(type) || anchorBoonOf(target).resistAll || hasCondition(target, 'petrified') || (isRaging(target) && (type === 'bludgeoning' || type === 'piercing' || type === 'slashing'))) {
        amount = Math.floor(amount / 2);
        modifier = 'resisted';
      }
      if (target.vulnerabilities.includes(type)) {
        amount *= 2;
        modifier = modifier === 'resisted' ? 'none' : 'vulnerable';
      }
    }
    let rest = amount;
    if (target.tempHp > 0) {
      const absorbed = Math.min(target.tempHp, rest);
      target.tempHp -= absorbed;
      rest -= absorbed;
      // Polymorph: the form lasts as long as its hit points do; the rest of the blow carries over to the true form.
      if (target.tempHp === 0 && trueForm.has(target.id)) {
        target.resources['_spent_polymorph'] = { name: 'spent', current: 1, max: 0, refresh: 'longRest' };
        log(`${target.name}'s borrowed form is beaten down.`);
        // Shapechange is held by concentration: ending it gives the true form back.
        if (target.resources['_formMind'] && conc.has(target.id)) endConcentration(target, 'form beaten down');
        trueForm.get(target.id)?.();
      }
    }
    const hpBefore = target.hp;
    target.hp = Math.max(0, target.hp - rest);
    let survived = false;
    // A downed creature that takes no damage at all (resisted away, absorbed) is untouched.
    if (target.downed && rest === 0) survived = true;
    if (target.hp === 0 && amount > 0 && target.traits.includes('undeadFortitude') && !crit && type !== 'radiant') {
      log(`${target.name}'s Undead Fortitude triggers.`);
      if (rollSave(target, 'con', 5 + amount)) {
        target.hp = 1;
        survived = true;
        log(`${target.name} refuses to fall!`);
      }
    }
    // Boss kit (Berserker): Relentless Rage, once. A Constitution save (DC 10) to stay up at 1 hit point.
    const rage = target.resources['relentlessRage'];
    if (target.hp === 0 && !survived && amount > 0 && rage && rage.current > 0) {
      rage.current -= 1;
      feature(target, 'relentlessRage', 'Relentless Rage', {});
      if (rollSave(target, 'con', 10)) {
        target.hp = 1;
        survived = true;
        log(`${target.name} refuses to fall, still raging!`);
      }
    }
    if (target.hp === 0 && !survived && deathWard.has(target.id)) {
      deathWard.delete(target.id);
      delete target.resources['_deathWard'];
      target.resources['_spent_deathWard'] = { name: 'spent', current: 1, max: 0, refresh: 'longRest' };
      feature(target, 'deathWard', 'Death Ward', {});
      target.hp = 1;
      survived = true;
      log(`Death Ward! ${target.name} survives at 1 HP.`);
    }
    // Relentless (monster feature): the first hit that would drop it to 0 leaves it on 1 hit point.
    const relentlessM = target.resources['_relentless'];
    if (target.hp === 0 && !survived && relentlessM && relentlessM.current > 0) {
      relentlessM.current -= 1;
      target.hp = 1;
      survived = true;
      feature(target, 'relentless', 'Relentless');
      log(`${target.name} refuses to fall!`);
    }
    // Orc Relentless Endurance (SRD, once per long rest) triggers before the house rule below, so Last Stand is kept for later.
    const relentless = target.resources['relentlessEndurance'];
    if (target.hp === 0 && !survived && target.faction === 'player' && relentless && relentless.current > 0) {
      relentless.current -= 1;
      target.hp = 1;
      survived = true;
      feature(target, 'relentlessEndurance', 'Relentless Endurance');
      log(`Relentless Endurance! ${target.name} survives at 1 HP.`);
    }
    // Asclepius's blessing: once per long rest, back up with half its hit points.
    const rescue = target.resources[RESCUE_POOL];
    if (target.hp === 0 && !survived && target.faction === 'player' && rescue && rescue.current > 0) {
      rescue.current -= 1;
      target.hp = Math.max(1, Math.floor(target.maxHp / 2));
      survived = true;
      feature(target, 'rescue', rescue.name);
      log(`${rescue.name}! ${target.name} rises with ${target.hp} hit points.`);
    }
    // HOUSE RULE "Last Stand": once per floor the hero drops to 1 HP instead of 0 (replaces death saves).
    let lastStand = false;
    const ls = target.resources['lastStand'];
    if (target.hp === 0 && !survived && target.faction === 'player' && ls && ls.current > 0) {
      ls.current -= 1;
      target.hp = 1;
      lastStand = true;
    }
    // HOUSE RULE "Downed, not dead": the "drop to 1 instead" effects above come first. Otherwise the hero at 0 HP with a companion
    // still in the fight falls Unconscious and rolls death saves (SRD); damage taken while down is a failed save (two for a critical
    // hit, which includes any melee hit from within 5 ft), and damage of its maximum HP or more kills outright (SRD Instant Death).
    let fellDown = false;
    let saveFailures = 0;
    if (target.hp === 0 && !survived && target.faction === 'player' && target.id === 'player' && rest - hpBefore < target.maxHp) {
      if (target.downed) {
        saveFailures = crit ? 2 : 1;
        survived = true;
      } else if (companionStands()) {
        fellDown = true;
        survived = true;
      }
    }
    // Lifted above 0 by a "drop to 1" effect while down: back on its feet.
    const upAgain = target.downed !== undefined && target.hp > 0;
    const e: GameEvent = { type: 'damage', targetId: target.id, amount, damageType: type, modifier, crit, hpAfter: target.hp };
    if (sourceId !== undefined) e.sourceId = sourceId;
    emit(e);
    if (upAgain) getUp(target);
    if (lastStand) {
      feature(target, 'lastStand', 'Last Stand');
      log(`Last Stand! ${target.name} survives at 1 HP.`);
    }
    if (amount > 0) {
      lastDamageType.set(target.id, type);
      const seen = takenSinceTurn.get(target.id);
      if (seen) seen.add(type);
      else takenSinceTurn.set(target.id, new Set([type]));
    }
    if (fellDown) {
      goDown(target);
      return;
    }
    if (saveFailures > 0) {
      deathSaveFailures(target, saveFailures, 'hit');
      return;
    }
    // SRD Vampire, Misty Escape: dropped to 0 hit points, it turns to mist (not by radiant damage), once, if there is a coffin to go to.
    const mist = target.resources['_mistyEscape'];
    if (target.hp === 0 && !survived && mist && mist.current > 0 && type !== 'radiant' && canEscape(target)) {
      mist.current = 0;
      target.hp = ESCAPES.vampire.startHp;
      escapeFight(target, 'mist');
      return;
    }
    if (target.hp === 0 && !survived) {
      // Dark One's Blessing (Warlock, Fiend Patron): a hostile creature dropped to 0 gives the Warlock temporary hit points, Charisma modifier + level.
      const slayer = sourceId !== undefined ? byId.get(sourceId) : undefined;
      if (slayer && slayer !== target && isAlive(slayer) && hasFlag(slayer, 'darkOnesBlessing') && areHostile(slayer, target)) {
        const gain = Math.max(1, abilityMod(slayer.abilities.cha) + slayer.level);
        if (gain > slayer.tempHp) {
          slayer.tempHp = gain;
          log(`${slayer.name} drinks in the kill: ${gain} temporary hit points.`);
        }
      }
      fell(target);
      return;
    }
    if (amount > 0) {
      wakeSleeper(target);
      holdOnDamage(target, sourceId);
      // Concentration: a Constitution save, DC 10 or half the damage taken, whichever is higher.
      if (conc.has(target.id) && !markHolds(target)) {
        // Steady Focus: advantage on the save. Guarded Mind: a creature the hero hit has disadvantage on its next one.
        const gh = guardedHit.get(target.id);
        if (gh) guardedHit.delete(target.id);
        const kept = rollSave(target, 'con', Math.max(10, Math.floor(amount / 2)), undefined, { ...(hasFlag(target, 'steadyFocus') || target.resources['_formMind'] ? { forceAdv: true } : {}), ...(gh ? { forceDis: true } : {}) });
        if (!kept) endConcentration(target, 'failed the save');
      }
    }
  }

  /** A creature falls for good: dead (the hero) or dispersed (the companion). */
  const isRaging = (c: Creature): boolean => (c.resources['_rageDmg']?.current ?? 0) > 0;

  const burstOf = (c: Creature): MonsterDef['deathBurst'] => (c.faction === 'enemy' && DEATH_BURST.enabled ? MONSTERS.find((m) => m.id === c.defId)?.deathBurst : undefined);

  /**
   * Death Throe: the dying creature glows, then bursts. Everything else within `radius` (friend or foe) makes the save; 'arc' hits only
   * the nearest creature within 3 cells. `after` leaves burning, icy or hazy ground, or lowers the AC of those who failed.
   */
  function detonate(src: Creature, b: NonNullable<MonsterDef['deathBurst']>): void {
    const at = { x: src.pos.x, y: src.pos.y };
    const near = all.filter((o) => o !== src && isAlive(o) && chebyshev(o.pos, at) <= (b.after === 'arc' ? 3 : b.radius) && (chebyshev(o.pos, at) <= 1 || nav.hasLineOfSight(at, o.pos)));
    const victims = b.after === 'arc' ? near.sort((x, y) => chebyshev(x.pos, at) - chebyshev(y.pos, at)).slice(0, 1) : near;
    const cells: GridPos[] = [];
    if (b.after === 'arc') {
      cells.push(at);
      for (const v of victims) cells.push({ x: v.pos.x, y: v.pos.y });
    } else {
      for (let y = at.y - b.radius; y <= at.y + b.radius; y++) for (let x = at.x - b.radius; x <= at.x + b.radius; x++) if (nav.inBounds({ x, y }) && nav.isWalkable({ x, y })) cells.push({ x, y });
    }
    const linger: Extract<GameEvent, { type: 'deathBurst' }>['linger'] =
      b.after === 'burning' ? { kind: 'burning', cells: [at], until: round + 1 } : b.after === 'ice' ? { kind: 'ice', cells: [at], until: round + 3 } : b.after === 'cloud' ? { kind: 'cloud', cells, until: round + 1 } : b.after === 'corrode' ? { kind: 'corrode', cells: [at], until: round + 2 } : undefined;
    emit({ type: 'deathBurst', creatureId: src.id, label: b.label, element: b.type, at, cells, ...(linger ? { linger } : {}) });
    log(`${src.name} bursts: ${b.label}!`);
    for (const t of victims) {
      if (!isAlive(t)) continue;
      const ok = rollSave(t, b.save, b.dc, b.after === 'cloud' ? 'poisoned' : undefined, { origin: at });
      const amount = rollDice(rng, b.damage).total;
      dealDamage(t, ok ? Math.floor(amount / 2) : amount, b.type, src.id, false);
      if (ok || !isAlive(t)) continue;
      if (b.after === 'corrode') {
        t.ac = Math.max(5, t.ac - 1);
        log(`${t.name}'s armor is pitted (AC ${t.ac}).`);
      } else if (b.after === 'cloud' && !immuneTo(t, 'poisoned', src)) addCondition(t, { condition: 'poisoned', rounds: 1 }, src);
    }
    if (b.after === 'burning') groundFx.push({ cells: [at], kind: 'burning', until: round + 1, dc: b.dc, srcId: src.id });
    else if (b.after === 'ice') groundFx.push({ cells: [at], kind: 'ice', until: round + 3, dc: b.dc, srcId: src.id });
    else if (b.after === 'cloud') groundFx.push({ cells, kind: 'cloud', until: round + 1, dc: b.dc, srcId: src.id });
  }

  /** A creature stands on (or enters) ground left by a Death Throe: embers burn, ice trips, haze chokes. */
  function groundHit(c: Creature, at: GridPos): void {
    for (const z of groundFx) {
      if (z.until < round || !isAlive(c) || !z.cells.some((p) => sameCell(p, at))) continue;
      if (z.kind === 'burning') {
        log(`${c.name} is scorched by the embers.`);
        dealDamage(c, rollDice(rng, '1d6').total, 'fire', z.srcId, false);
      } else if (z.kind === 'ice') {
        if (airborne(c) || hasCondition(c, 'prone')) continue;
        if (rollSave(c, 'dex', z.dc)) continue;
        addCondition(c, { condition: 'prone' }, byId.get(z.srcId) ?? c);
        log(`${c.name} slips on the ice.`);
      } else if (!hasCondition(c, 'poisoned') && !immuneTo(c, 'poisoned')) {
        if (rollSave(c, 'con', z.dc, 'poisoned')) continue;
        addCondition(c, { condition: 'poisoned', rounds: 1 }, byId.get(z.srcId) ?? c);
        log(`${c.name} chokes on the haze.`);
      }
    }
  }

  // ------------------------------------------------------------------ attackable objects (src/core/objects.ts)

  /** Hatching spawners: object id -> rounds left (counted from the start of the fight; 0 and it breaks open). */
  const hatchLeft = new Map<string, number>();
  /** Anchors: boss defId -> how many of its anchors stood as the fight began (the boon only exists if any did) and how many still stand. */
  const anchorsAtStart = new Map<string, number>();
  let releaseSeq = 0;
  const standingAnchors = (bossId: string): number => all.filter((o) => o.object?.cls === 'anchor' && o.object.bossId === bossId && isAlive(o)).length;
  /** The boon a boss gets from its standing anchors (none when it had none at the start of the fight). */
  const anchorBoonOf = (c: Creature): { regen: number; resistAll: boolean } => {
    if (c.faction !== 'enemy' || !(anchorsAtStart.get(c.defId) ?? 0)) return { regen: 0, resistAll: false };
    return anchorBoon(c.defId, standingAnchors(c.defId));
  };

  function setupObjects(): void {
    for (const o of all) {
      if (o.faction !== 'object' || !isAlive(o) || !o.object) continue;
      if (o.object.cls === 'anchor' && o.object.bossId && all.some((b) => b.defId === o.object?.bossId && b.faction === 'enemy' && isAlive(b))) anchorsAtStart.set(o.object.bossId, (anchorsAtStart.get(o.object.bossId) ?? 0) + 1);
      if (o.object.cls === 'hatching') hatchLeft.set(o.id, objectKind(o.object.kind)?.spawn?.rounds ?? 3);
    }
    for (const [boss, n] of anchorsAtStart) {
      const b = all.find((x) => x.defId === boss && x.faction === 'enemy' && isAlive(x));
      if (b) log(`${n} ${objectKind(all.find((o) => o.object?.bossId === boss)?.object?.kind ?? '')?.label.toLowerCase() ?? 'anchor'}${n === 1 ? '' : 's'} bind${n === 1 ? 's' : ''} ${b.name} to this place.`);
    }
  }

  /** Free cells next to an object for what it releases (nearest first). */
  function releaseCells(o: Creature, n: number): GridPos[] {
    const foe = all.find((x) => x.id === 'player' && isAlive(x));
    return summonCells(nav, o.pos, n, (p) => (p.x === o.pos.x && p.y === o.pos.y ? false : occupiedBy(p) !== undefined || (options.traps !== undefined && liveTrapAt(options.traps, p) !== undefined)), foe?.pos);
  }

  /** The creatures an object holds come out and join the fight (they act from the end of the round). */
  function releaseFrom(o: Creature, text: string): void {
    const holds = o.object?.holds ?? [];
    const cells = releaseCells(o, holds.length);
    const came: Creature[] = [];
    holds.forEach((defId, i) => {
      const pos = cells[i];
      if (!pos) return;
      const c = releasedCreature(defId, `rel_${++releaseSeq}`, pos);
      const alike = all.filter((x) => x.name === c.name || x.name.startsWith(`${c.name} `)).length;
      if (alike > 0) c.name = `${c.name} ${String.fromCharCode(65 + alike)}`;
      all.push(c);
      byId.set(c.id, c);
      order.push(c.id);
      came.push(c);
      emit({ type: 'summon', creatureId: c.id, summonerId: o.id, at: { x: pos.x, y: pos.y }, creature: c });
    });
    log(`${text} ${came.length > 0 ? came.map((c) => c.name).join(', ') : 'nothing'}.`);
    emit({ type: 'object', fx: o.object?.cls === 'sealed' || o.object?.cls === 'hidden' ? 'release' : 'hatch', creatureId: o.id, kind: o.object?.kind ?? '', cls: o.object?.cls ?? 'sealed', text: came.map((c) => c.name).join(', '), at: { x: o.pos.x, y: o.pos.y } });
  }

  /** An object is destroyed: a volatile one bursts, a sealed one lets its creatures out, an anchor loosens its boss's hold. */
  function objectFell(o: Creature, hatched = false): void {
    const info = o.object;
    if (!info) return;
    o.dead = true;
    o.hp = 0;
    hatchLeft.delete(o.id);
    const k = objectKind(info.kind);
    const at = { x: o.pos.x, y: o.pos.y };
    emit({ type: 'object', fx: 'broken', creatureId: o.id, kind: info.kind, cls: info.cls, text: o.name, at });
    if (info.cls === 'volatile' && k) {
      const spec = burstSpec(k, depth);
      if (spec) detonate(o, spec);
    }
    emit({ type: 'dismiss', creatureId: o.id, reason: hatched ? 'hatched' : 'broken', at });
    if (info.cls === 'sealed' || info.cls === 'hidden') {
      log(`${o.name} is broken open!`);
      releaseFrom(o, `${o.name} ${k?.spawn?.verb ?? 'opens'}:`);
    } else if (info.cls === 'hatching' && hatched) {
      releaseFrom(o, `${o.name} ${k?.spawn?.verb ?? 'hatches'}:`);
    } else if (info.cls === 'anchor' && info.bossId) {
      const left = standingAnchors(info.bossId);
      const boss = all.find((x) => x.defId === info.bossId && x.faction === 'enemy' && isAlive(x));
      log(left > 0 ? `${o.name} is broken. ${left} left.` : `${o.name} is broken. ${boss?.name ?? 'The boss'} is unanchored!`);
      emit({ type: 'object', fx: left > 0 ? 'anchorBroken' : 'unanchored', creatureId: o.id, kind: info.kind, cls: info.cls, text: boss?.name ?? '', at, left });
    } else log(`${o.name} is destroyed.`);
  }

  /** At the start of each round: a hatching spawner counts down; at 0 it breaks open. */
  function objectRound(): void {
    if (round < 1) return;
    for (const o of all) {
      if (o.faction !== 'object' || !isAlive(o) || o.object?.cls !== 'hatching') continue;
      let left = hatchLeft.get(o.id);
      if (left === undefined) continue;
      if (round > 1) left -= 1;
      hatchLeft.set(o.id, left);
      const at = { x: o.pos.x, y: o.pos.y };
      if (left <= 0) {
        objectFell(o, true);
        continue;
      }
      log(`${o.name} will break open in ${left}.`);
      emit({ type: 'object', fx: 'tick', creatureId: o.id, kind: o.object.kind, cls: o.object.cls, text: `${left}`, at, left });
    }
  }

  function fell(target: Creature): void {
    if (target.faction === 'object') {
      objectFell(target);
      return;
    }
    target.dead = true;
    target.hp = 0;
    delete target.downed;
    const throe = burstOf(target);
    if (throe) detonate(target, throe);
    // A summoned creature just vanishes: no body, no loot, no experience (the game layer plays `dismiss`).
    if (isSummon(target)) emit({ type: 'dismiss', creatureId: target.id, reason: 'slain', at: { x: target.pos.x, y: target.pos.y } });
    else emit({ type: 'death', creatureId: target.id });
    // A marked creature fell: the reticle goes, and the mark can move to a new creature on the hero's next attack.
    for (const [hunter, m] of marks) {
      if (m.targetId !== target.id || m.dead) continue;
      m.dead = true;
      emit({ type: 'mark', creatureId: hunter, targetId: target.id, state: 'end' });
    }
    brandFell(target);
    if (target.faction === 'ally' && !isSummon(target)) log(isParleyAlly(target) || isDominated(target) ? `${target.name} falls.` : `${target.name} is dispersed.`);
    endConcentration(target, 'dead');
    dismissSummonsOf(target.id, 'summoner');
  }

  /** A companion is still in the fight: alive and not turned to stone (the condition for the hero to fall Downed instead of dead). */
  const companionStands = (): boolean => all.some((o) => o.faction === 'ally' && !isSummon(o) && !isParleyAlly(o) && !isDominated(o) && isAlive(o) && !hasCondition(o, 'petrified'));

  /** HOUSE RULE (Downed, not dead): the hero falls Unconscious (incapacitated, prone: SRD Unconscious) at 0 HP. */
  function goDown(t: Creature): void {
    t.downed = { successes: 0, failures: 0, stable: false };
    t.conditions = t.conditions.filter((x) => x.condition !== 'unconscious' && x.condition !== 'prone');
    // (No conditionAdded events: the "Down" feature event and "falls!" line tell it.)
    t.conditions.push(makeCondition('unconscious', null), makeCondition('prone', null));
    endConcentration(t, 'unconscious');
    feature(t, 'downed', 'Down');
    log(`${t.name} falls!`);
  }

  /** The downed creature is conscious again (it stays Prone until its next turn). Counters reset. */
  function getUp(t: Creature): void {
    if (!t.downed) return;
    delete t.downed;
    t.conditions = t.conditions.filter((x) => !(x.condition === 'unconscious' && x.sourceId === undefined));
    feature(t, 'getUp', 'Back on your feet');
    log(t.id === 'player' ? 'You are back on your feet.' : `${t.name} is back on their feet.`);
  }

  /** Failed death saves (a failed roll, or damage while down). The third kills. */
  function deathSaveFailures(t: Creature, n: number, why: 'roll' | 'hit'): void {
    const ds = t.downed;
    if (!ds) return;
    ds.failures = Math.min(3, ds.failures + n);
    ds.stable = false;
    if (why === 'hit') {
      feature(t, 'deathSaveFail', n === 1 ? 'Failed save' : 'Two failed saves', { amount: ds.failures });
      log(`${t.name} takes a hit while down: ${n === 1 ? 'a failed save' : 'two failed saves'}.`);
    }
    if (ds.failures >= 3) {
      log(`${t.name} dies.`);
      fell(t);
    }
  }

  /** SRD death saving throw at the start of the downed creature's turn: d20, no modifiers. Returns true when it got up (a natural 20). */
  function deathSave(t: Creature): boolean {
    const ds = t.downed;
    if (!ds || ds.stable) return false;
    const d20 = rng.die(20);
    if (d20 === 20) {
      log('Death save: 20! Up at 1 HP.');
      feature(t, 'deathSavePass', 'Save: 20', { amount: d20 });
      t.hp = 1;
      emit({ type: 'heal', targetId: t.id, amount: 1, hpAfter: 1 });
      getUp(t);
      return true;
    }
    if (d20 === 1) {
      log('Death save: 1, two failures.');
      feature(t, 'deathSaveFail', 'Save: 1', { amount: d20 });
      deathSaveFailures(t, 2, 'roll');
    } else if (d20 >= 10) {
      ds.successes += 1;
      log(`Death save: ${d20}, success.`);
      feature(t, 'deathSavePass', `Save: ${d20}`, { amount: d20 });
      if (ds.successes >= 3) {
        ds.stable = true;
        feature(t, 'stable', 'Stable');
        log(`${t.name} is stable.`);
      }
    } else {
      log(`Death save: ${d20}, failure.`);
      feature(t, 'deathSaveFail', `Save: ${d20}`, { amount: d20 });
      deathSaveFailures(t, 1, 'roll');
    }
    return false;
  }

  /** The best healing potion the creature carries in its quick slots (what an ally can feed it): its drink action and pool. */
  function potionOf(t: Creature): { action: ActionDef; pool: ResourcePool } | undefined {
    let best: { action: ActionDef; pool: ResourcePool } | undefined;
    for (const a of t.actions) {
      if (!a.id.startsWith('drink_') || !a.heal || !a.uses) continue;
      const pool = t.resources[a.uses.resource];
      if (!pool || pool.current < a.uses.amount) continue;
      if (!best || averageDice(a.heal) > averageDice(best.action.heal as string)) best = { action: a, pool };
    }
    return best;
  }

  /**
   * HOUSE RULE (Downed, not dead): Rouse, the companion's action next to a downed hero. It feeds the hero its best healing potion
   * (SRD: a creature can administer a potion to another as an action; the hero heals by the potion's dice and the potion is spent),
   * else the hero gets up at 1 HP, but only once per fight without a potion.
   */
  function rouse(c: Creature, t: Creature): void {
    if (!t.downed) return;
    const potion = potionOf(t);
    if (potion && !noHealing.has(t.id)) {
      potion.pool.current -= potion.action.uses?.amount ?? 1;
      feature(c, 'rouseFeed', 'Feeds a potion', { targetId: t.id });
      log(`${c.name} feeds ${t.id === 'player' ? 'you' : t.name} a potion.`);
      heal(t, potion.action.heal as string);
      return;
    }
    houseRouseUsed = true;
    t.hp = Math.max(t.hp, 1);
    emit({ type: 'heal', targetId: t.id, amount: 1, hpAfter: t.hp });
    feature(c, 'rouse', 'Rouses', { targetId: t.id });
    log(`${c.name} rouses ${t.id === 'player' ? 'you' : t.name}.`);
    getUp(t);
  }

  function heal(target: Creature, dice: string): void {
    if (!isAlive(target)) return;
    if (noHealing.has(target.id)) {
      log(`${target.name} cannot regain hit points (Chill Touch).`);
      return;
    }
    const amount = Math.min(rollDice(rng, dice).total, target.maxHp - target.hp);
    target.hp += amount;
    emit({ type: 'heal', targetId: target.id, amount, hpAfter: target.hp });
    // Any healing wakes a downed creature at that many HP (SRD) and clears its death saves.
    if (target.downed && target.hp > 0) getUp(target);
  }

  /** Lay on Hands: heal the target from the pool (what it is missing, up to the pool); 5 more points end Poisoned, or with Restoring Touch a worse condition. */
  function layOnHands(c: Creature, a: ActionDef, targetId?: string): void {
    const pool = c.resources['layOnHands'];
    const target = a.targeting.kind === 'creature' ? (byId.get(targetId as string) ?? c) : c;
    if (!pool || !isAlive(target)) return;
    const amount = Math.min(pool.current, target.maxHp - target.hp);
    if (amount > 0) {
      pool.current -= amount;
      heal(target, String(amount));
    }
    const curable: Condition[] = hasFlag(c, 'restoringTouch') ? ['blinded', 'charmed', 'frightened', 'paralyzed', 'stunned', 'poisoned'] : ['poisoned'];
    const cond = target.conditions.find((x) => curable.includes(x.condition));
    if (cond && pool.current >= 5) {
      pool.current -= 5;
      removeCondition(target, cond);
    }
    feature(c, 'layOnHands', 'Lay on Hands', { targetId: target.id, amount });
    log(`${c.name} lays on hands: ${target.name} regains ${amount} HP.`);
  }

  function addCondition(target: Creature, a: NonNullable<ActionDef['applies']> | NonNullable<ActionDef['alsoApplies']>[number], source: Creature): void {
    if (!isAlive(target) || immuneTo(target, a.condition, source)) return;
    // Dust of Appearance: a revealed creature cannot turn invisible.
    if (a.condition === 'invisible' && isRevealed(target)) return;
    let rounds: number | null = a.rounds ?? null;
    // `rounds` counts the source's own following turns: applied during its own turn, the current one does not count.
    if (rounds !== null && source.id === turn.creatureId && source.id !== target.id) rounds += 1;
    target.conditions = target.conditions.filter((x) => x.condition !== a.condition);
    target.conditions.push(makeCondition(a.condition, rounds, source.id, a.saveEnds, 'thenOnFail' in a ? a.thenOnFail : undefined, a.ongoing));
    emit({ type: 'conditionAdded', creatureId: target.id, condition: a.condition });
    if (INCAPACITATING.includes(a.condition)) endConcentration(target, 'incapacitated');
  }

  /** The action's main condition plus every `alsoApplies` entry, all on the same target under the same outcome. */
  function applyConditions(target: Creature, a: ActionDef, source: Creature): void {
    if (!a.applies) return;
    addCondition(target, a.applies, source);
    // Faerie Fire shows a hidden hero: the light outlines it, so every enemy finds it again (and it cannot hide while it lasts).
    if (target.id === 'player' && hasCondition(target, 'outlined')) {
      revealHero(target, true);
      revealOpener(target);
    }
    const main = a.applies.condition;
    for (const e of a.alsoApplies ?? []) {
      // An endsWith entry needs the main condition on the target to hang from (it may have been immune).
      if (e.endsWith && !target.conditions.some((x) => x.condition === main && x.sourceId === source.id)) continue;
      addCondition(target, e, source);
      if (e.endsWith) {
        const added = target.conditions.find((x) => x.condition === e.condition && x.sourceId === source.id);
        if (added) added.endsWith = main;
      }
    }
  }

  function removeCondition(target: Creature, cond: ActiveCondition): void {
    const i = target.conditions.indexOf(cond);
    if (i < 0) return;
    target.conditions.splice(i, 1);
    emit({ type: 'conditionRemoved', creatureId: target.id, condition: cond.condition });
    // Conditions that were riding on this one (alsoApplies endsWith) end with it.
    for (const linked of target.conditions.filter((x) => x.endsWith === cond.condition && x.sourceId === cond.sourceId)) removeCondition(target, linked);
    const sl = sleepers.get(target.id);
    if (sl && cond.sourceId === sl.by && (cond.condition === 'incapacitated' || cond.condition === 'unconscious')) sleepers.delete(target.id);
  }

  /** Continuing damage from conditions (engulfed, burning, a bleeding wound): `when` is 'targetTurnStart' or 'sourceTurnStart'. */
  function applyOngoing(holder: Creature, when: 'targetTurnStart' | 'sourceTurnStart', starter: Creature): void {
    for (const cond of [...holder.conditions]) {
      if (!cond.ongoing || (cond.ongoing.when ?? 'targetTurnStart') !== when || !isAlive(holder)) continue;
      if (when === 'sourceTurnStart' && cond.sourceId !== starter.id) continue;
      const src = cond.sourceId !== undefined ? byId.get(cond.sourceId) : undefined;
      if (!src || !isAlive(src) || !holder.conditions.includes(cond)) continue;
      log(`${holder.name} takes continuing damage from ${src.name} (${cond.condition}).`);
      for (const p of cond.ongoing.damage) dealDamage(holder, rollDice(rng, p.dice).total, p.type, src.id, false);
    }
  }

  const isWeaponAttack = (a: ActionDef): boolean =>
    a.id.startsWith('atk_') || a.id.startsWith('throw_') || a.id.startsWith('offhand_') || a.id === 'unarmed' || a.effects?.includes('weaponAttack') === true;

  /** Dust of Appearance on one creature: it loses any invisibility (and the hero's hiding) and cannot regain it for `rounds`. */
  function revealCreature(o: Creature, rounds: number): void {
    revealed.set(o.id, round + rounds);
    o.conditions = o.conditions.filter((k) => k.condition !== 'invisible');
    if (o.id === 'player') {
      revealHero(o, true);
      revealOpener(o);
    }
    feature(o, 'revealed', 'Revealed', {});
    log(`${o.name} shows up in the dust.`);
  }

  /** HOUSE RULE (ItemDef.sharesWithCompanion): a protective potion also works on the drinker's companion, for the same fights. */
  function shareWithCompanion(giver: Creature, passives: readonly PassiveEffect[]): void {
    const pet = giver.id === 'player' ? byId.get('companion') : undefined;
    if (!pet || !isAlive(pet) || pet.faction !== 'ally' || passives.length === 0) return;
    applyLive(pet, passives);
    log(`${pet.name} shares the potion.`);
  }

  /** A weapon attack for the Battle Master and Monk features: the hero's weapons, and a monster's own non-magical attack rolls (claws, swords). */
  const isWeaponLike = (a: ActionDef): boolean => isWeaponAttack(a) || (!!a.attack && !isMagical(a) && !isSpellAction(a));

  function rollParts(a: ActionDef, crit: boolean, att?: Creature, typeOverride?: DamageType): { type: DamageType; amount: number }[] {
    const minDie = a.effects?.includes('greatWeaponFighting') ? 3 : undefined;
    const roll = (dice: string): number => rollDice(rng, dice, { crit, ...(minDie !== undefined ? { minDie } : {}) }).total;
    // Savage Attacker: once per turn, roll a weapon's damage dice twice and keep the higher roll.
    const savage = att !== undefined && hasFlag(att, 'savageAttacker') && isWeaponAttack(a) && savageUsed.get(att.id) !== turnKey();
    return (a.damage ?? []).map((p, i) => {
      let amount = roll(p.dice);
      if (savage && i === 0 && att) {
        const second = roll(p.dice);
        if (second > amount) feature(att, 'savageAttacker', 'Savage Attacker', { amount: second });
        amount = Math.max(amount, second);
        savageUsed.set(att.id, turnKey());
      }
      return { type: i === 0 && typeOverride ? typeOverride : p.type, amount };
    });
  }

  // ------------------------------------------------------------- concentration

  function beginConcentration(c: Creature, a: ActionDef | undefined, name: string, onEnd: () => void, rounds = parseInt((a ? fxVal(a, 'concentration') : undefined) ?? '10', 10)): void {
    endConcentration(c, 'replaced');
    conc.set(c.id, { name, onEnd });
    c.resources['_concentration'] = { name, current: rounds, max: 0, refresh: 'longRest' };
    feature(c, 'concentrationStart', 'Concentrating', {});
    log(`${c.name} begins concentrating on ${name}.`);
  }

  function endConcentration(c: Creature, why?: string): void {
    const l = conc.get(c.id);
    if (!l) return;
    conc.delete(c.id);
    delete c.resources['_concentration'];
    l.onEnd();
    feature(c, 'concentrationEnd', 'Concentration ends', {});
    log(`${c.name}'s concentration on ${l.name} ends${why ? ` (${why})` : ''}.`);
  }

  // ------------------------------------------------------------------ summons

  /** Living summoned creatures on the side of `c`. */
  const sideSummons = (c: Creature): Creature[] => all.filter((o) => isAlive(o) && isSummon(o) && areAllies(o, c));

  /** One summoned creature is gone (no body): it stops existing for the fight. */
  function dismissSummon(s: Creature, reason: 'slain' | 'concentration' | 'summoner' | 'fight'): void {
    if (!isAlive(s)) return;
    s.hp = 0;
    s.dead = true;
    delete s.downed;
    emit({ type: 'dismiss', creatureId: s.id, reason, at: { x: s.pos.x, y: s.pos.y } });
  }

  /** Every living summon of `summonerId` goes (its concentration broke, or it fell). */
  function dismissSummonsOf(summonerId: string, reason: 'concentration' | 'summoner'): void {
    for (const o of all) if (isSummon(o) && summonerOf(o) === summonerId) dismissSummon(o, reason);
  }

  /**
   * Summon action (effect `summon:<specId>`): one scaled creature or a few real ones appear on free cells near the summoner and join the
   * initiative straight after it. At most SUMMON_CAP per side stand at once. A concentration spec ties them to the summoner's concentration.
   */
  function castSummon(c: Creature, a: ActionDef, specId: string): void {
    const spec = getSummonSpec(specId);
    if (!spec) return;
    // A hero's spirit is held for up to an hour (3 fights): the round counter of its concentration is long.
    // Spiritual Weapon is the exception: 1 minute (10 rounds), one fight.
    const hourLong = (specId.startsWith('cast:') || specId.startsWith('gem_')) && c.faction === 'player' && !(spec.mode === 'scaled' && spec.template === 'spirit_weapon');
    if (spec.concentration) beginConcentration(c, a, a.name, () => dismissSummonsOf(c.id, 'concentration'), hourLong ? 100 : undefined);
    const room = SUMMON_CAP - sideSummons(c).length;
    const roll = spec.mode === 'monsters' && spec.random ? rng.int(0, spec.slots.length - 1) : spec.mode === 'scaled' && spec.pickFrom ? rng.int(0, spec.pickFrom.length - 1) : 0;
    // Summon Fiend and Summon Celestial: the form (Demon, Devil, Yugoloth; Avenger, Defender) is picked from the fight.
    const foesNow = all.filter((o) => isAlive(o) && areHostile(c, o) && !isObject(o));
    const form = spec.mode === 'scaled' ? chooseForm(spec.template, {
      foes: foesNow.length,
      nearest: foesNow.reduce((m, o) => Math.min(m, chebyshev(c.pos, o.pos)), 99),
      hurt: all.some((o) => isAlive(o) && areAllies(o, c) && !isObject(o) && o.hp < o.maxHp * 0.6),
    }) : undefined;
    const plan = planSummon(spec, depth, room, roll, casterProfile(c), form);
    const foe = all.filter((o) => isAlive(o) && areHostile(c, o)).sort((x, y) => chebyshev(c.pos, x.pos) - chebyshev(c.pos, y.pos))[0];
    const cells = summonCells(nav, c.pos, plan.defs.length, (p) => occupiedBy(p) !== undefined || (options.traps !== undefined && liveTrapAt(options.traps, p) !== undefined), foe?.pos);
    if (a.effects?.includes('summonItem')) summonItemUsed.add(c.id);
    const made: Creature[] = [];
    plan.defs.forEach((d, i) => {
      const pos = cells[i];
      if (!pos) return;
      const s = makeSummon(d.def, `summon_${++summonSeq}`, pos, c);
      if (spec.mode === 'monsters' && spec.bonusPerExtra && plan.extra > 0) s.tempHp = spec.bonusPerExtra * plan.extra;
      // A second spirit of the same kind gets a letter, so the initiative strip never shows two with one name.
      const alike = all.filter((o) => o.name === s.name || o.name.startsWith(`${s.name} `)).length;
      if (alike > 0) s.name = `${s.name} ${String.fromCharCode(65 + alike)}`;
      all.push(s);
      byId.set(s.id, s);
      summonMeta.set(s.id, { summonerId: c.id });
      // A hero's summon SPELL lasts up to an hour, counted as 3 fights (see summon.ts SUMMON_FIGHTS).
      if (hourLong) s.resources[LASTS_FLAG] = { name: 'Fights left', current: SUMMON_FIGHTS, max: SUMMON_FIGHTS, refresh: 'longRest' };
      // Initiative: straight after its summoner (and the summoner's earlier summons).
      let at = order.indexOf(c.id) + 1;
      while (at < order.length && summonMeta.get(order[at] as string)?.summonerId === c.id) at++;
      order.splice(at, 0, s.id);
      if (at <= idx) idx++;
      if (lairSlot !== undefined && at <= lairSlot) lairSlot++;
      made.push(s);
      emit({ type: 'summon', creatureId: s.id, summonerId: c.id, at: { x: pos.x, y: pos.y }, creature: s });
    });
    feature(c, 'summon', spec.label, { amount: made.length });
    log(made.length > 0 ? `${c.name} calls ${made.map((m) => m.name).join(' and ')}${made.some((m) => m.resources[LASTS_FLAG]) ? ` (lasts ${SUMMON_FIGHTS} fights)` : ''}.` : `${c.name} calls, but nothing answers.`);
  }

  /** Spirits kept from earlier fights join the hero's side; the hero concentrates on them as it did when it cast the spell (SRD: concentration, up to 1 hour). */
  function placeCarried(hero: Creature, carried: readonly Creature[]): void {
    const foe = all.filter((o) => isAlive(o) && areHostile(hero, o)).sort((x, y) => chebyshev(hero.pos, x.pos) - chebyshev(hero.pos, y.pos))[0];
    for (const src of carried) {
      if (sideSummons(hero).length >= SUMMON_CAP) break;
      const cells = summonCells(nav, hero.pos, 1, (p) => occupiedBy(p) !== undefined || (options.traps !== undefined && liveTrapAt(options.traps, p) !== undefined), foe?.pos);
      const pos = cells[0];
      if (!pos) break;
      const s = JSON.parse(JSON.stringify(src)) as Creature;
      s.id = `summon_${++summonSeq}`;
      s.pos = { x: pos.x, y: pos.y };
      s.resources[SUMMON_FLAG] = { ...flagPool(hero.id), name: hero.id };
      all.push(s);
      byId.set(s.id, s);
      summonMeta.set(s.id, { summonerId: hero.id });
      emit({ type: 'summon', creatureId: s.id, summonerId: hero.id, at: { x: pos.x, y: pos.y }, creature: s });
      log(`${s.name} is still at ${hero.name}'s side.`);
    }
    if (sideSummons(hero).length > 0) beginConcentration(hero, undefined, sideSummons(hero)[0]!.name, () => dismissSummonsOf(hero.id, 'concentration'), 100);
  }

  /**
   * A monster's lasting spell (Faerie Fire, Web, Entangle, Hold Person: an action tagged `concentration:N` that applies a condition): its
   * caster concentrates on it (a new one replaces the old), and the conditions it put on others end with the concentration (damage, a
   * failed Constitution save, incapacity, death or the duration). Sleep, Spirit Guardians and the conjurations keep their own handling.
   */
  function holdSpell(att: Creature, a: ActionDef): void {
    const fx = a.effects ?? [];
    if (fxVal(a, 'concentration') === undefined || !a.applies || fx.includes('sleep') || fx.includes('spiritGuardians') || fx.includes('bane') || fx.includes('bless')) return;
    const cond = a.applies.condition;
    beginConcentration(att, a, a.name, () => {
      for (const o of all) for (const x of [...o.conditions]) if (x.condition === cond && x.sourceId === att.id) removeCondition(o, x);
    });
  }

  // ------------------------------------------------------------ automatic riders

  const riderOf = (c: Creature, kind: 'smiteDice' | 'mark'): RiderState | undefined => c.riders?.find((r) => r.def.effect.kind === kind);
  /** The mark rider rides on this attack: a weapon attack, or a spell attack for a mark that covers spells too (Hex). */
  const markRides = (c: Creature, a: ActionDef): boolean => {
    if (!c.riders) return false;
    if (isWeaponAttack(a)) return true;
    const e = riderOf(c, 'mark')?.def.effect;
    return !!a.attack && isSpellAction(a) && e?.kind === 'mark' && e.spells === true;
  };
  const roleOf = (c: Creature): MonsterRole | undefined => (isBoss(c) ? 'boss' : MONSTERS.find((m) => m.id === c.defId)?.role);
  /** The hero can still take a bonus action now (its own turn; a Slowed creature has used it up with its action). */
  const bonusFree = (c: Creature): boolean => c.id === turn.creatureId && !turn.bonusUsed && !(hasCondition(c, 'slowed') && turn.actionUsed);

  /** Damage never breaks the concentration of a mark that is unbreakable (a later class feature: the `markUnbreakable` flag or the rider's `unbreakable`). */
  function markHolds(c: Creature): boolean {
    if (!marks.has(c.id)) return false;
    const rs = riderOf(c, 'mark');
    return hasFlag(c, 'markUnbreakable') || (rs?.def.effect.kind === 'mark' && rs.def.effect.unbreakable === true);
  }

  /** Pay for a rider cast: its free-use pool first, else the slot. */
  function payRider(c: Creature, rs: RiderState, cast: { slotLevel: number; free: boolean }): void {
    if (cast.free && rs.def.freeUses) (c.resources[rs.def.freeUses] as { current: number }).current -= 1;
    else spendSlot(c.resources, cast.slotLevel);
    if (rs.def.cost !== 'free') turn.bonusUsed = true;
  }

  /**
   * Hunter's Mark, before the attack roll so the first hit benefits. No mark: cast one on the target (bonus action, a free use
   * or a slot) if the policy allows. The mark's quarry fell: move it to this creature (bonus action, no new cast).
   */
  function markTrigger(att: Creature, tgt: Creature, a: ActionDef): void {
    const rs = riderOf(att, 'mark');
    if (!rs || rs.def.effect.kind !== 'mark' || rs.policy === 'off' || !areHostile(att, tgt) || !bonusFree(att)) return;
    // No mark (and no slot spent) on a creature that is immune to its damage: the Hex waits for a foe it can hurt.
    if (rs.def.effect.damageType && tgt.immunities.includes(rs.def.effect.damageType)) return;
    const have = marks.get(att.id);
    const spell = rs.def.spell ?? rs.def.name;
    if (have) {
      if (!have.dead || have.targetId === tgt.id) return;
      const from = have.targetId;
      have.targetId = tgt.id;
      have.dead = false;
      turn.bonusUsed = true;
      emit({ type: 'mark', creatureId: att.id, targetId: tgt.id, state: 'move', fromId: from });
      log(`${att.name} moves ${spell} to ${tgt.name}.`);
      return;
    }
    const foes = all.filter((o) => isAlive(o) && areHostile(att, o)).map((o) => ({ role: roleOf(o), hp: o.hp }));
    const perAttack = (a.damage ?? []).reduce((n, p) => n + averageDice(p.dice), 0);
    const cast = markCast(rs.def, rs.policy, {
      resources: att.resources,
      trivialFight: trivialFight(foes, perAttack * attackBudget(att) * 0.75),
      concentratingOther: conc.has(att.id) && !hasFlag(att, 'markFree'),
    });
    if (!cast) return;
    payRider(att, rs, cast);
    // Skadi's blessing: the mark needs no concentration, so it stands beside a conjuration.
    if (!hasFlag(att, 'markFree')) beginConcentration(
      att,
      undefined,
      spell,
      () => {
        const m = marks.get(att.id);
        marks.delete(att.id);
        if (m && !m.dead) emit({ type: 'mark', creatureId: att.id, targetId: m.targetId, state: 'end' });
      },
      100,
    );
    marks.set(att.id, { targetId: tgt.id, dead: false });
    emit({ type: 'mark', creatureId: att.id, targetId: tgt.id, state: 'set' });
    log(`${att.name} casts ${spell} on ${tgt.name}.`);
  }

  /** The extra dice of a weapon hit against the hero's marked quarry (doubled on a critical hit), or null. */
  function markBonus(att: Creature, tgt: Creature, crit: boolean): { type: DamageType; amount: number } | null {
    const m = marks.get(att.id);
    const rs = riderOf(att, 'mark');
    const mine = markDice.get(att.id);
    if (!m || m.dead || m.targetId !== tgt.id) return null;
    if (mine) {
      const amount = rollDice(rng, mine, { crit }).total;
      emit({ type: 'mark', creatureId: att.id, targetId: tgt.id, state: 'hit', amount });
      return { type: 'force', amount };
    }
    if (!rs || rs.def.effect.kind !== 'mark') return null;
    const amount = rollDice(rng, rs.def.effect.dice, { crit }).total;
    emit({ type: 'mark', creatureId: att.id, targetId: tgt.id, state: 'hit', amount });
    return { type: rs.def.effect.damageType, amount };
  }

  // ------------------------------------------------------------ Bound Blade Warlock (HOUSE RULE, src/data/boundBlade.ts)

  /** The creature `att` has Branded is `tgt` and still stands. */
  const brandOn = (att: Creature, tgt: Creature): boolean => {
    const b = brands.get(att.id);
    return !!b && !b.dead && b.targetId === tgt.id;
  };

  /** Pact of the Blade: the best of psychic, radiant and necrotic against the target (a vulnerability beats nothing, resistance and immunity lose); the weapon's own type only when it beats all three. */
  function pactDamageType(tgt: Creature, own: DamageType | undefined): DamageType {
    const score = (t: DamageType): number => (tgt.immunities.includes(t) ? -3 : tgt.resistances.includes(t) ? -1 : tgt.vulnerabilities.includes(t) ? 2 : 0);
    let best: DamageType = 'psychic';
    for (const t of ['radiant', 'necrotic'] as DamageType[]) if (score(t) > score(best)) best = t;
    return own !== undefined && score(own) > score(best) ? own : best;
  }

  /** Brand: the creature is marked until the fight ends (a new Brand replaces the old one). */
  function castBrand(c: Creature, tgt: Creature): void {
    brands.set(c.id, { targetId: tgt.id, dead: false });
    // A hidden pool the bot reads (the pool's name is the Branded creature's id); it goes when that creature falls.
    c.resources['_brandOn'] = { name: tgt.id, current: 1, max: 0, refresh: 'longRest' };
    feature(c, 'brand', 'Brand', { targetId: tgt.id });
    log(`${c.name} brands ${tgt.name}.`);
  }

  /** The Branded creature fell: the hero heals (level + Charisma modifier, at least 1); Master of the Brand moves the Brand on; Shade of the Fallen is queued (it rises after the action). */
  function brandFell(target: Creature): void {
    for (const [hid, b] of brands) {
      if (b.targetId !== target.id || b.dead) continue;
      b.dead = true;
      const hero = byId.get(hid);
      if (hero) delete hero.resources['_brandOn'];
      if (!hero || !isAlive(hero)) continue;
      const amount = Math.max(1, (hero.level ?? 1) + abilityMod(hero.abilities.cha));
      if (hero.hp < hero.maxHp) {
        heal(hero, String(amount));
        log(`${hero.name} drinks in the Branded foe's fall (+${amount}).`);
      }
      const others = all.filter((o) => o !== target && isAlive(o) && areHostile(hero, o) && !isObject(o));
      if (hasFlag(hero, 'masterOfTheBrand')) {
        const next = others.filter((o) => chebyshev(hero.pos, o.pos) <= 6 && (chebyshev(hero.pos, o.pos) <= 1 || nav.hasLineOfSight(hero.pos, o.pos))).sort((x, y) => chebyshev(hero.pos, x.pos) - chebyshev(hero.pos, y.pos))[0];
        if (next) {
          b.targetId = next.id;
          b.dead = false;
          hero.resources['_brandOn'] = { name: next.id, current: 1, max: 0, refresh: 'longRest' };
          feature(hero, 'brand', 'Master of the Brand', { targetId: next.id });
          log(`${hero.name}'s Brand passes to ${next.name}.`);
        }
      }
      if (hasFlag(hero, 'shadeOfTheFallen') && (hero.resources[SHADE_POOL]?.current ?? 0) > 0 && others.length > 0) pendingShades.push(hero.id);
    }
  }

  /** Shade of the Fallen: the shades queued by a Branded foe's fall rise now, as allies for the rest of the fight (a scaled spirit of the summon engine, a Guardian). */
  function flushShades(): void {
    while (pendingShades.length > 0) {
      const hero = byId.get(pendingShades.shift() as string);
      const pool = hero?.resources[SHADE_POOL];
      if (!hero || !pool || pool.current <= 0 || !isAlive(hero) || !all.some((o) => isAlive(o) && areHostile(hero, o) && !isObject(o))) continue;
      pool.current -= 1;
      const fake: ActionDef = { id: 'shade_rises', name: 'Shade of the Fallen', description: 'A shade rises.', icon: 'special', cost: 'free', targeting: { kind: 'self' } };
      castSummon(hero, fake, `aid:shade:${Math.max(1, Math.min(9, Math.floor((hero.level ?? 6) / 2)))}:0:Shade`);
    }
  }

  /** Divine Smite, right after a melee weapon hit: the policy decides; the slot (or free use) and the bonus action are spent. */
  function smiteTrigger(att: Creature, tgt: Creature, crit: boolean, halved: boolean, a?: ActionDef): void {
    const rs = riderOf(att, 'smiteDice');
    if (!rs || rs.def.effect.kind !== 'smiteDice' || !isAlive(tgt) || !isAlive(att)) return;
    // Eldritch Smite (Warlock invocation, SRD): no action, once per turn, only on a hit with the pact weapon.
    const eldritch = rs.def.cost === 'free';
    if (eldritch ? !a?.effects?.includes('pactBlade') || eldritchSmiteUsed.get(att.id) === turnKey() : !bonusFree(att)) return;
    const type = MONSTERS.find((m) => m.id === tgt.defId)?.type;
    const cast = smiteCast(rs.def, rs.policy, { resources: att.resources, crit, targetRole: roleOf(tgt), targetType: type, targetHp: tgt.hp });
    if (!cast) return;
    payRider(att, rs, cast);
    if (eldritch) eldritchSmiteUsed.set(att.id, turnKey());
    const dice = smiteDice(rs.def.effect, cast.slotLevel, rs.def.slotLevel ?? 1, type);
    const amount = rollDice(rng, dice, { crit }).total;
    emit({ type: 'smite', creatureId: att.id, targetId: tgt.id, amount, slotLevel: cast.slotLevel, crit, ...(eldritch ? { label: 'Eldritch Smite!', element: 'force' as const } : {}) });
    log(`${att.name} smites ${tgt.name}${cast.free ? '' : ` (level ${cast.slotLevel} slot)`}.`);
    dealDamage(tgt, halved ? Math.floor(amount / 2) : amount, rs.def.effect.damageType, att.id, crit);
    // Eldritch Smite: a Huge or smaller target falls Prone (the game has no creature bigger than Huge).
    if (eldritch && isAlive(tgt) && !hasCondition(tgt, 'prone') && !immuneTo(tgt, 'prone', att)) {
      addCondition(tgt, { condition: 'prone' }, att);
      log(`${tgt.name} is knocked prone.`);
    }
    // Smite of Protection (Paladin 15): the paladin and allies in the aura have half cover (+2 AC) until the paladin's next turn.
    if (hasFlag(att, 'smiteProtection') && !coverUntil.has(att.id)) {
      const covered = all.filter((o) => isAlive(o) && areAllies(o, att) && inAura(att, o));
      for (const o of covered) o.ac += 2;
      coverUntil.set(att.id, covered);
      log(`${att.name}'s smite shields the nearby allies (half cover until the next turn).`);
    }
  }

  // ------------------------------------------------------------ runed weapons

  /** The condition (or 'curse' / 'command') a control rune puts on its target. */
  const RUNE_EFFECT: Record<string, string> = { hold_person: 'paralyzed', hold_monster: 'paralyzed', blindness_deafness: 'blinded', bestow_curse: 'curse', command: 'command', confusion: 'confused' };

  function underRuneEffect(by: Creature, targetId: string, kind: string): boolean {
    const t = byId.get(targetId);
    if (!t || !isAlive(t)) return false;
    if (kind === 'curse') {
      const c = cursed.get(targetId);
      return c !== undefined && c.by === by.id && round <= c.until;
    }
    if (kind === 'command') return commanded.has(targetId);
    return t.conditions.some((x) => x.condition === kind && x.sourceId === by.id);
  }

  /** A control rune's target is valid: not already under the effect, and able to be affected (Hold Person: a Humanoid). */
  function runeTargetValid(att: Creature, tgt: Creature, spellId: string, kind: string): boolean {
    const type = MONSTERS.find((m) => m.id === tgt.defId)?.type;
    if (spellId === 'hold_person' && type !== 'humanoid') return false;
    if (spellId === 'command' && type === 'undead') return false;
    if ((kind === 'paralyzed' || kind === 'blinded' || kind === 'confused') && tgt.conditionImmunities.includes(kind)) return false;
    if (kind === 'paralyzed' && hasCondition(tgt, 'paralyzed')) return false;
    if (kind === 'confused' && hasCondition(tgt, 'confused')) return false;
    return !underRuneEffect(att, tgt.id, kind) && !(kind === 'blinded' && hasCondition(tgt, 'blinded'));
  }

  /**
   * Runed weapon (HOUSE RULE): after a weapon hit, the first of the fight with that weapon casts its stored spell on the creature hit, with
   * no action and no concentration. A rune spends 1 of its 4 charges, once per fight (a held area rune spends nothing and may fire on a later hit). A control rune fires only at a valid target
   * that is not already under the effect, and only while the weapon's last control effect has ended. No policy: it simply fires.
   */
  function runeTrigger(att: Creature, tgt: Creature, a: ActionDef): void {
    const rune = parseRuneFx(a.effects);
    if (!rune || !(a.id.startsWith('atk_') || a.id.startsWith('offhand_')) || !isAlive(tgt) || !isAlive(att) || !areHostile(att, tgt)) return;
    const weapon = `${att.id}|${rune.pool === '-' ? a.id : rune.pool}`;
    if (runeUsed.has(weapon)) return;
    const charges = rune.pool === '-' ? undefined : att.resources[rune.pool];
    if (charges && charges.current <= 0) return;
    const spell = getSpell(rune.spellId);
    if (!spell) return;
    const kind = CONTROL_RUNES.has(rune.spellId) ? RUNE_EFFECT[rune.spellId] : undefined;
    if (kind) {
      const running = runeControl.get(weapon);
      if (running && underRuneEffect(att, running.targetId, running.kind)) return;
      if (!runeTargetValid(att, tgt, rune.spellId, kind)) return;
    }
    const cast = runeAction(rune, a.targeting.kind === 'creature' && a.targeting.melee);
    if (!cast) return;
    // An area rune is an ordinary area spell, so it holds fire when the hero or an ally would be in it (no charge is spent).
    const area = cast.targeting.kind === 'point' ? cast.targeting : undefined;
    const cells = area ? computeAreaCells(nav, att.pos, tgt.pos, area.range || 1, area.area) : [];
    if (area && runeBlastCatchesAlly(att, cells, area.range === 0)) return;
    runeUsed.add(weapon);
    if (charges) charges.current -= 1;
    emit({ type: 'smite', creatureId: att.id, targetId: tgt.id, amount: 0, slotLevel: rune.level, crit: false, label: `${spell.name}!`, element: runeElement(rune.spellId), spellId: rune.spellId, ...(area ? { cells } : {}) });
    log(`${att.name}'s rune casts ${spell.name} on ${tgt.name}.`);
    if (area) resolveArea(att, cast, cells, tgt.pos);
    else resolveOn(att, cast, tgt, true, spell.name);
    if (kind && underRuneEffect(att, tgt.id, kind)) runeControl.set(weapon, { targetId: tgt.id, kind });
  }

  /** Chain Lightning: the creature hit and up to three other enemies within 30 ft of it; one damage roll, each makes its own Dexterity save (half on a success). */
  function castChainLightning(att: Creature, a: ActionDef, tgt: Creature): void {
    const save = a.save as NonNullable<ActionDef['save']>;
    const others = all
      .filter((o) => o !== tgt && isAlive(o) && areHostile(att, o) && chebyshev(o.pos, tgt.pos) <= 6 && nav.hasLineOfSight(tgt.pos, o.pos))
      .sort((x, y) => chebyshev(x.pos, tgt.pos) - chebyshev(y.pos, tgt.pos))
      .slice(0, 3);
    const amount = rollDice(rng, (a.damage as NonNullable<ActionDef['damage']>)[0]!.dice).total;
    for (const t of [tgt, ...others]) {
      const ok = rollSave(t, save.ability, save.dc, undefined, saveOpts(a, att.pos));
      dealDamage(t, ok ? Math.floor(amount / 2) : amount, 'lightning', att.id, false);
    }
  }

  /** An area rune shot would catch the hero (unless the area starts at it) or a friendly creature. */
  function runeBlastCatchesAlly(att: Creature, cells: GridPos[], fromSelf: boolean): boolean {
    return all.some((o) => isAlive(o) && areAllies(o, att) && !(fromSelf && o === att) && cells.some((p) => p.x === o.pos.x && p.y === o.pos.y));
  }

  function castBestowCurse(att: Creature, a: ActionDef, tgt: Creature): void {
    const save = a.save as NonNullable<ActionDef['save']>;
    if (rollSave(tgt, save.ability, save.dc, undefined, saveOpts(a, att.pos))) return;
    cursed.set(tgt.id, { by: att.id, until: round + 10 });
    log(`${tgt.name} is cursed: disadvantage on attacks against ${att.name}.`);
  }

  // -------------------------------------------------------------------- spells

  function shieldReady(t: Creature): boolean {
    const a = t.actions.find((x) => x.effects?.includes('shield'));
    if (!a || (!a.uses && !a.slot) || !isAlive(t) || isIncapacitated(t) || noReaction(t) || shielded.has(t.id)) return false;
    // A class spell (Wizard Knight) costs a spell slot; Magic Initiate's costs its once-per-long-rest use.
    if (a.slot) return lowestSlot(t.resources, a.slot.level) !== null;
    return (t.resources[(a.uses as NonNullable<ActionDef['uses']>).resource]?.current ?? 0) >= (a.uses as NonNullable<ActionDef['uses']>).amount;
  }

  /**
   * Counterspell (MonsterDef.features.counterspell, SRD): a creature that can see a hostile caster within 60 ft uses its reaction to stop a spell
   * slot spell. Level 3 or less is countered; a higher one needs d20 + the counterspeller's Intelligence modifier against DC 10 + the spell's level.
   * The caster's action and slot are spent. Returns true when the spell fails.
   */
  function tryCounterspell(caster: Creature, level: number): boolean {
    const cs = all.find((o) => o !== caster && (o.resources['_counterspell']?.current ?? 0) > 0 && isAlive(o) && !isIncapacitated(o) && !noReaction(o) && areHostile(o, caster) && chebyshev(o.pos, caster.pos) <= 12 && nav.hasLineOfSight(o.pos, caster.pos));
    if (!cs) return false;
    (cs.resources['_counterspell'] as { current: number }).current -= 1;
    reactionUsed.add(cs.id);
    feature(cs, 'counterspell', 'Counterspell', { targetId: caster.id });
    if (level > 3 && rng.int(1, 20) + abilityMod(cs.abilities.int) < 10 + level) {
      log(`${cs.name} tries to counter your spell, but it fails.`);
      return false;
    }
    log(caster.faction === 'player' ? `${cs.name} counters your spell!` : `${cs.name} counters ${caster.name}'s spell!`);
    return true;
  }

  function castShield(t: Creature): void {
    const a = t.actions.find((x) => x.effects?.includes('shield')) as ActionDef;
    if (a.slot) {
      const level = lowestSlot(t.resources, a.slot.level);
      if (level !== null) spendSlot(t.resources, level);
    } else {
      const uses = a.uses as NonNullable<ActionDef['uses']>;
      (t.resources[uses.resource] as { current: number }).current -= uses.amount;
    }
    reactionUsed.add(t.id);
    shielded.add(t.id);
    t.ac += 5;
    feature(t, 'shield', 'Shield', { amount: 5 });
    log(t.faction === 'enemy' ? `${t.name} raises a shimmering shield.` : `${t.name} casts Shield! (+5 AC until the start of their next turn)`);
  }

  function wakeSleeper(t: Creature): void {
    const sl = sleepers.get(t.id);
    if (!sl) return;
    for (const cond of t.conditions.filter((x) => x.sourceId === sl.by && (x.condition === 'incapacitated' || x.condition === 'unconscious'))) removeCondition(t, cond);
    sleepers.delete(t.id);
    log(`${t.name} wakes up.`);
  }

  function nearestHostiles(att: Creature, a: ActionDef, except: Creature[], max: number): Creature[] {
    return targetsFor(att, a)
      .map((id) => byId.get(id) as Creature)
      .filter((o) => !except.includes(o))
      .sort((x, y) => chebyshev(att.pos, x.pos) - chebyshev(att.pos, y.pos))
      .slice(0, max);
  }

  function castMagicMissile(att: Creature, a: ActionDef, tgt: Creature): void {
    const dice = a.damage?.[0] ?? { dice: '1d4+1', type: 'force' as DamageType };
    let target = tgt;
    const darts = 3 + parseInt(fxVal(a, 'extraDarts') ?? '0', 10);
    for (let dart = 0; dart < darts; dart++) {
      if (!isAlive(target)) {
        // All remaining darts go to the nearest other enemy in range.
        const next = nearestHostiles(att, a, [], 1)[0];
        if (!next) return;
        target = next;
      }
      dealDamage(target, rollDice(rng, dice.dice).total, dice.type, att.id, false);
    }
  }

  /**
   * The creatures a single-target control spell reaches besides its chosen one (`extraTargets:N`, from the slot level above the spell's own). The
   * hero's side picks the most dangerous in reach (what hits hardest per turn), a monster the nearest.
   */
  function extraTargets(att: Creature, a: ActionDef, tgt: Creature, base = 0): Creature[] {
    const n = base + parseInt(fxVal(a, 'extraTargets') ?? '0', 10);
    if (n <= 0) return [];
    const pool = targetsFor(att, a)
      .map((id) => byId.get(id) as Creature)
      .filter((o) => o !== tgt && !(a.effects?.includes('humanoidOnly') && !isHumanoid(o)));
    if (att.faction === 'enemy') return pool.sort((x, y) => chebyshev(att.pos, x.pos) - chebyshev(att.pos, y.pos)).slice(0, n);
    const threat = (o: Creature): number => Math.max(0, ...o.actions.map((x) => (x.damage ?? []).reduce((t, p) => t + averageDice(p.dice), 0) * (x.multiattack ? x.multiattack.length : 1)));
    return pool.sort((x, y) => threat(y) - threat(x) || chebyshev(att.pos, x.pos) - chebyshev(att.pos, y.pos)).slice(0, n);
  }

  function castBane(att: Creature, a: ActionDef, tgt: Creature): void {
    const save = a.save as NonNullable<ActionDef['save']>;
    const targets = [tgt, ...extraTargets(att, a, tgt, 2)];
    const hit: Creature[] = [];
    beginConcentration(att, a, a.name, () => {
      for (const t of hit) {
        const m = rollMods.get(t.id);
        if (m) m.bane = false;
      }
    });
    for (const t of targets) {
      if (rollSave(t, save.ability, save.dc)) continue;
      const m = rollMods.get(t.id) ?? { bless: false, bane: false };
      m.bane = true;
      rollMods.set(t.id, m);
      hit.push(t);
      log(`${t.name} is baned: -1d4 on attack rolls and saving throws.`);
    }
  }

  function castCommand(att: Creature, a: ActionDef, tgt: Creature): void {
    const save = a.save as NonNullable<ActionDef['save']>;
    // Cast at a higher slot level it reaches one more creature per level (an undead one never obeys).
    for (const t of [tgt, ...extraTargets(att, a, tgt)]) {
      if (MONSTERS.find((m) => m.id === t.defId)?.type === 'undead' && t !== tgt) continue;
      if (rollSave(t, save.ability, save.dc)) continue;
      commanded.add(t.id);
      log(`${t.name} is commanded: Grovel!`);
    }
  }

  /** A held creature is back to normal: the flags go, a dominated one changes sides again, a banished one reappears (in its cell, or the nearest free one). */
  function releaseHold(t: Creature, byId: string, why: string): void {
    const h = holds.get(t.id);
    if (!h || h.by !== byId) return;
    if (h.kind === 'left') return;
    holds.delete(t.id);
    for (const x of t.conditions.filter((k) => k.condition === 'charmed' && k.sourceId === byId)) removeCondition(t, x);
    if (h.kind === 'suggestion') {
      delete t.resources['_suggested'];
      log(`${t.name} shakes off the suggestion${why ? ` (${why})` : ''}.`);
    } else if (h.kind === 'dominate') {
      delete t.resources[DOMINATED_FLAG];
      t.faction = h.faction;
      log(`${t.name} breaks free${why ? ` (${why})` : ''}.`);
    } else {
      delete t.resources['_banished'];
      delete t.away;
      if (t.dead || t.hp <= 0) return;
      const free = (p: GridPos): boolean => nav.inBounds(p) && nav.isWalkable(p) && occupiedBy(p, t.id) === undefined;
      if (!free(t.pos)) t.pos = summonCells(nav, t.pos, 1, (p) => occupiedBy(p, t.id) !== undefined)[0] ?? t.pos;
      emit({ type: 'join', creatureId: t.id, at: { x: t.pos.x, y: t.pos.y }, creature: t });
      log(`${t.name} returns.`);
    }
  }

  /** A creature under Suggestion reached the way out: it leaves the dungeon for good (out of the fight like the banished; defeated when the fight ends). */
  function leaveDungeon(t: Creature): void {
    const h = holds.get(t.id);
    if (!h || h.kind !== 'suggestion') return;
    h.kind = 'left';
    delete t.resources['_suggested'];
    t.away = true;
    t.resources['_banished'] = flagPool('left');
    endConcentration(t, 'left');
    emit({ type: 'escape', creatureId: t.id, kind: 'banish', at: { x: t.pos.x, y: t.pos.y } });
    log(`${t.name} leaves the dungeon.`);
  }

  /** Damage ends or tests a hold: Suggestion ends when the caster's side deals it; a dominated creature repeats its save (SRD: whenever it takes damage). */
  function holdOnDamage(target: Creature, sourceId: string | undefined): void {
    const h = holds.get(target.id);
    if (!h) return;
    const caster = byId.get(h.by);
    if (h.kind === 'suggestion') {
      const src = sourceId !== undefined ? byId.get(sourceId) : undefined;
      // SRD 5.2: only damage from the caster or the caster's allies ends it (a hit on another foe does not).
      if (src && caster && areAllies(src, caster)) releaseHold(target, h.by, 'it was hurt');
    } else if (h.kind === 'dominate' && caster) {
      if (rollSave(target, h.ability, h.dc, 'charmed', { magical: true, vs: caster })) releaseHold(target, h.by, 'it was hurt');
    }
  }

  /** The fight is over: a banished creature is gone for good, a dominated one is defeated (HOUSE RULE; no body for the banished). */
  function settleHolds(): void {
    for (const [id, h] of [...holds]) {
      const t = byId.get(id);
      holds.delete(id);
      if (!t || t.dead) continue;
      delete t.resources['_suggested'];
      if (h.kind === 'dominate') {
        delete t.resources[DOMINATED_FLAG];
        t.faction = h.faction;
      }
      // HOUSE RULE: a creature still under Suggestion when the fight ends is out of reach, on its way out of the dungeon: gone like one that left.
      if (h.kind !== 'dominate') {
        delete t.resources['_banished'];
        delete t.away;
        t.hp = 0;
        t.dead = true;
        emit({ type: 'dismiss', creatureId: t.id, reason: 'fight', at: { x: t.pos.x, y: t.pos.y } });
      } else if (isAlive(t)) {
        t.hp = 0;
        t.dead = true;
        emit({ type: 'death', creatureId: t.id });
      }
    }
  }

  /**
   * Suggestion (2nd), Banishment (4th) and Dominate Beast / Person / Monster (4th, 5th, 8th), all concentration. A creature that fails its save (Wisdom, or
   * Charisma for Banishment; advantage against Dominate: it is being fought) is held until the concentration ends. Immunity to Charmed, Legendary Resistance
   * and the other save tricks count. HOUSE RULE: the suggestion is always "walk away from the fight"; the spells last the concentration or the fight, and when
   * the fight ends first a banished creature is gone for good and a dominated one is defeated.
   */
  function castHold(att: Creature, a: ActionDef, tgt: Creature, kind: 'suggestion' | 'banish' | 'dominate'): void {
    const caught: Creature[] = [];
    beginConcentration(att, a, a.name, () => {
      for (const t of caught) releaseHold(t, att.id, 'concentration ended');
    });
    for (const t of [tgt, ...(kind === 'banish' ? extraTargets(att, a, tgt) : [])]) if (holdOne(att, a, t, kind)) caught.push(t);
  }

  /** Mass Suggestion (6th, no concentration): up to twelve hostile creatures in the area, each with its own save, all sent for the way out. */
  function castMassSuggestion(att: Creature, a: ActionDef, targets: Creature[]): void {
    const picked = targets.filter((t) => !isObject(t)).sort((x, y) => chebyshev(att.pos, x.pos) - chebyshev(att.pos, y.pos)).slice(0, 12);
    for (const t of picked) holdOne(att, a, t, 'suggestion');
  }

  /** One creature meets a hold spell: the checks, the save, the effect. True when it took hold. */
  function holdOne(att: Creature, a: ActionDef, t: Creature, kind: 'suggestion' | 'banish' | 'dominate'): boolean {
    const save = a.save as NonNullable<ActionDef['save']>;
    const only = a.effects?.find((e) => e.startsWith('typeOnly:'))?.slice('typeOnly:'.length);
    if (!isAlive(t) || holds.has(t.id) || isObject(t)) return false;
    if (kind !== 'banish' && immuneTo(t, 'charmed', att)) {
      log(`${t.name} cannot be charmed.`);
      return false;
    }
    if ((only !== undefined && creatureType(t) !== only) || (a.effects?.includes('humanoidOnly') && !isHumanoid(t))) {
      log(`${a.name} has no effect on ${t.name}.`);
      return false;
    }
    const ok = rollSave(t, save.ability, save.dc, kind === 'banish' ? 'incapacitated' : 'charmed', { magical: true, vs: att, ...(kind === 'dominate' ? { forceAdv: true } : {}) });
    if (ok) {
      log(`${t.name} resists ${a.name}.`);
      return false;
    }
    holds.set(t.id, { kind, by: att.id, ability: save.ability, dc: save.dc, faction: t.faction });
    if (kind === 'banish') {
      endConcentration(t, 'banished');
      t.away = true;
      t.resources['_banished'] = flagPool('banished');
      emit({ type: 'escape', creatureId: t.id, kind: 'banish', at: { x: t.pos.x, y: t.pos.y } });
      log(`${t.name} vanishes.`);
      return true;
    }
    addCondition(t, { condition: 'charmed' }, att);
    if (kind === 'suggestion') {
      // The flag carries the way out (name 'exit', current x, max y), or 'away' when the floor has none.
      const ex = options.exit;
      t.resources['_suggested'] = { name: ex ? 'exit' : 'away', current: ex?.x ?? 0, max: ex?.y ?? 0, refresh: 'longRest' };
      log(`${t.name} heads for the way out.`);
    } else {
      t.resources[DOMINATED_FLAG] = flagPool('dominated');
      t.faction = att.faction === 'enemy' ? 'enemy' : 'ally';
      log(att.faction === 'enemy' ? `${t.name} turns on its allies.` : `${t.name} fights for you.`);
    }
    return true;
  }

  /**
   * Hypnotic Pattern: every hostile creature in the area that fails a Wisdom save is Incapacitated (and cannot move) for up to a minute, until it takes
   * damage (it wakes like a sleeper). Creatures immune to being charmed are not caught. Concentration.
   */
  function castHypnotic(att: Creature, a: ActionDef, targets: Creature[]): void {
    const save = a.save as NonNullable<ActionDef['save']>;
    const caught: Creature[] = [];
    beginConcentration(att, a, a.name, () => {
      for (const t of caught) if (sleepers.get(t.id)?.by === att.id) wakeSleeper(t);
    });
    for (const t of targets) {
      if (t.conditionImmunities.includes('charmed') || t.conditionImmunities.includes('incapacitated')) continue;
      if (rollSave(t, save.ability, save.dc, 'charmed', { magical: true })) continue;
      addCondition(t, { condition: 'incapacitated', rounds: a.applies?.rounds ?? 10 }, att);
      sleepers.set(t.id, { by: att.id, dc: save.dc, stage: 2 });
      caught.push(t);
      log(`${t.name} is lost in the pattern.`);
    }
  }

  /**
   * Power Word Kill (2024): a creature with 100 hit points or fewer dies (no roll, no save; resistances and immunities do not matter); with
   * more it takes 12d12 psychic damage. Temporary hit points do not count and are lost.
   */
  function castPowerWordKill(att: Creature, a: ActionDef, tgt: Creature): void {
    if (tgt.hp <= 100) {
      log(`${att.name} speaks a word of death. ${tgt.name} dies.`);
      tgt.tempHp = 0;
      const keep = { imm: tgt.immunities, res: tgt.resistances, vul: tgt.vulnerabilities };
      tgt.immunities = [];
      tgt.resistances = [];
      tgt.vulnerabilities = [];
      dealDamage(tgt, tgt.hp, 'psychic', att.id, false);
      tgt.immunities = keep.imm;
      tgt.resistances = keep.res;
      tgt.vulnerabilities = keep.vul;
      return;
    }
    const dmg = rollDice(rng, '12d12').total;
    log(`${att.name} speaks a word of death. ${tgt.name} is hammered for ${dmg} psychic damage.`);
    dealDamage(tgt, dmg, 'psychic', att.id, false);
  }

  /**
   * Power Word Stun (2024): a creature with 150 hit points or fewer is Stunned and repeats a Constitution save (the caster's DC) at the
   * end of each of its turns; with more, its speed is 0 until its next turn is over.
   */
  function castPowerWordStun(att: Creature, a: ActionDef, tgt: Creature): void {
    if (tgt.hp <= 150) {
      const dc = parseInt(fxVal(a, 'stunDc') ?? String(casterProfile(att).dc), 10);
      addCondition(tgt, { condition: 'stunned', saveEnds: { ability: 'con', dc } }, att);
      log(`${att.name} speaks a word of stunning. ${tgt.name} reels.`);
      return;
    }
    held.add(tgt.id);
    pwHold.add(tgt.id);
    if (tgt.id === turn.creatureId) turn.movementLeft = 0;
    log(`${att.name} speaks a word of stunning. ${tgt.name} is too strong to be stunned, but cannot move.`);
  }

  /** Power Word Heal (2024): all hit points back, and Charmed, Frightened, Paralyzed, Poisoned and Stunned end. */
  function castPowerWordHeal(att: Creature, a: ActionDef, tgt: Creature): void {
    if (!isAlive(tgt)) return;
    heal(tgt, String(Math.max(1, tgt.maxHp - tgt.hp)));
    for (const cond of [...tgt.conditions]) if (['charmed', 'frightened', 'paralyzed', 'poisoned', 'stunned'].includes(cond.condition)) removeCondition(tgt, cond);
    log(`${att.name} speaks a word of healing. ${tgt.name} is whole again.`);
  }

  function castSleep(att: Creature, a: ActionDef, targets: Creature[]): void {
    const save = a.save as NonNullable<ActionDef['save']>;
    const slept: Creature[] = [];
    beginConcentration(att, a, a.name, () => {
      for (const t of slept) if (sleepers.get(t.id)?.by === att.id) wakeSleeper(t);
    });
    for (const t of targets) {
      const type = MONSTERS.find((m) => m.id === t.defId)?.type;
      // Creatures that cannot be put to sleep (undead and constructs are immune to Exhaustion) pass automatically.
      if (type === 'undead' || type === 'construct' || t.conditionImmunities.includes('unconscious')) continue;
      if (rollSave(t, save.ability, save.dc)) continue;
      addCondition(t, { condition: 'incapacitated' }, att);
      sleepers.set(t.id, { by: att.id, dc: save.dc, stage: 1 });
      slept.push(t);
    }
  }

  /** Buff and utility spells on one creature (the caster or a friend). Returns true if the action was one. */
  /**
   * A timed consumable (a potion of heroism, of flying...) used in the fight: its passives apply from now on, to the hero's own numbers
   * and flags. (Ability-score passives take effect when the effect is carried into the next fight by `syncFromCreature`.)
   */
  function applyTimedUse(c: Creature, itemId: string): void {
    const def = getItem(itemId);
    if (!def?.consumable || def.consumable.effect !== 'timed') return;
    log(`${c.name} uses ${def.name}.`);
    c.resources[`_used_${itemId}`] = { name: 'used', current: 1, max: 0, refresh: 'longRest' };
    applyLive(c, def.consumable.passives);
    if (def.sharesWithCompanion) shareWithCompanion(c, def.consumable.passives);
    if (def.consumable.hover) for (const f of ['hover', 'ignore_fall', 'ignore_lava']) c.resources[`_${f}`] = { name: f, current: 1, max: 0, refresh: 'longRest' };
  }

  /**
   * Put a set of passives on a creature in the middle of a fight: a potion drunk now, or a buff spell cast on it (applyBuff).
   * Returns the function that takes them off again, for a spell that ends with its caster's concentration. (Ability-score
   * passives take effect when a potion's effect is carried into the next fight by `syncFromCreature`.)
   */
  function applyLive(c: Creature, passives: readonly PassiveEffect[]): () => void {
    const undo: Array<() => void> = [];
    const flag = (name: string, poolName: string = name): void => {
      const key = `_${name}`;
      if (c.resources[key] !== undefined) return;
      c.resources[key] = { name: poolName, current: 1, max: 0, refresh: 'longRest' };
      undo.push(() => delete c.resources[key]);
    };
    for (const p of passives) {
      if (p.type === 'acBonus') {
        c.ac += p.amount;
        undo.push(() => (c.ac -= p.amount));
      } else if (p.type === 'minimumAc') {
        const up = Math.max(0, p.ac - c.ac);
        c.ac += up;
        undo.push(() => (c.ac -= up));
      } else if (p.type === 'saveBonus') {
        c.resources['_saveBonus'] = { name: 'Save bonus', current: (c.resources['_saveBonus']?.current ?? 0) + p.amount, max: 0, refresh: 'longRest' };
        undo.push(() => ((c.resources['_saveBonus'] as { current: number }).current -= p.amount));
      } else if (p.type === 'resistance' && !c.resistances.includes(p.damageType)) {
        c.resistances.push(p.damageType);
        undo.push(() => (c.resistances = c.resistances.filter((t) => t !== p.damageType)));
      } else if (p.type === 'immunity' && !c.immunities.includes(p.damageType)) {
        c.immunities.push(p.damageType);
        undo.push(() => (c.immunities = c.immunities.filter((t) => t !== p.damageType)));
      } else if (p.type === 'conditionImmunity' && !c.conditionImmunities.includes(p.condition)) {
        c.conditionImmunities.push(p.condition);
        undo.push(() => (c.conditionImmunities = c.conditionImmunities.filter((t) => t !== p.condition)));
      } else if (p.type === 'speedBonus' || p.type === 'speedMultiplier') {
        const more = p.type === 'speedBonus' ? p.cells : c.speed * (p.factor - 1);
        c.speed += more;
        if (turn.creatureId === c.id) turn.movementLeft += more;
        undo.push(() => (c.speed -= more));
      } else if (p.type === 'critImmunity') flag('critImmunity');
      else if (p.type === 'displacement') {
        flag('displacement');
        displaced.add(c.id);
        undo.push(() => displaced.delete(c.id));
      } else if (p.type === 'ignoreHazard') flag(`ignore_${p.hazard}`);
      else if (p.type === 'bless') {
        if (!rollMods.get(c.id)?.bless) {
          rollMods.set(c.id, { ...(rollMods.get(c.id) ?? { bless: false, bane: false }), bless: true });
          undo.push(() => {
            const m = rollMods.get(c.id);
            if (m) m.bless = false;
          });
        }
      } else if (p.type === 'tempHp') c.tempHp = Math.max(c.tempHp, p.amount);
      else if (p.type === 'attackersDisadvantage') flag('blur');
      else if (p.type === 'wardVersus') for (const t of p.versus) flag(`ward_${t}`);
      else if (p.type === 'extraAttack') flag('hasteAttack');
      else if (p.type === 'attackAdvantage') flag('attackAdv');
      else if (p.type === 'freedom') {
        flag('freedom');
        // A grapple or restraint already on the bearer falls away at once.
        for (const cond of [...c.conditions]) if (cond.condition === 'grappled' || cond.condition === 'restrained') removeCondition(c, cond);
        slowed.delete(c.id);
      } else if (p.type === 'unseen') {
        if (c.resources['_unseen'] === undefined && !isRevealed(c)) {
          flag('unseen');
          feature(c, 'unseen', 'Invisible', {});
          undo.push(() => feature(c, 'unseenEnd', 'Visible again', {}));
        }
      } else if (p.type === 'deathWard') {
        deathWard.add(c.id);
        c.resources['_deathWard'] = { name: 'Death Ward', current: 1, max: 0, refresh: 'longRest' };
        undo.push(() => {
          deathWard.delete(c.id);
          delete c.resources['_deathWard'];
        });
      } else if (p.type === 'mirrorImage') {
        c.resources['_mirror'] = { name: 'Mirror Image', current: p.images, max: 0, refresh: 'longRest' };
        feature(c, 'mirrorImage', 'Mirror Image', { amount: p.images });
        undo.push(() => {
          delete c.resources['_mirror'];
          feature(c, 'mirrorImage', 'The duplicates fade', { amount: 0 });
        });
      } else if (p.type === 'polymorph') {
        const back = takeForm(c, p.monsterId, true, p.keepMind === true);
        if (back) undo.push(back);
      }
      else if (p.type === 'saveAdvantage') flag(`saveAdv_${p.ability}`);
      else if (p.type === 'bonusWeaponDice') flag('bonusDice', p.dice);
      else if (p.type === 'retaliate') flag('retaliate', `${p.dice}:${p.damageType}${p.name ? `:${p.name}` : ''}`);
      else if (p.type === 'attackRollPenalty') flag('bladeWard');
      else if (p.type === 'sizeUp') {
        if (c.resources['_enlarged'] === undefined) {
          flag('enlarged');
          feature(c, 'enlarge', 'Enlarged', {});
          undo.push(() => feature(c, 'enlargeEnd', 'Back to size', {}));
        }
      } else if (p.type === 'maxHpBonus') {
        const n = (p.flat ?? 0) + (p.perLevel ?? 0) * (c.level ?? 0);
        c.maxHp += n;
        c.hp += n;
        undo.push(() => {
          c.maxHp -= n;
          c.hp = Math.max(1, Math.min(c.hp, c.maxHp));
        });
      } else if (p.type === 'regeneration') {
        c.resources['_regen'] = { name: 'Regeneration', current: p.amount, max: 0, refresh: 'longRest' };
        undo.push(() => delete c.resources['_regen']);
      } else if (p.type === 'flight') for (const f of ['hover', 'ignore_fall', 'ignore_lava']) flag(f);
    }
    return () => {
      for (const u of undo.reverse()) u();
    };
  }

  /**
   * Polymorph: `c` takes the form of a monster. Its Armor Class, speed, ability scores, actions, traits, resistances,
   * size and look become the form's; it keeps its own hit points, name and side, and (when `fresh`) gains the form's hit
   * points as temporary hit points. Returns the function that restores the true form, which also runs by itself when
   * those temporary hit points are gone. Null if there is no such monster or `c` already wears a form.
   *
   * `keepMind` (Shapechange, HOUSE RULE): the hero keeps its own Intelligence, Wisdom and Charisma, the higher proficiency bonus,
   * its saving throw proficiencies and resistances (class features such as Fiendish Resilience), and the Channel Divinity actions.
   * It casts no spells in the form: spell actions are the hero's own and are replaced, and the riders that are spells (Hex,
   * Hunter's Mark) are switched off. The form's Constitution saves keep its concentration with advantage.
   */
  function takeForm(c: Creature, monsterId: string, fresh: boolean, keepMind = false): (() => void) | null {
    const def = formDef(monsterId);
    if (!def || trueForm.has(c.id)) return null;
    const form = instantiateMonster(def, c.id, c.pos);
    const keys = ['ac', 'speed', 'abilities', 'proficiencyBonus', 'saveProficiencies', 'size', 'actions', 'traits', 'resistances', 'vulnerabilities', 'immunities', 'conditionImmunities', 'visual', 'auras', 'riders'] as const;
    const own = Object.fromEntries(keys.map((k) => [k, c[k]]));
    const speedBefore = c.speed;
    Object.assign(c, Object.fromEntries(keys.filter((k) => k !== 'riders').map((k) => [k, form[k]])));
    if (keepMind) {
      const mine = own as Pick<Creature, 'abilities' | 'proficiencyBonus' | 'saveProficiencies' | 'resistances' | 'actions' | 'riders'>;
      c.abilities = { ...form.abilities, int: mine.abilities.int, wis: mine.abilities.wis, cha: mine.abilities.cha };
      c.proficiencyBonus = Math.max(mine.proficiencyBonus, form.proficiencyBonus);
      c.saveProficiencies = [...new Set([...mine.saveProficiencies, ...form.saveProficiencies])];
      c.resistances = [...new Set([...mine.resistances, ...form.resistances])];
      // The form's own innate spells (a Balor's Call Cinder Spirit and Power Word Kill) are spells too: none in the form.
      const formActions = form.actions.filter((a) => !a.effects?.includes('spell'));
      c.actions = [...formActions, ...mine.actions.filter((a) => a.uses?.resource === 'channelDivinity' && !a.effects?.includes('spell') && !formActions.some((f) => f.id === a.id))];
      if (mine.riders) c.riders = mine.riders.filter((r) => !r.def.spell);
      c.resources['_formMind'] = flagPool('formMind');
    }
    for (const k of Object.keys(form.resources)) if (c.resources[k] === undefined) c.resources[k] = form.resources[k] as Creature['resources'][string];
    c.resources['_polymorph'] = { name: monsterId, current: 1, max: 0, refresh: 'longRest' };
    if (fresh) c.tempHp = Math.max(c.tempHp, def.hp);
    if (turn.creatureId === c.id) turn.movementLeft = Math.max(0, turn.movementLeft + c.speed - speedBefore);
    feature(c, 'polymorph', `Becomes a ${def.name}`, {});
    log(`${c.name} takes the form of a ${def.name}.`);
    const back = (): void => {
      if (!trueForm.delete(c.id)) return;
      Object.assign(c, own);
      if (own['riders'] === undefined) delete c.riders;
      if (own['auras'] === undefined) delete c.auras;
      delete c.resources['_polymorph'];
      delete c.resources['_formMind'];
      feature(c, 'polymorphEnd', 'True form', {});
      log(`${c.name} returns to their own form.`);
    };
    trueForm.set(c.id, back);
    return back;
  }

  /**
   * A buff spell from the registry (src/data/buffs.ts), cast on `tgt` by an action carrying `buff:<id>`: the same effects a
   * potion of it gives. A concentration spell ends with the caster's concentration; the others last the fight.
   */
  function applyBuff(att: Creature, a: ActionDef, tgt: Creature, buffId: string): boolean {
    const def = getBuff(buffId);
    if (!def) return false;
    // `buffAllies:N` (Aura of Life): the caster and the living allies within N cells when it is cast.
    const reach = fxVal(a, 'buffAllies');
    // HOUSE RULE: the hero's companion is always in the aura (Aura of Life reaches it at any distance).
    const group =
      reach === undefined
        ? [tgt]
        : all.filter((o) => isAlive(o) && areAllies(o, att) && (chebyshev(o.pos, att.pos) <= parseInt(reach, 10) || (att.id === 'player' && o.id === 'companion')));
    const offs = group.map((o) => applyLive(o, def.passives));
    const off = (): void => offs.forEach((f) => f());
    // Fly (HOUSE RULE flight): the spell's flight is not Winged Boots' charge.
    if (buffId === 'fly') for (const o of group) {
      o.resources['_flySpell'] = { name: 'Fly', current: 1, max: 0, refresh: 'longRest' };
      offs.push(() => delete o.resources['_flySpell']);
    }
    // A Shapechange form is held up to an hour (3 fights): its round counter is long, like a summon's.
    const longForm = def.passives.some((p) => p.type === 'polymorph' && p.keepMind === true);
    if (def.concentration) beginConcentration(att, a, def.name, off, longForm ? 600 : undefined);
    for (const o of group) {
      feature(o, `buff:${def.id}`, def.name, { targetId: o.id });
      log(`${o.name} is under ${def.name}.`);
    }
    return true;
  }

  function applyBuffSpell(att: Creature, a: ActionDef, tgt: Creature): boolean {
    const fx = a.effects ?? [];
    const buff = fx.find((e) => e.startsWith('buff:'));
    if (buff) return applyBuff(att, a, tgt, buff.slice('buff:'.length));
    if (fx.includes('bless')) {
      // The SRD gives Bless to up to three creatures within 30 ft: the target and, when the hero casts it, its companion in range.
      const group = [tgt];
      const pet = att.id === 'player' ? byId.get('companion') : undefined;
      if (pet && pet !== tgt && isAlive(pet) && chebyshev(att.pos, pet.pos) <= 6) group.push(pet);
      // A monster blesses up to three of its side: the target and the two nearest friends within 30 ft.
      if (att.faction === 'enemy') {
        const near = all
          .filter((o) => o !== tgt && isAlive(o) && o.faction === 'enemy' && chebyshev(att.pos, o.pos) <= 6)
          .sort((x, y) => chebyshev(att.pos, x.pos) - chebyshev(att.pos, y.pos))
          .slice(0, 2);
        group.push(...near);
      }
      beginConcentration(att, a, a.name, () => {
        for (const o of group) {
          const m = rollMods.get(o.id);
          if (m) m.bless = false;
        }
      });
      for (const o of group) {
        const m = rollMods.get(o.id) ?? { bless: false, bane: false };
        m.bless = true;
        rollMods.set(o.id, m);
      }
      return true;
    }
    if (fx.includes('shieldOfFaith')) {
      beginConcentration(att, a, a.name, () => {
        tgt.ac -= 2;
      });
      tgt.ac += 2;
      return true;
    }
    if (fx.includes('aid')) {
      // HOUSE RULE: Aid lasts the fight (it is 8 hours in the SRD, but no state outlives a combat here). Up to three allies in 30 ft.
      const bonus = 5 + parseInt(fxVal(a, 'aidBonus') ?? '0', 10);
      const group = all
        .filter((o) => isAlive(o) && !o.downed && areAllies(o, att) && chebyshev(o.pos, att.pos) <= 6)
        .sort((x, y) => (x.id === tgt.id ? -1 : 0) - (y.id === tgt.id ? -1 : 0) || x.hp / x.maxHp - y.hp / y.maxHp)
        .slice(0, 3);
      for (const o of group) {
        o.maxHp += bonus;
        o.hp += bonus;
        o.resources['_aid'] = { name: 'Aid', current: (o.resources['_aid']?.current ?? 0) + bonus, max: 0, refresh: 'longRest' };
      }
      log(`${att.name} casts Aid: ${group.map((o) => o.name).join(', ')} gain ${bonus} maximum hit points.`);
      return true;
    }
    if (fx.includes('deathWard')) {
      deathWard.add(tgt.id);
      tgt.resources['_deathWard'] = { name: 'Death Ward', current: 1, max: 0, refresh: 'longRest' };
      log(`${tgt.name} is warded against death.`);
      return true;
    }
    if (fx.includes('protectionFromEnergy')) {
      const type = pickEnergyType(tgt);
      const off = applyLive(tgt, [{ type: 'resistance', damageType: type }]);
      beginConcentration(att, a, a.name, off);
      feature(tgt, 'buff:protection_from_energy', a.name, { targetId: tgt.id });
      log(`${tgt.name} resists ${type} damage.`);
      return true;
    }
    if (fx.includes('resistanceCantrip')) {
      const type = pickResistanceType(tgt);
      beginConcentration(att, a, a.name, () => {
        resistSpell.delete(tgt.id);
      });
      resistSpell.set(tgt.id, { type, lastKey: '' });
      log(`${tgt.name} is warded against ${type} damage.`);
      return true;
    }
    if (fx.includes('falseLife')) {
      const t = rollDice(rng, fxVal(a, 'tempHp') ?? '2d4+4').total;
      tgt.tempHp = Math.max(tgt.tempHp, t);
      log(`${tgt.name} gains ${tgt.tempHp} temp HP.`);
      return true;
    }
    if (fx.includes('mageArmor')) {
      tgt.ac = Math.max(tgt.ac, parseInt(fxVal(a, 'armorAc') ?? '0', 10));
      tgt.resources['_mageArmor'] = { name: 'Mage Armor', current: 1, max: 0, refresh: 'longRest' };
      log(`${tgt.name} is shrouded in Mage Armor.`);
      return true;
    }
    return false;
  }

  /**
   * Resistance picks its damage type automatically: the type of the last damage
   * the target took this fight, else the type its enemies deal the most of,
   * else slashing.
   */
  function pickResistanceType(tgt: Creature): DamageType {
    const last = lastDamageType.get(tgt.id);
    if (last) return last;
    const totals = new Map<DamageType, number>();
    for (const o of all) {
      if (!isAlive(o) || !areHostile(tgt, o)) continue;
      for (const act of o.actions) for (const p of act.damage ?? []) totals.set(p.type, (totals.get(p.type) ?? 0) + averageDice(p.dice));
    }
    let best: DamageType = 'slashing';
    let bestV = 0;
    for (const [t, v] of totals) {
      if (v > bestV) {
        best = t;
        bestV = v;
      }
    }
    return best;
  }

  /** Protection from Energy offers acid, cold, fire, lightning and thunder: the picked type of pickResistanceType when it is one of them, else the energy type the enemies deal most, else fire. */
  function pickEnergyType(tgt: Creature): DamageType {
    const energy: DamageType[] = ['acid', 'cold', 'fire', 'lightning', 'thunder'];
    const last = lastDamageType.get(tgt.id);
    if (last && energy.includes(last)) return last;
    const totals = new Map<DamageType, number>();
    for (const o of all) {
      if (!isAlive(o) || !areHostile(tgt, o)) continue;
      for (const act of o.actions) for (const p of act.damage ?? []) if (energy.includes(p.type)) totals.set(p.type, (totals.get(p.type) ?? 0) + averageDice(p.dice));
    }
    let best: DamageType = 'fire';
    let bestV = 0;
    for (const [t, v] of totals) {
      if (v > bestV) {
        best = t;
        bestV = v;
      }
    }
    return best;
  }

  /** Lesser Restoration (Blinded, Paralyzed or Poisoned; there is no Deafened condition) and Greater Restoration (Charmed or Petrified): one condition ends. */
  function castRestoration(att: Creature, a: ActionDef, tgt: Creature): void {
    const curable: Condition[] = a.effects?.includes('greaterRestoration') ? ['charmed', 'petrified'] : ['blinded', 'paralyzed', 'poisoned'];
    const cond = tgt.conditions.find((x) => curable.includes(x.condition));
    if (!cond) {
      log(`${a.name} finds nothing to end on ${tgt.name}.`);
      return;
    }
    removeCondition(tgt, cond);
    feature(att, 'restoration', a.name, { targetId: tgt.id });
    log(`${att.name} casts ${a.name}: ${tgt.name} is no longer ${cond.condition}.`);
  }

  function iceKnifeBurst(att: Creature, a: ActionDef, tgt: Creature): void {
    const dc = parseInt(fxVal(a, 'burstDc') ?? '10', 10);
    const dice = fxVal(a, 'burstDice') ?? '2d6';
    const cells = computeAreaCells(nav, att.pos, tgt.pos, 1, { shape: 'sphere', size: 1 });
    const hit = all.filter((o) => isAlive(o) && cells.some((p) => p.x === o.pos.x && p.y === o.pos.y));
    const dmg = rollDice(rng, dice).total;
    for (const t of hit) {
      if (!rollSave(t, 'dex', dc)) dealDamage(t, dmg, 'cold', att.id, false);
    }
  }

  // ------------------------------------------------------- action resolution

  /** Resolve one action against one target (not area, not multiattack). */
  /**
   * Forced movement (Shove, Push mastery, Thunderwave): up to `cells` cells in direction (dx, dy). It never provokes
   * opportunity attacks (it does not go through `doMove`). It stops at walls and creatures but NOT at a drop or lava:
   * a creature forced into one takes 1d6 per floor depth and climbs out prone (see `enterHazard`). Ice carries a
   * pushed creature one cell further. Returns true when the creature moved at all.
   */
  function forcedMove(tgt: Creature, source: Creature | undefined, dx: number, dy: number, cells: number): boolean {
    if (!isAlive(tgt)) return false;
    const origin = { x: tgt.pos.x, y: tgt.pos.y };
    const ignore = new Set(Object.keys(tgt.resources).filter((k) => k.startsWith('_ignore_')).map((k) => k.slice('_ignore_'.length)));
    const plan = planPush(nav, (p) => occupiedBy(p, tgt.id) !== undefined, origin, dx, dy, cells, { ignore });
    if (plan.path.length === 0 && !plan.obstacle) return false;
    // A creature forced across a trap's cell stops on it and sets it off (monsters avoid traps on their own, but not when shoved).
    const trapAt = plan.path.findIndex((p) => liveTrapAt(options.traps, p) !== undefined);
    if (trapAt >= 0) {
      const path = plan.path.slice(0, trapAt + 1);
      const last = path[path.length - 1] as GridPos;
      tgt.pos = { x: last.x, y: last.y };
      emit({ type: 'move', creatureId: tgt.id, path: path.map((p) => ({ x: p.x, y: p.y })) });
      const prev = path.length > 1 ? (path[path.length - 2] as GridPos) : origin;
      triggerTrap(tgt, liveTrapAt(options.traps, last) as TrapInstance, { x: last.x - prev.x, y: last.y - prev.y });
      return true;
    }
    if (plan.path.length > 0) {
      const last = plan.path[plan.path.length - 1] as GridPos;
      tgt.pos = { x: last.x, y: last.y };
      emit({ type: 'move', creatureId: tgt.id, path: plan.path.map((p) => ({ x: p.x, y: p.y })) });
    }
    if (plan.hazard) {
      enterHazard(tgt, source, plan.hazard.kind, plan.hazard.at, origin);
      return true;
    }
    // Counters: a shove that ends on a cracked tile, thin ice or inside a glowing vent's blast.
    if (hz && (plan.fragile || plan.vent)) {
      hz.stats.shoves += 1;
      if (source?.faction === 'enemy') hz.stats.monsterShoves += 1;
    }
    // Floor hazards: it ends on a cracked tile (the tile collapses, it falls) or thin ice (it breaks through).
    if (plan.fragile && isAlive(tgt)) {
      log(`${tgt.name} is pushed back.`);
      settleOnFragile(tgt, true, source, origin);
      return true;
    }
    // HOUSE RULE: a creature forced into shallow water is knocked Prone.
    if (plan.water && isAlive(tgt) && !hasCondition(tgt, 'prone')) {
      tgt.conditions.push(makeCondition('prone', null, source?.id));
      emit({ type: 'conditionAdded', creatureId: tgt.id, condition: 'prone' });
    }
    if (plan.obstacle) {
      slam(tgt, source, plan.obstacle.kind);
      return true;
    }
    log(plan.slid ? `${tgt.name} slides across the ice.` : plan.water ? `${tgt.name} is pushed into the water and falls.` : `${tgt.name} is pushed back.`);
    return true;
  }

  /**
   * HOUSE RULE: a creature pushed against fire or spikes stops short and is slammed: 1d6 per TWO floor depths (minimum
   * 1d6), fire or piercing. Events: a `feature` 'slam' (amount = the damage) and then the `damage` event. No rider.
   */
  function slam(tgt: Creature, source: Creature | undefined, kind: 'fire' | 'spikes'): void {
    const dice = slamDice(depth);
    const amount = rollDice(rng, `${dice}d6`).total;
    feature(tgt, 'slam', 'Slammed!', { amount, ...(source ? { targetId: source.id } : {}) });
    log(kind === 'fire' ? `${tgt.name} is slammed into the flames!` : `${tgt.name} is slammed onto the spikes!`);
    dealDamage(tgt, amount, kind === 'fire' ? 'fire' : 'piercing', source?.id, false);
  }

  /**
   * HOUSE RULE (owner's decision): a creature forced into a pit ('fall', bludgeoning) or lava (fire) takes 1d6 per
   * floor depth, then climbs out onto the nearest free walkable cell to where it went in (ties: the cell it was
   * pushed from) and is Prone. If the damage kills it, it is gone. Events: `hazard`, `damage`, `conditionAdded`
   * prone, then a `move` whose path is the single cell it climbs out onto. Flying creatures are not exempt
   * (the data has no fly flag yet).
   */
  function enterHazard(tgt: Creature, source: Creature | undefined, kind: 'fall' | 'lava', at: GridPos, origin: GridPos): void {
    const h: GameEvent = { type: 'hazard', creatureId: tgt.id, hazard: kind, at: { x: at.x, y: at.y } };
    if (source) h.sourceId = source.id;
    emit(h);
    log(kind === 'fall' ? `${tgt.name} plunges into the chasm!` : `${tgt.name} is thrown into the lava!`);
    const def = MONSTERS.find((m) => m.id === tgt.defId);
    const minion = tgt.faction === 'enemy' && (def?.role === 'minion' || tgt.level < depth / 4);
    let amount = TERRAIN_TUNING.minionsDieInFall && minion ? tgt.hp + tgt.tempHp + 999 : rollDice(rng, `${fallDice(depth, kind === 'fall' ? 'fall' : 'lava')}d6`).total;
    // Whiskerfolk Soft Landing: half damage from a fall (lava is not a fall).
    if (kind === 'fall' && hasFlag(tgt, 'softLanding')) {
      amount = Math.floor(amount / 2);
      feature(tgt, 'softLanding', 'Soft Landing', {});
    }
    dealDamage(tgt, amount, kind === 'fall' ? 'bludgeoning' : 'fire', source?.id, false);
    if (!isAlive(tgt)) return;
    if (TERRAIN_TUNING.fallsTakeTurn) {
      // Experiment: out of the fight until the end of its next turn (prone on arrival), then it climbs out.
      tgt.conditions = tgt.conditions.filter((x) => x.condition !== 'prone');
      tgt.conditions.push(makeCondition('prone', null, source?.id));
      emit({ type: 'conditionAdded', creatureId: tgt.id, condition: 'prone' });
      pitted.set(tgt.id, { at: { x: at.x, y: at.y }, origin: { x: origin.x, y: origin.y } });
      tgt.pos = { x: -50, y: -50 };
      log(`${tgt.name} is stuck in the pit.`);
      return;
    }
    const out = climbOutCell(nav, (p) => occupiedBy(p, tgt.id) !== undefined, at, origin, hz ? (p) => hz.fragileAt(p) !== null : undefined);
    if (!out) {
      // Nowhere to climb: it is lost.
      tgt.hp = 0;
      tgt.dead = true;
      emit({ type: 'death', creatureId: tgt.id });
      return;
    }
    tgt.conditions = tgt.conditions.filter((x) => x.condition !== 'prone');
    tgt.conditions.push(makeCondition('prone', null, source?.id));
    emit({ type: 'conditionAdded', creatureId: tgt.id, condition: 'prone' });
    tgt.pos = { x: out.x, y: out.y };
    emit({ type: 'move', creatureId: tgt.id, path: [{ x: out.x, y: out.y }] });
  }

  /**
   * Hopling Spring Away (reaction, automatic): hit by a melee attack and left below half its hit points, once per short rest,
   * the hopling hops up to 10 ft (2 cells) away from the attacker without provoking.
   */
  function springAway(tgt: Creature, att: Creature): void {
    const pool = tgt.resources['springAway'];
    if (!pool || pool.current <= 0 || !isAlive(tgt) || tgt.downed || isIncapacitated(tgt) || noReaction(tgt) || tgt.hp * 2 >= tgt.maxHp || speedOf(tgt) <= 0) return;
    if (hasCondition(tgt, 'grappled') || hasCondition(tgt, 'restrained')) return;
    const free = (p: GridPos): boolean =>
      nav.inBounds(p) && nav.isWalkable(p) && nav.hazardAt(p) === 'none' && occupiedBy(p, tgt.id) === undefined && liveTrapAt(options.traps, p) === undefined && !(hz && hz.fragileAt(p) !== null);
    let best: { path: GridPos[]; d: number } | undefined;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dy = -2; dy <= 2; dy++) {
        const dest = { x: tgt.pos.x + dx, y: tgt.pos.y + dy };
        const d = chebyshev(dest, att.pos);
        if (d <= chebyshev(tgt.pos, att.pos) || !free(dest)) continue;
        let path: GridPos[] | undefined;
        if (chebyshev(dest, tgt.pos) === 1) path = Number.isFinite(nav.stepCost(tgt.pos, dest)) ? [dest] : undefined;
        else {
          for (let mx = -1; mx <= 1 && !path; mx++) {
            for (let my = -1; my <= 1 && !path; my++) {
              const mid = { x: tgt.pos.x + mx, y: tgt.pos.y + my };
              if ((mx === 0 && my === 0) || chebyshev(mid, dest) !== 1 || !free(mid)) continue;
              if (Number.isFinite(nav.stepCost(tgt.pos, mid)) && Number.isFinite(nav.stepCost(mid, dest)) && stepFor(tgt, tgt.pos, mid) + stepFor(tgt, mid, dest) <= SPRING_AWAY_CELLS) path = [mid, dest];
            }
          }
        }
        if (path && (!best || d > best.d || (d === best.d && path.length < best.path.length))) best = { path, d };
      }
    }
    if (!best) return;
    pool.current -= 1;
    reactionUsed.add(tgt.id);
    tgt.pos = { x: best.path[best.path.length - 1]!.x, y: best.path[best.path.length - 1]!.y };
    emit({ type: 'move', creatureId: tgt.id, path: best.path.map((p) => ({ x: p.x, y: p.y })) });
    feature(tgt, 'springAway', 'Spring Away', { targetId: att.id });
    log(`${tgt.name} springs away from ${att.name}.`);
  }

  /** Push a Large-or-smaller target up to 10 ft straight away (Push mastery, Thunderwave). */
  function pushTarget(att: Creature, tgt: Creature): void {
    if (tgt.size === 'huge') return;
    forcedMove(tgt, att, Math.sign(tgt.pos.x - att.pos.x), Math.sign(tgt.pos.y - att.pos.y), 2);
  }

  /** The save a shoved creature makes: its better of Strength and Dexterity, against 8 + the shover's Strength modifier + proficiency. */
  function shoveSave(att: Creature, tgt: Creature): { ability: Ability; dc: number; failChance: number; help: boolean } {
    const dc = 8 + abilityMod(att.abilities.str) + att.proficiencyBonus;
    const outs = modOutcomes(tgt);
    // Experiment (TERRAIN_TUNING.shoveHelpAdvantage): with an ally of the shover next to the target, or the target Prone, the save has disadvantage.
    const help = TERRAIN_TUNING.shoveHelpAdvantage && (hasCondition(tgt, 'prone') || all.some((o) => o !== att && o !== tgt && isAlive(o) && !isIncapacitated(o) && areAllies(att, o) && chebyshev(o.pos, tgt.pos) <= 1));
    const modeOf = (ab: Ability): RollMode => {
      const m = saveMode(tgt, ab);
      return help ? (m === 'advantage' ? 'normal' : 'disadvantage') : m;
    };
    const succeed = (ab: Ability): number =>
      autoFailsSave(tgt, ab) ? 0 : outs.reduce((t, k) => t + d20Probability(modeOf(ab), singleSaveProbability(saveBonus(tgt, ab) + k, dc)), 0) / outs.length;
    const str = succeed('str');
    const dex = succeed('dex');
    return dex > str ? { ability: 'dex', dc, failChance: 1 - dex, help } : { ability: 'str', dc, failChance: 1 - str, help };
  }

  /** Shove (SRD Unarmed Strike): the target saves (its better of STR/DEX) or is pushed 5 ft or knocked Prone. */
  function resolveShove(att: Creature, a: ActionDef, tgt: Creature): void {
    const { ability, dc, help } = shoveSave(att, tgt);
    const ok = rollSave(tgt, ability, dc, undefined, help ? { forceDis: true } : {});
    if (ok) {
      log(`${tgt.name} resists the shove.`);
      return;
    }
    if (a.effects?.includes('shove:trip')) {
      addCondition(tgt, { condition: 'prone' }, att);
      log(`${att.name} knocks ${tgt.name} prone.`);
      return;
    }
    if (!forcedMove(tgt, att, Math.sign(tgt.pos.x - att.pos.x), Math.sign(tgt.pos.y - att.pos.y), 1)) log(`${tgt.name} does not budge.`);
  }

  /** Scorching Ray: three spell attacks, each 2d6 fire, on one target or split among others when it falls. */
  function castScorchingRays(att: Creature, a: ActionDef, tgt: Creature): void {
    const single: ActionDef = { ...a, effects: (a.effects ?? []).filter((e) => e !== 'scorchingRays' && !e.startsWith('extraRays:') && !e.startsWith('beams:')) };
    let target = tgt;
    // Eldritch Blast: `beams:N` (one per 6 levels), the same loop as Scorching Ray's three rays.
    const beams = fxVal(a, 'beams');
    const rays = beams !== undefined ? parseInt(beams, 10) : 3 + parseInt(fxVal(a, 'extraRays') ?? '0', 10);
    for (let ray = 0; ray < rays; ray++) {
      if (!isAlive(target)) {
        const next = nearestHostiles(att, a, [], 1)[0];
        if (!next) return;
        target = next;
      }
      resolveOn(att, single, target, false, `${a.name} (ray ${ray + 1})`);
    }
  }

  /** Spirit Guardians: a concentration emanation around the caster that burns enemies at the start of their turns. */
  function castSpiritGuardians(att: Creature, a: ActionDef): void {
    const save = a.save as NonNullable<ActionDef['save']>;
    const part = (a.damage as NonNullable<ActionDef['damage']>)[0] as NonNullable<ActionDef['damage']>[number];
    const size = a.targeting.kind === 'point' ? a.targeting.area.size : 3;
    beginConcentration(att, a, a.name, () => {
      auras.delete(att.id);
    });
    auras.set(att.id, { radius: size, dc: save.dc, dice: part.dice, type: part.type });
  }

  const emanationSpec = (a: ActionDef, kind: Emanation['kind'], radius: number): Emanation => {
    const save = a.save as NonNullable<ActionDef['save']>;
    const part = (a.damage as NonNullable<ActionDef['damage']>)[0] as NonNullable<ActionDef['damage']>[number];
    return { kind, name: a.name, radius, dc: save.dc, dice: part.dice, type: part.type, ability: save.ability, half: save.halfOnSave === true };
  };

  /** One creature's save against an emanation, at most once per turn. Only enemies of the owner are forced. */
  function emanationStrike(owner: Creature, e: Emanation, c: Creature, why: string): void {
    if (!isAlive(owner) || !isAlive(c) || !areHostile(owner, c)) return;
    const key = `${owner.id}|${c.id}`;
    if (emanationHit.get(key) === turnKey()) return;
    if (e.kind === 'elemental') return spiritStrike(owner, e, c, why);
    emanationHit.set(key, turnKey());
    log(`${c.name} ${why} ${owner.name}'s ${e.name}.`);
    feature(owner, e.kind === 'pack' ? 'packStrikes' : 'beingsStrike', e.kind === 'pack' ? 'Pack' : 'Spirits', { targetId: c.id });
    const ok = rollSave(c, e.ability, e.dc, undefined, { magical: true });
    const amount = rollDice(rng, e.dice).total;
    const dmg = ok ? (e.half ? Math.floor(amount / 2) : 0) : amount;
    if (dmg > 0) dealDamage(c, dmg, e.type, owner.id, false);
  }

  const centreOf = (owner: Creature, e: Emanation): GridPos => e.pos ?? owner.pos;
  const ringCovers = (centre: GridPos, e: Emanation, p: GridPos): boolean => chebyshev(centre, p) <= e.radius;

  /** Conjure Woodland Beings: a 10-foot emanation that follows the caster, plus Disengage as a bonus action while it lasts. */
  function castConjureWoodlandBeings(att: Creature, a: ActionDef): void {
    const e = emanationSpec(a, 'beings', a.targeting.kind === 'point' ? a.targeting.area.size : 2);
    const disId = 'conjure_disengage';
    beginConcentration(att, a, a.name, () => {
      emanations.delete(att.id);
      att.actions = att.actions.filter((x) => x.id !== disId);
    });
    emanations.set(att.id, e);
    if (!att.actions.some((x) => x.id === disId)) {
      att.actions.push({
        id: disId,
        name: 'Disengage (Spirits)',
        description: 'Bonus action: your movement does not provoke opportunity attacks this turn.',
        icon: 'disengage',
        cost: 'bonus',
        targeting: { kind: 'self' },
        effects: ['disengage'],
      });
    }
    feature(att, 'woodlandBeings', 'Spirits', {});
  }

  /** Conjure Animals: the spectral pack appears at the chosen cell. */
  function castConjureAnimals(att: Creature, a: ActionDef, at: GridPos): void {
    const e = emanationSpec(a, 'pack', a.targeting.kind === 'point' ? a.targeting.area.size : 2);
    e.pos = { x: at.x, y: at.y };
    beginConcentration(att, a, a.name, () => {
      emanations.delete(att.id);
      emit({ type: 'feature', creatureId: att.id, id: 'packEnd', label: 'Pack fades', at: e.pos as GridPos });
    });
    emanations.set(att.id, e);
    emit({ type: 'feature', creatureId: att.id, id: 'packAppears', label: 'Pack', at: e.pos });
    log(`${att.name} conjures a spectral pack at (${at.x},${at.y}).`);
  }

  /**
   * Conjure Elemental (HOUSE RULE: a Druid and Wizard spell in the SRD, given to the Ranger). The spirit is an intangible marker on the
   * grid (it blocks nothing and cannot be attacked). A creature that enters within 5 ft of it or starts its turn there saves (DEX) if
   * the spirit holds no one: on a fail it takes 8d8 and is Restrained until the spell ends. The held creature repeats the save at the
   * start of each of its turns: fail 4d8, success it is free.
   */
  const ELEMENTS: { name: string; type: DamageType }[] = [
    { name: 'Fire', type: 'fire' },
    { name: 'Air', type: 'lightning' },
    { name: 'Water', type: 'cold' },
    { name: 'Earth', type: 'thunder' },
  ];

  /** The element the fight's enemies resist least (ties: fire, lightning, cold, thunder). */
  function chooseElement(att: Creature): { name: string; type: DamageType } {
    const foes = all.filter((o) => isAlive(o) && areHostile(att, o));
    let best = ELEMENTS[0] as { name: string; type: DamageType };
    let bestScore = -1;
    for (const el of ELEMENTS) {
      const score = foes.reduce((n, f) => n + typeFactor(f, el.type), 0);
      if (score > bestScore + 1e-9) {
        best = el;
        bestScore = score;
      }
    }
    return best;
  }

  function castConjureElemental(att: Creature, a: ActionDef, at: GridPos): void {
    const el = chooseElement(att);
    const e = emanationSpec(a, 'elemental', 1);
    e.type = el.type;
    e.repeatDice = `${Math.max(1, parseDice(e.dice).count - 4)}d8`;
    e.label = `${el.name} spirit`;
    e.pos = { x: at.x, y: at.y };
    beginConcentration(att, a, a.name, () => {
      emanations.delete(att.id);
      releaseHeld(att, e);
      emit({ type: 'feature', creatureId: att.id, id: 'spiritEnd', label: `${e.label} fades`, at: e.pos as GridPos });
    });
    emanations.set(att.id, e);
    emit({ type: 'feature', creatureId: att.id, id: 'spiritAppears', label: e.label, at: e.pos });
    log(`${att.name} conjures a ${(e.label ?? 'spirit').toLowerCase()} at (${at.x},${at.y}).`);
  }

  /** The spirit lets go of the creature it holds (spell over, saved, or dead). */
  function releaseHeld(owner: Creature, e: Emanation): void {
    const held = e.heldId !== undefined ? byId.get(e.heldId) : undefined;
    e.heldId = undefined;
    if (!held) return;
    const cond = held.conditions.find((x) => x.condition === 'restrained' && x.sourceId === owner.id);
    if (cond) removeCondition(held, cond);
  }

  /** One creature meets the spirit: nothing while it holds someone; otherwise Dexterity save or 8d8 and Restrained. */
  function spiritStrike(owner: Creature, e: Emanation, c: Creature, why: string): void {
    const held = e.heldId !== undefined ? byId.get(e.heldId) : undefined;
    if (held && isAlive(held)) return;
    e.heldId = undefined;
    emanationHit.set(`${owner.id}|${c.id}`, turnKey());
    log(`${c.name} ${why} ${owner.name}'s ${(e.label ?? 'spirit').toLowerCase()}.`);
    feature(owner, 'spiritStrikes', e.label ?? 'Spirit', { targetId: c.id });
    const ok = rollSave(c, e.ability, e.dc, 'restrained', { magical: true, heavy: averageDice(e.dice) });
    if (ok) return;
    dealDamage(c, rollDice(rng, e.dice).total, e.type, owner.id, false);
    if (!isAlive(c)) return;
    addCondition(c, { condition: 'restrained' }, owner);
    if (hasCondition(c, 'restrained')) e.heldId = c.id;
  }

  /** Start of the held creature's turn: the repeat save (fail 4d8, success it is free). */
  function spiritRepeatSave(c: Creature): void {
    for (const [ownerId, e] of [...emanations]) {
      if (e.kind !== 'elemental' || e.heldId !== c.id) continue;
      const owner = byId.get(ownerId);
      if (!owner || !isAlive(owner) || !isAlive(c)) continue;
      emanationHit.set(`${owner.id}|${c.id}`, turnKey());
      if (!hasCondition(c, 'restrained')) {
        e.heldId = undefined;
        continue;
      }
      const ok = rollSave(c, e.ability, e.dc, 'restrained', { magical: true });
      if (ok) {
        log(`${c.name} breaks free of ${owner.name}'s ${(e.label ?? 'spirit').toLowerCase()}.`);
        releaseHeld(owner, e);
      } else {
        log(`${c.name} is still held and takes more damage.`);
        dealDamage(c, rollDice(rng, e.repeatDice ?? '4d8').total, e.type, owner.id, false);
      }
    }
  }

  /** How dangerous an enemy is to the caster's side: boss and elite first, then level, then its best attack. */
  function threatOf(f: Creature): number {
    const role = roleOf(f);
    const hit = f.actions.reduce((m, x) => Math.max(m, (x.damage ?? []).reduce((n, p) => n + averageDice(p.dice), 0) * (x.multiattack ? 2 : 1)), 0);
    return (role === 'boss' ? 1000 : role === 'elite' ? 400 : 0) + f.level * 100 + hit;
  }

  /**
   * HOUSE RULE (the SRD lets the caster move the pack 30 ft when moving on its turn): the pack moves by itself, once per turn, up to
   * 6 cells toward the enemy cluster (the enemy with most enemies within the ring, then the nearest). It stops in an unoccupied
   * walkable cell and strikes every enemy it newly covers. It moves at the START of the caster's turn (`startTurn`). The Conjure
   * Elemental spirit moves the same way (see above).
   */
  function movePack(owner: Creature, e: Emanation): void {
    if (e.kind === 'beings' || !e.pos || e.movedKey === turnKey() || !isAlive(owner)) return;
    const foes = all.filter((o) => isAlive(o) && areHostile(owner, o));
    if (foes.length === 0) return;
    let best = foes[0] as Creature;
    let stop = 0;
    if (e.kind === 'elemental') {
      // HOUSE RULE (the SRD spirit does not move): it stays put while it holds a creature; otherwise it goes next to the most
      // dangerous enemy that is not already Restrained.
      const held = e.heldId !== undefined ? byId.get(e.heldId) : undefined;
      if (held && isAlive(held)) return;
      const free = foes.filter((f) => !hasCondition(f, 'restrained'));
      if (free.length === 0) return;
      const at = e.pos;
      best = free.reduce((b, f) => (threatOf(f) > threatOf(b) || (threatOf(f) === threatOf(b) && chebyshev(at, f.pos) < chebyshev(at, b.pos)) ? f : b));
      stop = 1;
    } else {
      let bestN = -1;
      for (const f of foes) {
        const n = foes.filter((o) => chebyshev(o.pos, f.pos) <= e.radius).length;
        if (n > bestN || (n === bestN && chebyshev(owner.pos, f.pos) < chebyshev(owner.pos, best.pos))) {
          best = f;
          bestN = n;
        }
      }
    }
    e.movedKey = turnKey();
    const from = e.pos;
    const path: GridPos[] = [];
    let cur = from;
    for (let i = 0; i < 6 && chebyshev(cur, best.pos) > stop; i++) {
      const dx = Math.sign(best.pos.x - cur.x);
      const dy = Math.sign(best.pos.y - cur.y);
      const tries = [{ x: cur.x + dx, y: cur.y + dy }, { x: cur.x + dx, y: cur.y }, { x: cur.x, y: cur.y + dy }];
      const next = tries.find((p) => (p.x !== cur.x || p.y !== cur.y) && nav.inBounds(p) && nav.isWalkable(p));
      if (!next) break;
      path.push(next);
      cur = next;
    }
    while (path.length > 0 && occupiedBy(cur)) {
      path.pop();
      cur = path[path.length - 1] ?? from;
    }
    if (cur.x === from.x && cur.y === from.y) return;
    e.pos = { x: cur.x, y: cur.y };
    if (e.kind === 'elemental') emit({ type: 'feature', creatureId: owner.id, id: 'spiritMoves', label: e.label ?? 'Spirit', at: e.pos });
    else emit({ type: 'feature', creatureId: owner.id, id: 'packMoves', label: 'Pack', at: e.pos });
    for (const f of foes) if (isAlive(f) && !ringCovers(from, e, f.pos) && ringCovers(e.pos, e, f.pos)) emanationStrike(owner, e, f, 'is caught by');
  }

  /** A creature just stepped from `from` to `to`: the ring entering it (an enemy walking in, or the caster walking over an enemy) strikes. */
  function emanationsOnStep(c: Creature, from: GridPos, to: GridPos): void {
    for (const [ownerId, e] of [...emanations]) {
      const owner = byId.get(ownerId);
      if (!owner || !isAlive(owner) || !isAlive(c)) continue;
      if (owner === c) {
        if (e.kind !== 'beings') continue;
        for (const f of all) if (isAlive(f) && areHostile(owner, f) && !ringCovers(from, e, f.pos) && ringCovers(to, e, f.pos)) emanationStrike(owner, e, f, 'is touched by');
      } else if (!ringCovers(centreOf(owner, e), e, from) && ringCovers(centreOf(owner, e), e, to)) {
        emanationStrike(owner, e, c, 'enters');
      }
    }
  }

  /** The damage a target takes from a save-based effect: Evasion (DEX saves) turns half into none and none into half. */
  function saveDamage(t: Creature, a: ActionDef, ok: boolean, amount: number): number {
    const half = a.save?.halfOnSave === true;
    if (half && a.save?.ability === 'dex' && hasFlag(t, 'evasion') && !isIncapacitated(t)) {
      feature(t, 'evasion', 'Evasion', { amount: ok ? amount : amount - Math.floor(amount / 2) });
      return ok ? 0 : Math.floor(amount / 2);
    }
    // Bulwark (feat): a successful Dexterity save against half damage takes none.
    if (ok && half && a.save?.ability === 'dex' && hasFlag(t, 'bulwarkSave') && !isIncapacitated(t)) {
      feature(t, 'bulwarkSave', 'Bulwark', { amount: Math.floor(amount / 2) });
      return 0;
    }
    return ok ? (half ? Math.floor(amount / 2) : 0) : amount;
  }

  /** Whether `att` can make the Cleave attack now: a second creature next to the first and within reach. */
  function cleaveTarget(att: Creature, a: ActionDef, first: Creature): Creature | undefined {
    if (cleaveUsed.get(att.id) === turnKey()) return undefined;
    return all
      .filter((o) => isAlive(o) && o !== first && areHostile(att, o) && chebyshev(o.pos, first.pos) <= 1 && inReach(att, a, o))
      .sort((x, y) => x.hp - y.hp)[0];
  }

  /**
   * HOUSE RULE (automation of Tactical Master, Fighter 9; the SRD lets the player choose): the mastery effects an attack uses. By
   * default the SMART choice: the weapon's own property unless Push would put the target in a hazard (a drop, lava, fire or spikes, or
   * water with allies at hand) and is worth more than the own property; a Graze weapon uses Sap. A hero flagged `_tacticalAuto` (the
   * naive scripted hero) keeps the old automation (the action's own effects: Graze becomes Sap). `note` is set when the replacement
   * differs from the weapon's own property (the 'tacticalMaster' feature event).
   */
  function tacticalMaster(att: Creature, a: ActionDef, tgt: Creature): { fx: string[]; note?: string } {
    const fx = a.effects ?? [];
    const own = fx.find((e) => e.startsWith('tmOwn:'));
    if (!own || !hasFlag(att, 'tacticalMaster') || hasFlag(att, 'tacticalAuto') || att.faction !== 'player' || chebyshev(att.pos, tgt.pos) > 1) return { fx };
    const [, kind, modText] = own.split(':');
    const mod = parseInt(modText ?? '0', 10);
    const stripped = fx.filter((e) => !e.startsWith('mastery:') && !e.startsWith('tmOwn:'));
    const ownTokens = kind === 'graze' ? [`mastery:graze:${mod}`] : fx.filter((e) => e.startsWith('mastery:'));
    let pushV = 0;
    if (tgt.size !== 'huge' && isAlive(tgt)) {
      const plan = planPush(nav, (p) => occupiedBy(p, tgt.id) !== undefined, tgt.pos, Math.sign(tgt.pos.x - att.pos.x), Math.sign(tgt.pos.y - att.pos.y), 2);
      const near = all.filter((o) => o !== tgt && isAlive(o) && areAllies(o, att) && chebyshev(o.pos, tgt.pos) <= 1).length;
      pushV = pushValue(plan, depth, tgt.hp, near, (ty) => typeFactor(tgt, ty), {});
    }
    const ownValue: Record<string, number> = { push: pushV, sap: 3, slow: 2, vex: 3, topple: 4, cleave: 3, graze: 2, nick: 0 };
    if (kind !== 'push' && pushV > (ownValue[kind as string] ?? 2)) return { fx: [...stripped, 'mastery:push'], note: 'Tactical Master: Push' };
    if (kind === 'graze') return { fx: [...stripped, 'mastery:sap'], note: 'Tactical Master: Sap' };
    return { fx: [...stripped, ...ownTokens] };
  }

  /** Every attack goes through here: the attack itself, then a Warden next to the attacker may answer an attack on one of its allies. */
  /** A creature's superiority dice: die size, save DC and how many are left (hidden pool `_superiority`, name "d8:14"). */
  function superiority(c: Creature): { pool: ResourcePool; die: string; dc: number } | undefined {
    const pool = c.resources['_superiority'];
    if (!pool || pool.current <= 0) return undefined;
    const [die, dc] = pool.name.split(':');
    return { pool, die: die ?? 'd8', dc: parseInt(dc ?? '', 10) || 10 };
  }

  /** Menacing Attack: whether this weapon hit spends a die (not on a target that is already frightened or cannot be). */
  function menacingDie(att: Creature, a: ActionDef, tgt: Creature): { pool: ResourcePool; die: string; dc: number } | undefined {
    if (!hasFlag(att, 'menacing') || !isWeaponLike(a) || !isAlive(tgt)) return undefined;
    if (hasCondition(tgt, 'frightened') || immuneTo(tgt, 'frightened', att)) return undefined;
    return superiority(att);
  }

  /** Stunning Strike: not on a target that is stunned, immune, or was stunned by this creature last round (no chained turn denial). */
  function stunWorthy(att: Creature, tgt: Creature): boolean {
    if (tgt.conditionImmunities.includes('stunned') || hasCondition(tgt, 'stunned') || hasCondition(tgt, 'paralyzed') || hasCondition(tgt, 'unconscious')) return false;
    return round - (stunnedLast.get(`${att.id}>${tgt.id}`) ?? -9) > 1;
  }

  /** Commander's Strike: the weapon attack `ally` would make as the ordered reaction, with its target and expected damage; null when it cannot. */
  function commandPick(commander: Creature, ally: Creature): { action: ActionDef; target: Creature; chance: number; expected: number } | null {
    const sup = superiority(commander);
    if (!sup || ally === commander || !isAlive(ally) || isIncapacitated(ally) || noReaction(ally) || hasCondition(ally, 'blinded')) return null;
    if (isFriendlySide(ally) !== isFriendlySide(commander) || chebyshev(ally.pos, commander.pos) > 6 || !nav.hasLineOfSight(ally.pos, commander.pos)) return null;
    let best: { action: ActionDef; target: Creature; chance: number; expected: number } | null = null;
    const dieAvg = (parseInt(sup.die.slice(1), 10) + 1) / 2;
    for (const a of ally.actions) {
      if (!a.attack || a.multiattack || a.cost !== 'action' || a.uses || a.slot || a.recharge !== undefined || a.targeting.kind !== 'creature' || a.targeting.friendly || !isWeaponLike(a)) continue;
      for (const id of targetsFor(ally, a)) {
        const t = byId.get(id) as Creature;
        const chance = chanceOf(a, ally, t) ?? 0;
        const expected = chance * ((a.damage ?? []).reduce((n, p) => n + averageDice(p.dice), 0) + dieAvg);
        if (!best || expected > best.expected) best = { action: a, target: t, chance, expected };
      }
    }
    return best;
  }

  /** Commander's Strike: the ally makes one weapon attack as a reaction, adding the superiority die to the damage. */
  function commandStrike(commander: Creature, ally: Creature): void {
    const sup = superiority(commander);
    const pick = commandPick(commander, ally);
    if (!sup || !pick) return;
    sup.pool.current -= 1;
    reactionUsed.add(ally.id);
    feature(commander, 'commandersStrike', "Commander's Strike", { targetId: ally.id });
    log(`${commander.name} orders ${ally.name} to strike.`);
    commandDie.set(ally.id, sup.die);
    try {
      resolveOn(ally, pick.action, pick.target, true);
    } finally {
      commandDie.delete(ally.id);
    }
  }

  function resolveOn(att: Creature, a: ActionDef, tgt: Creature, reaction = false, name: string = a.name): void {
    const before = tgt.hp + tgt.tempHp;
    resolveOnInner(att, a, tgt, reaction, name);
    // Summon Celestial, Defender's Radiant Mace: a hit gives a friend within 10 ft temporary hit points (the caster first, else the most hurt).
    const ward = a.effects ? fxVal(a, 'maceWard') : undefined;
    if (ward !== undefined && isAlive(att) && tgt.hp + tgt.tempHp < before) {
      const near = all.filter((o) => isAlive(o) && o !== att && areAllies(o, att) && !isObject(o) && chebyshev(o.pos, att.pos) <= 2);
      const pick = near.sort((x, y) => (summonerOf(att) === y.id ? 1 : 0) - (summonerOf(att) === x.id ? 1 : 0) || x.hp / x.maxHp - y.hp / y.maxHp)[0];
      if (pick) {
        const amount = rollDice(rng, ward).total;
        if (amount > pick.tempHp) {
          pick.tempHp = amount;
          feature(att, 'maceWard', 'Radiant Mace', { targetId: pick.id, amount });
          log(`${att.name}'s Radiant Mace gives ${pick.name} ${amount} temporary hit points.`);
        }
      }
    }
    // Summon Fiend, Yugoloth's Claws: right after the attack it may teleport up to 30 ft to an open space it can see.
    if (a.effects?.includes('teleportAfter') && isAlive(att)) fiendTeleport(att);
    if (a.attack && !reaction && isAlive(att) && areHostile(att, tgt)) wardenCover(att, tgt);
  }

  /**
   * Fiendish Teleportation (Yugoloth): when it has no foe next to it, or is hemmed in by two or more, it teleports (up to 30 ft, a space it
   * can see) next to the weakest foe that has the fewest other foes around it.
   */
  function fiendTeleport(c: Creature): void {
    const foes = all.filter((o) => isAlive(o) && areHostile(c, o) && !isObject(o));
    if (foes.length === 0) return;
    const adjacent = (p: GridPos): number => foes.filter((o) => chebyshev(o.pos, p) <= 1).length;
    const here = adjacent(c.pos);
    const hereWeakest = Math.min(...foes.filter((o) => chebyshev(o.pos, c.pos) <= 1).map((o) => o.hp), Infinity);
    let best: { p: GridPos; score: number } | undefined;
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        const p = { x: c.pos.x + dx, y: c.pos.y + dy };
        if ((dx === 0 && dy === 0) || !nav.inBounds(p) || !nav.isWalkable(p) || nav.hazardAt(p) !== 'none' || occupiedBy(p, c.id) || !nav.hasLineOfSight(c.pos, p)) continue;
        if (options.traps !== undefined && liveTrapAt(options.traps, p) !== undefined) continue;
        const n = adjacent(p);
        if (n === 0) continue;
        const weakest = Math.min(...foes.filter((o) => chebyshev(o.pos, p) <= 1).map((o) => o.hp));
        const score = weakest + n * 20;
        if (!best || score < best.score) best = { p, score };
      }
    }
    // Worth it: nothing next to it, hemmed in by two or more, or a much weaker foe to reach.
    if (!best || (here >= 2 && adjacent(best.p) >= here) || (here === 1 && best.score - 20 > hereWeakest * 0.6)) return;
    c.pos = { x: best.p.x, y: best.p.y };
    emit({ type: 'move', creatureId: c.id, path: [{ x: best.p.x, y: best.p.y }] });
    feature(c, 'fiendishTeleportation', 'Fiendish Teleportation', {});
    log(`${c.name} teleports.`);
  }

  /** Warden (feat): when a creature within reach attacks an ally of the Warden (not the Warden), the Warden's Reaction is a melee attack on it. */
  function wardenCover(att: Creature, tgt: Creature): void {
    for (const w of all) {
      if (w === att || w === tgt || !hasFlag(w, 'warden') || !isAlive(w) || isIncapacitated(w) || noReaction(w)) continue;
      if (!areHostile(att, w) || isFriendlySide(w) !== isFriendlySide(tgt)) continue;
      const oa = opportunityAction(w);
      if (!oa || oa.targeting.kind !== 'creature' || chebyshev(w.pos, att.pos) > oa.targeting.range) continue;
      reactionUsed.add(w.id);
      const label = `Warden (${oa.name})`;
      emit({ type: 'actionUsed', creatureId: w.id, actionId: oa.id, name: label, targetId: att.id });
      resolveOn(w, oa, att, true, label);
      return;
    }
  }

  /**
   * Bulwark (feat), once per turn after a melee weapon hit on the hero's own turn: the target (no more than one size larger) makes a
   * Strength save against 8 + Strength modifier + proficiency, or is knocked Prone, or pushed 5 ft. HOUSE RULE (automatic choice):
   * Prone by default; a push when it sends the target into a hazard or a trap, when the target is Prone already, or when the hero's
   * next attacks are ranged (a Prone target far away is harder to hit, and an adjacent one spoils the shot).
   */
  function bulwarkShove(att: Creature, tgt: Creature): void {
    if ((SIZE_RANK[tgt.size] ?? 2) > (SIZE_RANK[att.size] ?? 2) + 1) return;
    bulwarkUsed.set(att.id, turnKey());
    const dx = Math.sign(tgt.pos.x - att.pos.x);
    const dy = Math.sign(tgt.pos.y - att.pos.y);
    const plan = planPush(nav, (p) => occupiedBy(p, tgt.id) !== undefined, tgt.pos, dx, dy, 1);
    const near = all.filter((o) => o !== tgt && isAlive(o) && areAllies(o, att) && chebyshev(o.pos, tgt.pos) <= 1).length;
    const value = pushValue(plan, depth, tgt.hp, near, (ty) => typeFactor(tgt, ty), {});
    const trap = plan.path.some((c) => liveTrapAt(options.traps, c) !== undefined);
    const best = (ranged: boolean): number =>
      att.actions.filter((x) => x.attack && x.cost === 'action' && x.targeting.kind === 'creature' && x.targeting.melee !== ranged && x.id.startsWith('atk_')).reduce((m, x) => Math.max(m, (x.damage ?? []).reduce((t, p) => t + averageDice(p.dice), 0)), 0);
    const rangedNext = atk.open && atk.left > 0 && best(true) > best(false);
    const push = value > 4 || trap || hasCondition(tgt, 'prone') || rangedNext;
    feature(att, 'bulwark', push ? 'Bulwark: Push' : 'Bulwark: Prone', { targetId: tgt.id });
    const dc = 8 + abilityMod(att.abilities.str) + att.proficiencyBonus;
    if (rollSave(tgt, 'str', dc)) {
      log(`${tgt.name} holds its ground against ${att.name}'s shield.`);
      return;
    }
    if (push) {
      if (!forcedMove(tgt, att, dx, dy, 1)) log(`${tgt.name} does not budge.`);
    } else {
      addCondition(tgt, { condition: 'prone' }, att);
      log(`${att.name} bowls ${tgt.name} over with the shield.`);
    }
  }

  function resolveOnInner(att: Creature, a: ActionDef, tgt: Creature, reaction = false, name: string = a.name): void {
    const fx = a.effects ?? [];
    // Hold Person and its kin: only a humanoid can be held (the hero is one; a monster or companion by its stat block).
    if (fx.includes('humanoidOnly') && !isHumanoid(tgt)) {
      log(`${tgt.name} is not a humanoid: ${a.name} has no effect.`);
      return;
    }
    if (!a.attack) holdSpell(att, a);
    if (fx.includes('shove')) return resolveShove(att, a, tgt);
    if (fx.includes('scorchingRays') || fxVal(a, 'beams') !== undefined) return castScorchingRays(att, a, tgt);
    if (fx.includes('spiritGuardians')) return castSpiritGuardians(att, a);
    if (fx.includes('conjureWoodlandBeings')) return castConjureWoodlandBeings(att, a);
    if (fx.includes('magicMissile')) return castMagicMissile(att, a, tgt);
    if (fx.includes('suggestion')) return castHold(att, a, tgt, 'suggestion');
    if (fx.includes('banishment')) return castHold(att, a, tgt, 'banish');
    if (fx.includes('dominate')) return castHold(att, a, tgt, 'dominate');
    if (fx.includes('bane')) return castBane(att, a, tgt);
    if (fx.includes('command')) return castCommand(att, a, tgt);
    if (fx.includes('powerWordKill')) return castPowerWordKill(att, a, tgt);
    if (fx.includes('powerWordStun')) return castPowerWordStun(att, a, tgt);
    if (fx.includes('powerWordHeal')) return castPowerWordHeal(att, a, tgt);
    if (fx.includes('bestowCurse')) return castBestowCurse(att, a, tgt);
    if (fx.includes('chainLightning')) return castChainLightning(att, a, tgt);
    const timedUse = fx.find((e) => e.startsWith('timedUse:'));
    if (timedUse) return applyTimedUse(att, timedUse.slice('timedUse:'.length));
    if (fx.includes('lesserRestoration') || fx.includes('greaterRestoration')) return castRestoration(att, a, tgt);
    if (applyBuffSpell(att, a, tgt)) return;
    if (a.attack) {
      const catcher = interceptor(att, tgt, a);
      if (catcher) {
        if (!hasFlag(catcher, 'interceptFree')) reactionUsed.add(catcher.id);
        feature(catcher, 'interceptRanged', hasFlag(catcher, 'interceptFree') ? 'Missile Attraction' : 'Arrow-Catching Shield', { targetId: tgt.id });
        log(`${catcher.name}'s shield draws the shot meant for ${tgt.name}.`);
        tgt = catcher;
      }
      if (!reaction && markRides(att, a)) markTrigger(att, tgt, a);
      const outcome = rollAttack(att, tgt, a, reaction, name);
      const tm = tacticalMaster(att, a, tgt);
      const mfx = tm.fx;
      if (outcome === 'miss' || outcome === 'fumble') {
        // Studied Attacks (Fighter 13): after a miss, advantage on the next attack against that creature before the end of the next turn.
        if (hasFlag(att, 'studiedAttacks')) studied.set(att.id, { targetId: tgt.id, turnEnds: att.id === turn.creatureId ? 2 : 1 });
        // Weapon Mastery: Graze deals the ability modifier on a miss.
        const graze = mfx.find((e) => e.startsWith('mastery:graze:'));
        const first = a.damage?.[0];
        if (graze && first) {
          const mod = parseInt(graze.slice('mastery:graze:'.length), 10);
          if (mod > 0) dealDamage(tgt, mod, first.type, att.id, false);
        }
        if (fx.includes('iceKnifeBurst')) iceKnifeBurst(att, a, tgt);
        return;
      }
      const crit = outcome === 'crit';
      let dealt = 0;
      const orb = fx.includes('chromaticOrbChoice') ? chromaticOrbType(tgt) : undefined;
      if (orb) log(`${att.name} shapes a ${orb} orb.`);
      // Uncanny Dodge (reaction): the target halves the damage of one attack it can see.
      // Superior Hunter's Defense (Ranger 15) is simplified to the same reaction: halve one hit.
      const dodgeName = hasFlag(tgt, 'uncannyDodge') ? 'Uncanny Dodge' : hasFlag(tgt, 'superiorDefense') ? "Superior Hunter's Defense" : undefined;
      const dodge = dodgeName !== undefined && isAlive(tgt) && !isIncapacitated(tgt) && !noReaction(tgt);
      if (dodge) {
        reactionUsed.add(tgt.id);
        feature(tgt, 'uncannyDodge', dodgeName, { targetId: att.id });
        log(`${tgt.name} uses ${dodgeName} and halves the damage.`);
      }
      if (hasFlag(tgt, 'multiattackDefense')) multiDef.set(`${att.id}>${tgt.id}`, turnKey());
      // Pact of the Blade: the pact weapon deals the best of necrotic, psychic and radiant damage against this target (or its own type).
      const pactT = fx.includes('pactBlade') ? pactDamageType(tgt, a.damage?.[0]?.type ?? 'slashing') : undefined;
      const parts = rollParts(a, crit, att, orb ?? pactT);
      // Rage: extra damage on a melee weapon hit.
      if (isRaging(att) && parts[0] && isWeaponLike(a) && a.targeting.kind === 'creature' && a.targeting.melee) parts[0].amount += parseInt((att.resources['_rageDmg'] as { name: string }).name, 10) || 0;
      // Deflect Missiles (reaction): a ranged weapon hit loses 1d10 + bonus damage.
      const catchDice = tgt.resources['_deflect']?.name;
      if (catchDice && isRangedAttack(a) && isWeaponLike(a) && isAlive(tgt) && !isIncapacitated(tgt) && !noReaction(tgt)) {
        reactionUsed.add(tgt.id);
        let cut = rollDice(rng, catchDice).total;
        const was = cut;
        for (const part of parts) {
          const take = Math.min(part.amount, cut);
          part.amount -= take;
          cut -= take;
        }
        feature(tgt, 'deflectMissiles', 'Deflect Missiles', { targetId: att.id, amount: was });
        log(`${tgt.name} deflects the missile (-${was}).`);
      }
      // Heavy Hitter (feat): once per turn, a hit with a Heavy weapon adds the proficiency bonus.
      if (hasFlag(att, 'heavyHitter') && fx.includes('heavyWeapon') && heavyUsed.get(att.id) !== turnKey()) {
        heavyUsed.set(att.id, turnKey());
        if (parts[0]) parts[0].amount += att.proficiencyBonus;
        else parts.push({ type: 'bludgeoning', amount: att.proficiencyBonus });
        feature(att, 'heavyHitter', 'Heavy Hitter', { targetId: tgt.id, amount: att.proficiencyBonus });
      }
      // Item passives: dice against some creature types (slaying weapons) and extra dice on a critical hit.
      const targetType = MONSTERS.find((m) => m.id === tgt.defId)?.type;
      for (const e of fx) {
        if (e.startsWith('bane:')) {
          const [, dice, type, types] = e.split(':');
          if (targetType && (types as string).split('/').includes(targetType)) parts.push({ type: type as DamageType, amount: rollDice(rng, dice as string, { crit }).total });
        } else if (e.startsWith('critdmg:') && crit) {
          const [, dice, type] = e.split(':');
          parts.push({ type: type as DamageType, amount: rollDice(rng, dice as string).total });
        }
      }
      // Defender: the damage bonus moved to Armor Class is not rolled.
      const guard = defenderGuard(att, a);
      if (guard > 0 && parts[0]) parts[0].amount = Math.max(0, parts[0].amount - guard);
      // Weapons with a natural-20 trick: Sword of Sharpness and Life Stealing (extra damage), Vorpal Sword (beheading), Nine Lives Stealer (death).
      const nat20 = crit && lastAttackD20 === 20;
      const SLAIN = 4 * (tgt.hp + tgt.tempHp) + 4;
      let ignoreSlash = false;
      for (const e of fx) {
        if (e.startsWith('critx:') && nat20) {
          const [, amt, type, except, leech] = e.split(':');
          if (!(targetType && except !== '-' && (except as string).split('/').includes(targetType))) {
            const amount = parseInt(amt as string, 10);
            parts.push({ type: type as DamageType, amount });
            if (leech === '1') att.tempHp = Math.max(att.tempHp, amount);
            feature(att, 'critExtra', 'Keen edge', { targetId: tgt.id, amount });
            log(`${att.name}'s ${a.name.replace(/^(Off-hand: |Bonus: )/, '')} bites deep: +${amount} ${type}.`);
          }
        } else if (e.startsWith('behead:')) {
          ignoreSlash = true;
          if (nat20) {
            const extra = parseInt(e.slice(7), 10);
            const noHead = targetType === 'ooze' || targetType === 'elemental' || targetType === 'plant';
            const tooBig = roleOf(tgt) === 'boss' || tgt.size === 'huge';
            const lr = tgt.resources['legendaryResistance'];
            if (noHead || tooBig || tgt.immunities.includes('slashing')) {
              parts.push({ type: 'slashing', amount: extra });
            } else if (lr && lr.current > 0) {
              lr.current -= 1;
              feature(tgt, 'legendaryResistance', `Legendary Resistance (${lr.current} left)`, { amount: lr.current });
              parts.push({ type: 'slashing', amount: extra });
            } else {
              feature(att, 'behead', 'Beheaded!', { targetId: tgt.id });
              log(`${att.name} cuts off ${tgt.name}'s head!`);
              parts.push({ type: 'slashing', amount: SLAIN });
            }
          }
        } else if (e.startsWith('lifesteal:') && nat20) {
          const [, dc, below] = e.split(':');
          const pool = att.resources['charge:nineLives'];
          if (pool && pool.current > 0 && tgt.hp < parseInt(below as string, 10) && targetType !== 'construct' && targetType !== 'undead') {
            if (!rollSave(tgt, 'con', parseInt(dc as string, 10), undefined, { magical: true })) {
              pool.current -= 1;
              feature(att, 'lifeSteal', 'Life stolen!', { targetId: tgt.id });
              log(`${att.name} tears the life from ${tgt.name} (${pool.current} charges left).`);
              parts.push({ type: 'necrotic', amount: SLAIN });
            }
          }
        } else if (e.startsWith('venom:') && !reaction) {
          const venom = att.resources['charge:venom'];
          const big = (o: Creature): boolean => roleOf(o) === 'boss' || roleOf(o) === 'elite';
          const better = !big(tgt) && all.some((o) => isAlive(o) && areHostile(att, o) && big(o));
          if (venom && venom.current > 0 && !better && !tgt.immunities.includes('poison') && !tgt.conditionImmunities.includes('poisoned')) {
            const [, dc, dice, type] = e.split(':');
            venom.current -= 1;
            if (!rollSave(tgt, 'con', parseInt(dc as string, 10), 'poisoned', { magical: true })) {
              parts.push({ type: type as DamageType, amount: rollDice(rng, dice as string, { crit }).total });
              addCondition(tgt, { condition: 'poisoned', rounds: 10 }, att);
              feature(att, 'venom', 'Venom', { targetId: tgt.id });
              log(`${tgt.name} is poisoned.`);
            }
          }
        }
      }
      // Oathbow: the sworn enemy takes extra piercing dice from the bow (the hit that names it already does).
      const oath = fx.find((e) => e.startsWith('sworn:'));
      if (oath && !reaction && swearEnemy(att, tgt)) parts.push({ type: 'piercing', amount: rollDice(rng, oath.slice(6), { crit }).total });
      // HOUSE RULE (Arrow of Slaying): the first bow hit against a boss (or an elite when no boss stands) of the arrow's type uses one up.
      const arrow = slayingArrow(att, a, tgt);
      if (arrow && !reaction) {
        arrow.pool.current -= 1;
        const extra = rollDice(rng, '6d10', { crit }).total;
        const saved = rollSave(tgt, 'con', 17, undefined, { magical: true });
        const amount = saved ? Math.floor(extra / 2) : extra;
        emit({ type: 'smite', creatureId: att.id, targetId: tgt.id, amount, slotLevel: 0, crit: false, label: 'Slaying!', element: 'force' });
        log(`Arrow of Slaying! +${amount} damage.`);
        parts.push({ type: 'force', amount });
      }
      // Enlarge: extra dice on a weapon hit, of the weapon's own damage type.
      const big = att.resources['_bonusDice'];
      if (big && isWeaponAttack(a) && parts[0]) parts.push({ type: parts[0].type, amount: rollDice(rng, big.name, { crit }).total });
      // Radiant Strikes (Paladin 11): +1d8 radiant on a melee weapon or unarmed hit.
      if (hasFlag(att, 'radiantStrikes') && isWeaponAttack(a) && a.targeting.kind === 'creature' && a.targeting.melee) parts.push({ type: 'radiant', amount: rollDice(rng, '1d8', { crit }).total });
      // Brigid's blessing: once on each of its own turns, fire on a weapon hit or a cantrip's.
      if (hasFlag(att, 'brigid') && att.id === turn.creatureId && !reaction && brigidUsed !== turnKey() && (isWeaponLike(a) || (isSpellAction(a) && !a.slot && !a.uses))) {
        brigidUsed = turnKey();
        parts.push({ type: 'fire', amount: rollDice(rng, brigidDice(att.level), { crit }).total });
        feature(att, 'brigid', 'Brigid', { targetId: tgt.id });
      }
      // Blessed Strikes (Cleric 7, Dawnfire HOUSE RULE: fire): +1d8 on a weapon hit (2d8 from level 14).
      if (hasFlag(att, 'dawnStrike') && isWeaponAttack(a) && !isSpellAction(a)) parts.push({ type: 'fire', amount: rollDice(rng, hasFlag(att, 'dawnStrike2') ? '2d8' : '1d8', { crit }).total });
      // Hunter's Mark: extra damage on a weapon hit against the marked creature.
      const marked = markRides(att, a) || (markDice.has(att.id) && isWeaponLike(a)) ? markBonus(att, tgt, crit) : null;
      if (marked) parts.push(marked);
      // Brand (Bound Blade Warlock, HOUSE RULE): weapon hits against the Branded creature add the proficiency bonus.
      if (isWeaponAttack(a) && brandOn(att, tgt) && parts[0]) parts.push({ type: parts[0].type, amount: Math.max(1, Math.floor(att.proficiencyBonus * BLADE_TUNING.damageFactor)) });
      // Blade-Bound (HOUSE RULE): a flat bonus on every weapon hit (stands in for a fighting style).
      if (BLADE_TUNING.weaponBonus && hasFlag(att, 'boundBlade') && isWeaponAttack(a) && parts[0]) parts.push({ type: parts[0].type, amount: BLADE_TUNING.weaponBonus });
      // Lifedrinker (SRD 5.2 invocation): once per turn, a pact weapon hit deals an extra 1d6 (the best of necrotic, psychic and radiant), and one Hit Point Die may be spent
      // to roll it and regain that roll + Constitution (minimum 1). The hero spends it when below half hit points (the player has no choice yet: the bot rule).
      if (fx.includes('pactBlade') && hasFlag(att, 'lifedrinker') && lifedrinkerUsed.get(att.id) !== turnKey()) {
        lifedrinkerUsed.set(att.id, turnKey());
        const die = rollDice(rng, '1d6', { crit }).total;
        parts.push({ type: pactDamageType(tgt, undefined), amount: die });
        const dice = att.resources['_hitDice'];
        if (dice && dice.current > 0 && att.hp < att.maxHp * 0.5) {
          dice.current -= 1;
          heal(att, String(Math.max(1, die + abilityMod(att.abilities.con))));
        }
      }
      // Colossus Slayer (Hunter 3): once per turn, +1d8 on a weapon hit against a creature that is missing hit points.
      if (hasFlag(att, 'colossusSlayer') && isWeaponAttack(a) && tgt.hp < tgt.maxHp && colossusUsed.get(att.id) !== turnKey()) {
        colossusUsed.set(att.id, turnKey());
        parts.push({ type: parts[0]?.type ?? 'piercing', amount: rollDice(rng, '1d8', { crit }).total });
        feature(att, 'colossusSlayer', 'Colossus Slayer', { targetId: tgt.id });
      }
      // Guarded Mind: a creature hit with a weapon has disadvantage on its next concentration save (the one this hit may cause too),
      // until the end of the hero's next turn.
      if (hasFlag(att, 'guardedMind') && isWeaponAttack(a)) guardedHit.set(tgt.id, { byId: att.id, turnEnds: att.id === turn.creatureId ? 2 : 1 });
      // Menacing Attack (superiority die on the hit, then a Wisdom save) and Commander's Strike (the ordered ally's die).
      const menace = menacingDie(att, a, tgt);
      if (menace) {
        menace.pool.current -= 1;
        parts.push({ type: parts[0]?.type ?? 'bludgeoning', amount: rollDice(rng, `1${menace.die}`, { crit }).total });
      }
      const ordered = commandDie.get(att.id);
      if (ordered && isWeaponLike(a)) parts.push({ type: parts[0]?.type ?? 'bludgeoning', amount: rollDice(rng, `1${ordered}`, { crit }).total });
      // Shield of Missile Attraction: half damage from ranged weapon attacks.
      const deflect = hasFlag(tgt, 'rangedResist') && isRangedAttack(a) && !isMagical(a);
      // Vorpal Sword: ignores resistance to Slashing damage.
      const stripped = ignoreSlash && tgt.resistances.includes('slashing') ? tgt.resistances : undefined;
      if (stripped) tgt.resistances = stripped.filter((t) => t !== 'slashing');
      for (const part of parts) {
        if (deflect) part.amount = Math.floor(part.amount / 2);
        dealDamage(tgt, dodge ? Math.floor(part.amount / 2) : part.amount, part.type, att.id, crit);
        dealt += part.amount;
      }
      if (stripped) tgt.resistances = stripped;
      const meleeWeapon = isWeaponAttack(a) && a.targeting.kind === 'creature' && a.targeting.melee;
      // Heavy Hitter: a critical hit or a kill with a melee weapon opens one more melee attack as a Bonus Action this turn.
      if (hasFlag(att, 'heavyHitter') && meleeWeapon && !reaction && att.id === turn.creatureId && !fx.includes('heavyFollow') && (crit || !isAlive(tgt)) && !heavyBonus.has(att.id)) {
        heavyBonus.add(att.id);
        feature(att, 'heavyFollowReady', 'Heavy Hitter: bonus attack', { targetId: tgt.id });
      }
      // Superior Hunter's Prey (Hunter 11): once per turn the mark's extra damage also hits another creature within 30 ft of the first.
      if (marked && hasFlag(att, 'superiorPrey') && preyUsed.get(att.id) !== turnKey()) {
        const other = all
          .filter((o) => o !== tgt && isAlive(o) && areHostile(att, o) && chebyshev(o.pos, tgt.pos) <= 6 && nav.hasLineOfSight(tgt.pos, o.pos))
          .sort((x, y) => chebyshev(x.pos, tgt.pos) - chebyshev(y.pos, tgt.pos))[0];
        if (other) {
          preyUsed.set(att.id, turnKey());
          log(`${att.name}'s mark jumps to ${other.name}.`);
          dealDamage(other, marked.amount, marked.type, att.id, false);
        }
      }
      // Fire Shield: a creature that hits its bearer with a melee attack is burned in turn.
      const flames = tgt.resources['_retaliate'];
      if (flames && a.targeting.kind === 'creature' && a.targeting.melee && isAlive(att)) {
        const [dice, type, label] = flames.name.split(':');
        feature(tgt, 'retaliate', label ?? 'Fire Shield', { targetId: att.id });
        dealDamage(att, rollDice(rng, dice as string).total, type as DamageType, tgt.id, false);
      }
      // Divine Smite: a melee weapon hit, the bonus action right after it (never on a reaction).
      if (!reaction && att.riders && isWeaponAttack(a) && a.targeting.kind === 'creature' && a.targeting.melee) smiteTrigger(att, tgt, crit, dodge, a);
      // Runed weapon: its stored spell, on the first hit of the fight (melee or ranged).
      if (!reaction && fx.some((e) => e.startsWith('rune:'))) runeTrigger(att, tgt, a);
      // Sneak Attack (Blink Dog, rogue rule): once per turn, extra d6s when the attack has advantage, or when an ally of the
      // attacker is within 5 ft of the target and the roll does not have disadvantage.
      const sneak = att.resources['_sneakAttack'];
      if (sneak && sneak.current > 0 && isAlive(tgt) && a.attack && !a.effects?.includes('spell') && sneakUsed.get(att.id) !== turnKey()) {
        const allyNear = all.some((o) => o !== att && isAlive(o) && areAllies(o, att) && !isIncapacitated(o) && chebyshev(o.pos, tgt.pos) <= 1);
        if (lastAttackMode === 'advantage' || ((allyNear || hasFlag(att, 'sneakAlways')) && lastAttackMode !== 'disadvantage')) {
          sneakUsed.set(att.id, turnKey());
          const extra = rollDice(rng, `${sneak.current}d6`, { crit }).total;
          feature(att, 'sneakAttack', 'Sneak Attack', { targetId: tgt.id, amount: extra });
          log(`${att.name} lands a Sneak Attack!`);
          dealDamage(tgt, dodge ? Math.floor(extra / 2) : extra, parts[0]?.type ?? 'piercing', att.id, crit);
          dealt += extra;
        }
      }
      // Menacing Attack: Wisdom save or Frightened until the end of the attacker's next turn.
      if (menace && isAlive(tgt)) {
        if (rollSave(tgt, 'wis', menace.dc, 'frightened', { vs: att })) log(`${tgt.name} stands firm against the menace.`);
        else {
          addCondition(tgt, { condition: 'frightened', rounds: 1 }, att);
          feature(att, 'menacingAttack', 'Menacing Attack', { targetId: tgt.id });
          log(`${tgt.name} is frightened by ${att.name}.`);
        }
      }
      // Stunning Strike: a melee weapon hit may spend a use; Constitution save or Stunned until the end of the attacker's next turn.
      const stun = att.resources['_stunningStrike'];
      if (stun && stun.current > 0 && isWeaponLike(a) && a.targeting.kind === 'creature' && a.targeting.melee && !reaction && isAlive(tgt) && stunWorthy(att, tgt)) {
        stun.current -= 1;
        if (rollSave(tgt, 'con', parseInt(stun.name, 10) || 10, 'stunned', { vs: att })) log(`${tgt.name} shakes off the Stunning Strike.`);
        else {
          addCondition(tgt, { condition: 'stunned', rounds: 1 }, att);
          stunnedLast.set(`${att.id}>${tgt.id}`, round);
          feature(att, 'stunningStrike', 'Stunning Strike', { targetId: tgt.id });
          log(`${tgt.name} is stunned by ${att.name}!`);
        }
      }
      // Remarkable Athlete: after a critical hit, move up to half speed without provoking opportunity attacks.
      if (crit && hasFlag(att, 'remarkableAthlete') && att.id === turn.creatureId && isWeaponAttack(a)) {
        shift.set(att.id, Math.max(shift.get(att.id) ?? 0, Math.floor(speedOf(att) / 2)));
      }
      // Wizard Knight, Unbalancing Strike: a weapon hit leaves the target off balance until the end of the attacker's next turn.
      if (hasFlag(att, 'unbalancingStrike') && isWeaponAttack(a) && isAlive(tgt)) {
        unbalanced.set(tgt.id, { byId: att.id, turnEnds: att.id === turn.creatureId ? 2 : 1 });
      }
      // Weapon Mastery: Cleave, once per turn on a melee hit: a second attack against another creature next to the first,
      // within reach, with the weapon's damage but no ability modifier.
      if (tm.note) feature(att, 'tacticalMaster', tm.note, { targetId: tgt.id });
      const cleave = mfx.find((e) => e.startsWith('mastery:cleave:'));
      if (cleave && a.targeting.kind === 'creature' && a.targeting.melee) {
        const second = cleaveTarget(att, a, tgt);
        if (second) {
          cleaveUsed.set(att.id, turnKey());
          const mod = parseInt(cleave.slice('mastery:cleave:'.length), 10);
          const sub: ActionDef = {
            ...a,
            damage: (a.damage ?? []).map((p, i) => (i === 0 ? { ...p, dice: withoutModifier(p.dice, mod) } : p)),
            effects: (a.effects ?? []).filter((e) => !e.startsWith('mastery:')),
          };
          feature(att, 'cleave', 'Cleave', { targetId: second.id });
          log(`${att.name} cleaves into ${second.name}.`);
          resolveOn(att, sub, second, false, `${name} (Cleave)`);
        }
      }
      // Weapon Mastery: Vex gives advantage on the next attack against this target until the end of the attacker's next turn.
      if (dealt > 0 && isAlive(tgt) && mfx.includes('mastery:vex')) {
        vexed.set(att.id, { targetId: tgt.id, turnEnds: att.id === turn.creatureId ? 2 : 1 });
      }
      // Weapon Mastery: Sap (disadvantage on its next attack), Topple (CON save or prone), Push (up to 10 ft away).
      if (isAlive(tgt) && mfx.includes('mastery:sap')) sapped.set(tgt.id, { by: att.id });
      const topple = a.effects?.find((e) => e.startsWith('mastery:topple:'));
      if (topple && isAlive(tgt)) {
        const dc = parseInt(topple.slice('mastery:topple:'.length), 10);
        if (!rollSave(tgt, 'con', dc, 'prone')) addCondition(tgt, { condition: 'prone' }, att);
      }
      if (isAlive(tgt) && mfx.includes('mastery:push')) pushTarget(att, tgt);
      if (dealt > 0 && isAlive(tgt) && a.targeting.kind === 'creature' && a.targeting.melee) springAway(tgt, att);
      if (isAlive(tgt) && hasFlag(att, 'bulwark') && meleeWeapon && !reaction && att.id === turn.creatureId && bulwarkUsed.get(att.id) !== turnKey()) bulwarkShove(att, tgt);
      // Weapon Mastery: Slow (and Ray of Frost) reduce the target's speed by 10 ft until the start of the attacker's next turn.
      if (dealt > 0 && isAlive(tgt) && (mfx.includes('mastery:slow') || fx.includes('rayOfFrostSlow') || fx.includes('bindingBlastSlow'))) {
        slowed.set(tgt.id, { by: att.id, cells: Math.max(slowed.get(tgt.id)?.cells ?? 0, SLOW_CELLS) });
        log(`${tgt.name} is slowed.`);
      }
      if (isAlive(tgt) && fx.includes('shockingGraspNoReaction')) noOpportunity.add(tgt.id);
      if (isAlive(tgt) && fx.includes('chillTouchNoHealing')) noHealing.set(tgt.id, att.id);
      if (isAlive(tgt) && fx.includes('guidingBoltAdvantage')) guided.set(tgt.id, { by: att.id, turnEnds: att.id === turn.creatureId ? 2 : 1 });
      if (a.heal) heal(tgt, a.heal);
      if (fx.includes('iceKnifeBurst')) iceKnifeBurst(att, a, tgt);
      if (!isAlive(tgt)) return;
      if (a.save) {
        if (!rollSave(tgt, a.save.ability, a.save.dc, a.applies?.condition, saveOpts(a, att.pos)) && a.applies) applyConditions(tgt, a, att);
      } else if (a.applies) {
        applyConditions(tgt, a, att);
      }
      return;
    }
    if (a.save) {
      // Cast at a higher slot level, Hold Person and Hold Monster reach more creatures (each makes its own save).
      for (const t of [tgt, ...(a.applies && !a.damage ? extraTargets(att, a, tgt) : [])]) {
        const ok = rollSave(t, a.save.ability, a.save.dc, a.applies?.condition, saveOpts(a, att.pos));
        for (const part of rollParts(a, false)) {
          const amount = saveDamage(t, a, ok, part.amount);
          if (amount > 0 || !ok) dealDamage(t, amount, part.type, att.id, false);
        }
        if (!ok && isAlive(t) && a.applies) applyConditions(t, a, att);
      }
      return;
    }
    for (const part of rollParts(a, false)) dealDamage(tgt, part.amount, part.type, att.id, false);
    if (a.heal) heal(tgt, a.heal);
    if (a.applies) applyConditions(tgt, a, att);
  }

  function resolveArea(att: Creature, a: ActionDef, cells: GridPos[], origin: GridPos = att.pos): void {
    const centeredOnSelf = a.targeting.kind === 'point' && a.targeting.range === 0;
    const fx = a.effects ?? [];
    const push = fx.includes('thunderwavePush');
    let targets = all.filter(
      (o) => isAlive(o) && !(centeredOnSelf && o === att) && !(isObject(o) && att.faction === 'enemy') && !(att.faction === 'enemy' && o.resources['_spiritWeapon'] !== undefined) && !(fx.includes('hostileOnly') && !areHostile(att, o)) && cells.some((p) => p.x === o.pos.x && p.y === o.pos.y),
    );
    if (fx.includes('sleep')) return castSleep(att, a, targets);
    if (fx.includes('hypnoticPattern')) return castHypnotic(att, a, targets);
    if (fx.includes('massSuggestion')) return castMassSuggestion(att, a, targets);
    holdSpell(att, a);
    if (fx.includes('spiritGuardians')) return castSpiritGuardians(att, a);
    if (fx.includes('conjureWoodlandBeings')) return castConjureWoodlandBeings(att, a);
    if (fx.includes('conjureAnimals')) return castConjureAnimals(att, a, origin);
    if (fx.includes('conjureElemental')) return castConjureElemental(att, a, origin);
    // Area healing (Mass Healing Word, Mass Cure Wounds): up to six friendly creatures in the area, most hurt first.
    if (a.heal && !a.damage) {
      const friends = all
        .filter((o) => isAlive(o) && areAllies(o, att) && cells.some((p) => p.x === o.pos.x && p.y === o.pos.y))
        .sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp)
        .slice(0, 6);
      for (const t of friends) heal(t, a.heal);
      return;
    }
    // Farthest first, so a push is not blocked by the creature behind it.
    if (push) targets = targets.sort((x, y) => chebyshev(att.pos, y.pos) - chebyshev(att.pos, x.pos));
    const parts = rollParts(a, false);
    const opts = saveOpts(a, origin);
    for (const t of targets) {
      const ok = a.save ? rollSave(t, a.save.ability, a.save.dc, a.applies?.condition, opts) : false;
      for (const part of parts) {
        const amount = saveDamage(t, a, ok, part.amount);
        if (amount > 0 || !ok) dealDamage(t, amount, part.type, att.id, false);
      }
      if (!ok && isAlive(t) && a.applies) applyConditions(t, a, att);
      if (!ok && push && isAlive(t)) pushTarget(att, t);
    }
    // A thunder effect shakes cracked tiles in its area loose, even where nobody stands.
    if (hz && parts.some((x) => x.type === 'thunder')) thunderOn(cells, att);
  }

  function inReach(att: Creature, a: ActionDef, tgt: Creature): boolean {
    const t = a.targeting;
    if (t.kind !== 'creature') return false;
    const d = chebyshev(att.pos, tgt.pos);
    const max = t.melee ? t.range : (t.longRange ?? t.range);
    if (d > max) return false;
    if (t.melee && meleeBlocked(att, tgt, t.range)) return false;
    return d <= 1 || nav.hasLineOfSight(att.pos, tgt.pos);
  }

  function targetsFor(att: Creature, a: ActionDef): string[] {
    let def = a;
    if (a.multiattack) {
      const first = a.multiattack.map((id) => findAction(att, id)).find((x) => x !== undefined);
      if (!first) return [];
      def = first;
    }
    const t = def.targeting;
    if (t.kind !== 'creature') return [];
    return all
      .filter((o) => {
        if (!isAlive(o)) return false;
        // Spiritual Weapon (cleric) is a force, not a creature: enemies cannot target it.
        if (att.faction === 'enemy' && o.resources['_spiritWeapon'] !== undefined) return false;
        const sideOk = t.friendly ? areAllies(o, att) : areHostile(att, o) || (isObject(o) && isFriendlySide(att));
        if (isShove(def) && !canShoveSize(att.size, o.size)) return false;
        // Vanish: an enemy that lost track of the hero cannot target it.
        if (o.id === 'player' && att.faction === 'enemy' && lost.has(att.id)) return false;
        // Rouse reaches only a downed friend.
        if (def.effects?.includes('rouse') && !o.downed) return false;
        // Commander's Strike reaches only an ally that could strike now.
        if (def.effects?.includes('commandersStrike') && (o === att || !commandPick(att, o))) return false;
        // Bardic Inspiration reaches a friend that has none yet, and not the bard.
        if (def.effects?.includes('inspire') && (o === att || inspired.has(o.id) || !o.actions.some((x) => x.attack || x.multiattack))) return false;
        // Pull Out reaches only a friend in the freezing water of broken ice.
        if (def.effects?.includes('pullOut') && (o === att || !icy.has(o.id))) return false;
        // HOUSE RULE (Downed, not dead): while a companion stands, monsters leave the downed hero alone and turn on the companion.
        if (o.downed && !t.friendly && att.faction === 'enemy' && companionStands() && sparesDowned(att, all, nav)) return false;
        return sideOk && inReach(att, def, o);
      })
      .map((o) => o.id);
  }

  function pointLegal(att: Creature, a: ActionDef, point: GridPos | undefined): boolean {
    if (a.targeting.kind !== 'point') return false;
    if (a.targeting.range === 0) {
      // A cone or line from the caster needs a direction: any other cell.
      if (a.targeting.area.shape === 'sphere') return true;
      return !!point && nav.inBounds(point) && !(point.x === att.pos.x && point.y === att.pos.y);
    }
    if (!point || !nav.inBounds(point)) return false;
    const d = chebyshev(att.pos, point);
    return d <= a.targeting.range && (d <= 1 || nav.hasLineOfSight(att.pos, point));
  }

  /** A weapon attack that belongs to the Attack action and so draws on Extra Attack (not spells, not off-hand extras). */
  /** Attacks one Attack action gives: Extra Attack plus Haste's one, but a slowed creature makes only one. */
  function attackBudget(c: Creature): number {
    if (hasCondition(c, 'slowed')) return 1;
    return (c.resources['_attacks']?.current ?? 1) + (hasFlag(c, 'hasteAttack') ? 1 : 0);
  }

  /**
   * Wizard Knight (Battle Magic, Greater Battle Magic): a spell tagged `battleMagic` (a cantrip) counts as one attack of the Attack
   * action, one tagged `battleMagic2` (a level 1 or 2 spell) as two. One such spell per Attack action, and only while that many
   * attacks are left; otherwise it is an ordinary Cast a Spell action. 0 means it is not a pool attack.
   */
  function battleMagicWeight(c: Creature, a: ActionDef): number {
    if (!isSpellAction(a) || actionCost(c, a) !== 'action') return 0;
    const w = a.effects?.includes('battleMagic') && hasFlag(c, 'battleMagic') ? 1 : a.effects?.includes('battleMagic2') && hasFlag(c, 'greaterBattleMagic') ? 2 : 0;
    if (w === 0) return 0;
    const open = atk.open && atk.left > 0;
    if (open && atk.battle) return 0;
    const avail = open ? atk.left : turn.actionUsed ? 0 : attackBudget(c);
    return avail >= w ? w : 0;
  }

  /** How many attacks of the Attack action an action uses: 0 when it is not one of them. */
  function poolWeight(c: Creature, a: ActionDef): number {
    if ((c.resources['_attacks'] !== undefined || hasFlag(c, 'hasteAttack')) && a.cost === 'action' && !isSpellAction(a) && (a.id.startsWith('atk_') || a.id.startsWith('throw_') || a.id === 'unarmed' || a.id === 'breath_weapon' || isShove(a))) return 1;
    return battleMagicWeight(c, a);
  }

  function isPoolAttack(c: Creature, a: ActionDef): boolean {
    return poolWeight(c, a) > 0;
  }

  function useCheck(c: Creature, id: string): { ok: boolean; reason?: string } {
    if (!began && !precasting) return { ok: false, reason: 'Combat has not begun' };
    if (over) return { ok: false, reason: 'Combat is over' };
    if (c.id !== turn.creatureId) return { ok: false, reason: 'Not your turn' };
    const a = findAction(c, id);
    if (!a) return { ok: false, reason: 'Unknown action' };
    if (isIncapacitated(c)) return { ok: false, reason: 'Incapacitated' };
    const cost = actionCost(c, a);
    if (cost === 'reaction') return { ok: false, reason: 'Reactions trigger automatically' };
    if (a.uses && !precasting) {
      const pool = c.resources[a.uses.resource];
      if (!pool) return { ok: false, reason: 'No uses available' };
      if (pool.current < a.uses.amount) {
        return { ok: false, reason: a.uses.resource.startsWith('spell:') ? 'Already cast — recovers on a long rest' : `No ${pool.name} left` };
      }
    }
    if (fxVal(a, 'summon') !== undefined) {
      if (SUMMON_CAP - sideSummons(c).length <= 0) return { ok: false, reason: `No room: ${SUMMON_CAP} summoned allies at most` };
      if (a.effects?.includes('summonItem') && summonItemUsed.has(c.id)) return { ok: false, reason: 'One summoning item a fight' };
    }
    if (a.effects?.includes('rage') && isRaging(c)) return { ok: false, reason: 'Already raging' };
    if (a.effects?.includes('frenzy') && !isRaging(c)) return { ok: false, reason: 'Only while raging' };
    if (a.effects?.some((e) => e.startsWith('monsterMark:'))) {
      const m = marks.get(c.id);
      if (m && !m.dead) return { ok: false, reason: 'A quarry is already marked' };
    }
    if (a.effects?.includes('layOnHands') && (c.resources['layOnHands']?.current ?? 0) <= 0) return { ok: false, reason: 'No healing left in the pool' };
    if (a.effects?.includes('pullOut') && targetsFor(c, a).length === 0) return { ok: false, reason: 'No friend is in the water next to you' };
    if (a.effects?.includes('toppleFocus') && !canTopple(c)) return { ok: false, reason: 'No ritual focus within reach' };
    if (a.effects?.includes('escapeFight') && !canEscape(c)) return { ok: false, reason: 'It has nowhere to go' };
    if (a.effects?.includes('ringGong') && !canRing(c)) return { ok: false, reason: 'The gong is out of reach' };
    if (a.effects?.includes('rouse')) {
      const downed = all.filter((o) => o.downed && isAlive(o) && areAllies(o, c));
      if (downed.length === 0) return { ok: false, reason: 'No one is down' };
      if (houseRouseUsed && !downed.some((o) => potionOf(o))) return { ok: false, reason: 'Nothing left to rouse with' };
    }
    if (c.resources['_sacredWeapon'] && a.effects?.some((e) => e.startsWith('sacredWeapon:'))) return { ok: false, reason: 'Already blazing' };
    if (a.effects?.some((e) => e.startsWith('holyNimbus:')) && nimbus.has(c.id)) return { ok: false, reason: 'Already glowing' };
    if (a.slot && !precasting && lowestSlot(c.resources, a.slot.level) === null) return { ok: false, reason: 'No spell slots left' };
    if (a.recharge !== undefined && spentRecharge.get(c.id)?.has(a.id)) return { ok: false, reason: 'Recharging' };
    // Boss kits: a trick usable only once the boss is Bloodied (half hit points or less).
    if (a.effects?.includes('whenBloodied') && c.hp * 2 > c.maxHp) return { ok: false, reason: 'Not bloodied yet' };
    if (a.effects?.includes('takeOff')) return takeOffCheck(c);
    if (a.effects?.includes('land')) return isAloft(c) ? (flightMoved.has(turnKey()) ? { ok: false, reason: 'One take-off or landing a turn' } : { ok: true }) : { ok: false, reason: 'Not aloft' };
    // Dash and Disengage mean nothing for a creature that cannot move (grappled, restrained, speed 0).
    if ((a.effects?.includes('dash') || a.effects?.includes('disengage') || a.effects?.includes('aggressive')) && speedOf(c) <= 0) return { ok: false, reason: 'You cannot move' };
    // Extra Attack: weapon attacks after the first use the same Attack action while attacks are left.
    const pool = isPoolAttack(c, a);
    const continuing = pool && atk.open && atk.left > 0;
    if (cost === 'action' && turn.actionUsed && !continuing) {
      const tagged = isSpellAction(a) && (a.effects?.includes('battleMagic') || a.effects?.includes('battleMagic2'));
      if (tagged && atk.open && atk.left > 0) return { ok: false, reason: atk.battle ? 'One spell per Attack action' : 'Not enough attacks left to replace' };
      return { ok: false, reason: pool && atk.open ? 'No attacks left' : 'No action left' };
    }
    if (continuing && a.effects?.includes('loading') && atk.loadingUsed) return { ok: false, reason: 'Loading: one shot per action' };
    if (a.id.startsWith('throw_')) {
      const itemId = a.id.slice('throw_'.length);
      const carried = c.resources[`_carry_${itemId}`];
      if (carried && (thrownThisTurn.get(itemId) ?? 0) >= carried.current) return { ok: false, reason: `No more ${carried.name} to throw` };
    }
    if (cost === 'bonus' && turn.bonusUsed) return { ok: false, reason: 'No bonus action left' };
    // Slowed: an action or a bonus action on its turn, not both.
    if (hasCondition(c, 'slowed') && ((cost === 'action' && turn.bonusUsed) || (cost === 'bonus' && turn.actionUsed))) return { ok: false, reason: 'Slowed: action or bonus action, not both' };
    if (a.effects?.includes('actionSurge')) {
      if (!turn.actionUsed) return { ok: false, reason: 'Use your action first' };
      if (surgeUsed.has(turnKey())) return { ok: false, reason: 'Action Surge already used this turn' };
    }
    if (a.effects?.includes('surgeStep')) {
      if (!surgeUsed.has(turnKey())) return { ok: false, reason: 'Use Action Surge first' };
      if (surgeStepUsed.has(turnKey())) return { ok: false, reason: 'Surge Step already used this turn' };
      if (turn.actionUsed) return { ok: false, reason: 'Step before the extra action' };
    }
    if (a.multiattack && a.multiattack.every((sid) => !findAction(c, sid))) return { ok: false, reason: 'Nothing to attack with' };
    if (a.effects?.includes('reckless')) {
      if (recklessOn.has(c.id)) return { ok: false, reason: 'Already reckless' };
      if (turn.actionUsed) return { ok: false, reason: 'Only before your first attack' };
    }
    if (a.effects?.includes('commandersStrike')) {
      if (!superiority(c)) return { ok: false, reason: 'No superiority dice left' };
      if (forgoOne.has(c.id)) return { ok: false, reason: "Commander's Strike already used this turn" };
      const budget = atk.open ? atk.left : turn.actionUsed ? 0 : (c.actions.find((x) => x.multiattack !== undefined && x.multiattack.length > 1)?.multiattack?.length ?? attackBudget(c));
      if (budget < 2 && !(atk.open && atk.left >= 1)) return { ok: false, reason: 'You need an attack to give up' };
      if (!all.some((o) => commandPick(c, o))) return { ok: false, reason: 'No ally can strike' };
    }
    if (a.effects?.includes('heavyFollow') && !heavyBonus.has(c.id)) return { ok: false, reason: 'Needs a critical hit or a kill first' };
    if (a.effects?.includes('buttStrike') && !reachMain.has(c.id)) return { ok: false, reason: 'Attack with your reach weapon first' };
    if (a.effects?.includes('offhand')) {
      if (!lightMain.has(c.id)) return { ok: false, reason: 'Attack with your main hand first' };
      if (offhandDone.has(c.id)) return { ok: false, reason: 'Off-hand attack already made this turn' };
    }
    if (isSpellAction(a) && a.targeting.kind === 'creature' && targetsFor(c, a).length === 0) {
      const t = a.targeting;
      const sideOk = (o: Creature): boolean => (t.friendly ? areAllies(o, c) : areHostile(c, o) || (isObject(o) && isFriendlySide(c)));
      const max = t.melee ? t.range : (t.longRange ?? t.range);
      const blocked = all.some((o) => isAlive(o) && sideOk(o) && chebyshev(c.pos, o.pos) <= max);
      return { ok: false, reason: blocked ? 'No line of sight' : 'No target in range' };
    }
    return { ok: true };
  }

  // ------------------------------------------------------------ vanish (see `lost`)

  const heroOf = (): Creature | undefined => byId.get('player');
  /** Whether an enemy has line of sight to the hero's cell (adjacent enemies always see it). */
  function seesHero(e: Creature, hero: Creature): boolean {
    return chebyshev(e.pos, hero.pos) <= 1 || nav.hasLineOfSight(e.pos, hero.pos);
  }
  const livingFoes = (): Creature[] => all.filter((o) => isAlive(o) && o.faction === 'enemy');
  /** Shows or lifts the hero's "Hidden" state: on while every living enemy has lost track of it. */
  function syncHidden(): void {
    const hero = heroOf();
    if (!hero) return;
    const foes = livingFoes();
    const hidden = foes.length > 0 && foes.every((e) => lost.has(e.id));
    if (hidden === heroHiddenShown) return;
    heroHiddenShown = hidden;
    if (hidden) feature(hero, 'hidden', 'Hidden', {});
    else feature(hero, 'hiddenEnd', 'Spotted', {});
  }
  /** The hero's attack (or other hostile act) gives it away to every enemy, unless it is otherwise invisible. */
  function revealHero(hero: Creature, force = false): void {
    if (lost.size === 0 || (!force && hasFlag(hero, 'unseen'))) return;
    lost.clear();
    heroMark = { x: hero.pos.x, y: hero.pos.y };
    syncHidden();
  }
  /** A lost enemy that now sees the hero's cell finds it again. */
  function findCheck(e: Creature): void {
    const hero = heroOf();
    if (!hero || !isAlive(hero) || !isAlive(e) || !lost.has(e.id) || !seesHero(e, hero)) return;
    lost.delete(e.id);
    feature(e, 'found', 'Spotted you', { targetId: hero.id });
    log(`The ${e.name.toLowerCase()} spots you.`);
    syncHidden();
  }
  /** The hide check at the end of the hero's turn. */
  function hideCheck(hero: Creature): void {
    const hs = options.heroStealth;
    if (!hs || !isAlive(hero) || opener.has(hero.id) || hasCondition(hero, 'petrified')) return;
    // Faerie Fire: an outlined creature cannot hide, and there is nothing to hide behind.
    if (hasCondition(hero, 'outlined') || isRevealed(hero)) return;
    const foes = livingFoes();
    if (foes.length === 0 || foes.some((e) => seesHero(e, hero))) return;
    const tracking = foes.filter((e) => !lost.has(e.id));
    if (tracking.length === 0) return;
    const a = rng.die(20);
    // Ghost (feat): advantage on the hide check (cancels a disadvantage).
    const mode: RollMode = hasFlag(hero, 'ghost') ? (hs.mode === 'disadvantage' ? 'normal' : 'advantage') : hs.mode;
    const b = mode === 'normal' ? a : rng.die(20);
    const d = mode === 'advantage' ? Math.max(a, b) : mode === 'disadvantage' ? Math.min(a, b) : a;
    const roll = d + hs.bonus;
    const from = heroMark ?? hero.pos;
    for (const e of tracking) {
      const pp = MONSTERS.find((m) => m.id === e.defId)?.passivePerception ?? 10 + abilityMod(e.abilities.wis);
      if (roll < pp) continue;
      lost.set(e.id, { x: from.x, y: from.y });
      feature(e, 'lostTrack', 'Lost track', { targetId: hero.id });
    }
    const still = foes.filter((e) => !lost.has(e.id));
    if (still.length === 0) log('You slip out of sight.');
    else log(`${still.map((e) => `The ${e.name.toLowerCase()}`).join(' and ')} still track${still.length === 1 ? 's' : ''} you.`);
    syncHidden();
  }

  // ---------------------------------------------------------- turn handling

  /** The unseen opener ends: the hero attacked or cast a spell (or the fight is over). */
  function revealOpener(c: Creature): void {
    if (!opener.delete(c.id)) return;
    // Greater Invisibility keeps the hero see-through; otherwise the veil lifts.
    if (!hasFlag(c, 'unseen')) feature(c, 'unseenEnd', 'Spotted', {});
  }

  /** HOUSE RULE (morale, src/rules/morale.ts): the enemies whose nerve breaks leave the fight. They count as defeated. */
  function rout(): void {
    if (!options.morale) return;
    // Lookouts already run, and mean to come back with help.
    if (onFoot() && (obj.phase === 'run' || obj.phase === 'ringing')) return;
    const { who, scatter } = breaking(all);
    if (who.length === 0) return;
    log(scatter ? 'Their master is dead. The rest scatter!' : who.length === 1 ? `${(who[0] as Creature).name} breaks and runs!` : 'Their nerve breaks. They run!');
    for (const c of who) {
      if (!isAlive(c)) continue;
      c.resources['_fled'] = flagPool('fled');
      endConcentration(c, 'left');
      dismissSummonsOf(c.id, 'summoner');
      c.hp = 0;
      c.dead = true;
      emit({ type: 'escape', creatureId: c.id, kind: isFearless(c) ? 'crumble' : 'flee', at: { x: c.pos.x, y: c.pos.y } });
    }
  }

  function checkOver(): boolean {
    if (over) return true;
    rout();
    // The fight is lost when the HERO falls (after Last Stand), even if an ally still stands.
    // HOUSE RULE: a petrified creature stays petrified until the fight ends (there is no Greater Restoration in the game), so
    // it counts as out of the fight, on either side: a fight where the hero is dead or petrified is lost, and one where every
    // enemy is dead or petrified is won.
    // HOUSE RULE: a creature walking out under Suggestion is overcome: it does not keep the fight going.
    const enemy = all.some((c) => isAlive(c) && c.faction === 'enemy' && !hasCondition(c, 'petrified') && c.resources['_suggested'] === undefined);
    // HOUSE RULE (Downed, not dead): a downed hero keeps the fight going while a companion stands; once nobody is left to help
    // it (and the enemy still stands) the downed hero dies at once. A fight won with the hero down leaves it up at 1 HP.
    const downedHero = all.find((c) => c.faction === 'player' && c.downed !== undefined && isAlive(c));
    if (downedHero && enemy && !companionStands()) {
      log(`${downedHero.name} is alone. Nobody is left to help.`);
      fell(downedHero);
    }
    const friendly = all.some((c) => isAlive(c) && c.faction === 'player' && !hasCondition(c, 'petrified') && (c.downed === undefined || companionStands()));
    const ended = objEnding();
    if (enemy && friendly && ended === undefined) return false;
    over = true;
    if (hz) hz.inCombat = false;
    winner = ended ?? (enemy ? 'enemy' : 'player');
    for (const id of [...opener]) revealOpener(byId.get(id) as Creature);
    settleHolds();
    // Summoned creatures last one fight: they vanish with it. A hero's summon spell lasts up to 3 fights, so its spirit stays through a won fight (`carryOver` keeps it).
    for (const o of all) if (isSummon(o) && !(winner === 'player' && o.resources[LASTS_FLAG] && o.faction === 'ally')) dismissSummon(o, 'fight');
    if (winner === 'player') {
      // The hero left down when the last enemy fell gets up at 1 HP.
      for (const c of all) {
        if (c.downed === undefined || c.dead) continue;
        c.hp = Math.max(c.hp, 1);
        emit({ type: 'heal', targetId: c.id, amount: 1, hpAfter: c.hp });
        getUp(c);
      }
      // After a won fight the player's side is restored; petrified enemies count as defeated (they are dead to the game).
      for (const c of all) {
        if (!isAlive(c)) continue;
        const stone = c.conditions.find((x) => x.condition === 'petrified');
        if (!stone) continue;
        if (isFriendlySide(c)) removeCondition(c, stone);
        else {
          c.hp = 0;
          c.dead = true;
          emit({ type: 'death', creatureId: c.id });
        }
      }
    }
    if (lair && (lair.marks.length > 0 || lair.tremorDue > 0)) {
      lair.reset();
      emit({ type: 'lairFx', fx: 'clear' });
    }
    lairClear();
    emit({ type: 'combatEnd', winner });
    return true;
  }

  /** Returns false if the creature cannot act this turn. */
  function startTurn(c: Creature): boolean {
    turn.creatureId = c.id;
    if (c.id === 'player') heroMark = { x: c.pos.x, y: c.pos.y };
    legendaryUsed.delete(c.id);
    recklessOn.delete(c.id);
    forgoOne.delete(c.id);
    turn.actionUsed = false;
    turn.bonusUsed = false;
    reactionUsed.delete(c.id);
    // Defender (automatic): below half hit points the weapon's bonus is on Armor Class this turn, otherwise on the attack.
    const df = c.resources['_defender'];
    if (df) {
      const now = c.resources['_defenderGuard'] ?? (c.resources['_defenderGuard'] = { name: 'Defender guard', current: 0, max: 0, refresh: 'longRest' });
      const next = c.hp * 2 < c.maxHp ? df.current : 0;
      if (next !== now.current) {
        c.ac += next - now.current;
        now.current = next;
        log(next > 0 ? `${c.name} guards with the Defender (+${next} AC).` : `${c.name} swings the Defender freely.`);
      }
    }
    // Cloak of Displacement returns at the start of the wearer's turn.
    if (hasFlag(c, 'displacement') && !isIncapacitated(c)) displaced.add(c.id);
    // Regeneration (Ring of Regeneration, Armor of Troll's...): heal at the start of the turn while alive and hurt.
    const regen = c.resources['_regen']?.current ?? 0;
    // Monsters: damage of a stopping type (a troll's acid and fire) since its last turn switches it off this turn.
    // HOUSE RULE: the SRD's "dies only if it starts its turn at 0 HP and doesn't regenerate" is not kept; a regenerating
    // monster dies at 0 like any other creature.
    const stopper = c.regenStoppedBy?.find((t) => takenSinceTurn.get(c.id)?.has(t));
    takenSinceTurn.delete(c.id);
    if (regen > 0 && isAlive(c) && c.hp < c.maxHp) {
      if (stopper) {
        log(`${c.name} cannot regenerate: took ${stopper} damage.`);
      } else {
        const before = c.hp;
        c.hp = Math.min(c.maxHp, c.hp + regen);
        if (c.faction === 'enemy') feature(c, 'regeneration', 'Regenerates', { amount: c.hp - before });
        log(`${c.name} regenerates ${c.hp - before} HP.`);
      }
    }
    // Anchors (soul jars): each standing one mends its boss at the start of the boss's turn.
    const anchored = anchorBoonOf(c);
    if (anchored.regen > 0 && isAlive(c) && c.hp < c.maxHp) {
      const before = c.hp;
      c.hp = Math.min(c.maxHp, c.hp + anchored.regen);
      feature(c, 'regeneration', 'Soul jars', { amount: c.hp - before });
      log(`${c.name} draws ${c.hp - before} HP from ${standingAnchors(c.defId)} standing anchor${standingAnchors(c.defId) === 1 ? '' : 's'}.`);
    }
    if (lostTurn.delete(c.id) && isAlive(c)) {
      emit({ type: 'turnStart', creatureId: c.id });
      log(`${c.name} is caught off guard and loses its turn.`);
      turn.movementLeft = 0;
      return false;
    }
    if (pitted.has(c.id)) {
      emit({ type: 'turnStart', creatureId: c.id });
      log(`${c.name} is out of the fight in the pit.`);
      turn.movementLeft = 0;
      return false;
    }
    // A chanter's turn is its chant (src/rules/objectives.ts).
    if (objSpec !== undefined && chantTurn(c)) return false;
    objSync();
    ringOk = objSpec?.kind === 'alarm' && (objSpec.lookouts ?? [objSpec.runnerId]).includes(c.id) && chebyshev(c.pos, objSpec.gong) <= 1;
    for (const cond of c.conditions.filter((x) => x.condition === 'dodging')) removeCondition(c, cond);
    emit({ type: 'turnStart', creatureId: c.id });
    settleAloft();
    // HOUSE RULE (flight): a grounded melee foe beside an aloft hero says so, once.
    if (c.faction === 'enemy' && isAlive(c) && !cantReachSaid.has(c.id)) {
      const up = all.find((o) => isAlive(o) && areHostile(c, o) && isAloft(o) && chebyshev(c.pos, o.pos) <= 3);
      const offense = c.actions.filter((a) => (a.attack || a.multiattack || a.damage?.length) && a.targeting.kind !== 'self').map((a) => (a.multiattack ? findAction(c, a.multiattack[0] as string) ?? a : a));
      if (up && offense.length > 0 && offense.every((a) => a.targeting.kind === 'creature' && a.targeting.melee) && meleeBlocked(c, up, 1)) {
        cantReachSaid.add(c.id);
        FLIGHT.stats.blocked += 1;
        log(`${c.name} can't reach ${up.name}.`);
      }
    }
    noOpportunity.delete(c.id);
    fleetAttacked.delete(c.id);
    lightMain.delete(c.id);
    offhandDone.delete(c.id);
    reachMain.delete(c.id);
    heavyBonus.delete(c.id);
    held.delete(c.id);
    if (pwHold.delete(c.id)) held.add(c.id);
    atk.open = false;
    atk.left = 0;
    atk.loadingUsed = false;
    atk.battle = false;
    thrownThisTurn.clear();
    shift.delete(c.id);
    // Spirit Guardians: enemies of the caster take radiant damage at the start of their turn inside the emanation.
    for (const [ownerId, aura] of [...auras]) {
      const owner = byId.get(ownerId);
      if (!owner || !isAlive(owner) || !isAlive(c) || !areHostile(owner, c) || chebyshev(owner.pos, c.pos) > aura.radius) continue;
      log(`${c.name} starts its turn in ${owner.name}'s Spirit Guardians.`);
      const ok = rollSave(c, 'wis', aura.dc, undefined, { magical: true });
      const amount = rollDice(rng, aura.dice).total;
      dealDamage(c, ok ? Math.floor(amount / 2) : amount, aura.type, owner.id, false);
    }
    // Holy Nimbus (Paladin 20): enemies starting their turn within 30 ft take radiant damage.
    for (const [ownerId, dmg] of nimbus) {
      const owner = byId.get(ownerId);
      if (!owner || !isAlive(owner) || !isAlive(c) || !areHostile(owner, c) || chebyshev(owner.pos, c.pos) > 6) continue;
      log(`${c.name} starts its turn in ${owner.name}'s holy light.`);
      dealDamage(c, dmg, 'radiant', owner.id, false);
    }
    // Monster auras (Stench, Fear Aura): each hostile creature starting its turn in reach saves or takes the effect.
    for (const owner of all) {
      if (!owner.auras || !isAlive(owner) || !isAlive(c) || isIncapacitated(owner) || isIncapacitated(c) || !areHostile(owner, c)) continue;
      for (const aura of owner.auras) {
        if ((aura.trigger ?? 'targetTurnStart') !== 'targetTurnStart') continue;
        applyMonsterAura(owner, aura, c, `${c.name} starts its turn in ${owner.name}'s ${aura.name}.`);
        if (!isAlive(c)) break;
      }
    }
    // Continuing damage from conditions: on the holder's own turn, then for every creature held by this one on the source's turn.
    applyOngoing(c, 'targetTurnStart', c);
    if (groundFx.length > 0 && isAlive(c)) groundHit(c, c.pos);
    if (lairGround.length > 0 && isAlive(c)) lairGroundHit(c, c.pos);
    if (hz && isAlive(c)) slimeHit(c, c.pos);
    for (const holder of all) if (holder !== c && isAlive(c)) applyOngoing(holder, 'sourceTurnStart', c);
    if (!isAlive(c)) return false;
    // Thin ice that broke: freezing water, cold damage at the start of each of the creature's turns.
    if (icy.size > 0) iceChill(c);
    if (!isAlive(c)) return false;
    // Conjure Elemental: the held creature repeats its save; a foe that starts its turn next to the spirit saves or is caught.
    spiritRepeatSave(c);
    for (const [ownerId, e] of [...emanations]) {
      const owner = byId.get(ownerId);
      if (e.kind !== 'elemental' || !owner || !isAlive(c) || owner === c) continue;
      if (ringCovers(centreOf(owner, e), e, c.pos)) emanationStrike(owner, e, c, 'starts its turn next to');
    }
    if (!isAlive(c)) return false;
    // The conjured pack and spirit move by themselves at the start of the caster's turn (house rule).
    for (const [ownerId, e] of [...emanations]) if (ownerId === c.id) movePack(c, e);
    // Champion: Heroic Warrior gives Heroic Inspiration at the start of any turn begun without it.
    if (hasFlag(c, 'heroicWarrior') && isAlive(c)) {
      const insp = c.resources['inspiration'];
      if (!insp) c.resources['inspiration'] = { name: 'Heroic Inspiration', current: 1, max: 1, refresh: 'longRest' };
      else if (insp.current < 1) {
        insp.current = 1;
        if (insp.max < 1) insp.max = 1;
      }
    }
    // Champion: Survivor's Heroic Rally. Bloodied (half hit points or fewer) and still standing: regain 5 + CON.
    if (hasFlag(c, 'heroicRally') && isAlive(c) && !c.downed && c.hp <= c.maxHp / 2) {
      const before = c.hp;
      heal(c, String(Math.max(1, 5 + abilityMod(c.abilities.con))));
      if (c.hp > before) {
        feature(c, 'heroicRally', 'Heroic Rally', { amount: c.hp - before });
        log(`${c.name}'s Heroic Rally restores ${c.hp - before} HP.`);
      }
    }
    for (const [id, by] of [...noHealing]) if (by === c.id) noHealing.delete(id);
    const covered = coverUntil.get(c.id);
    if (covered) {
      for (const o of covered) o.ac -= 2;
      coverUntil.delete(c.id);
    }
    if (shielded.has(c.id)) {
      c.ac -= 5;
      shielded.delete(c.id);
    }
    const spent = spentRecharge.get(c.id);
    if (spent) {
      // Actions that share one recharge (`rechargeGroup:<name>`: the Drider's Magic of the Spider Queen) roll one die for the group.
      const rolled = new Set<string>();
      for (const aid of [...spent]) {
        const a = c.actions.find((x) => x.id === aid);
        if (!a || a.recharge === undefined) continue;
        const group = a.effects?.find((e) => e.startsWith('rechargeGroup:'));
        if (group) {
          if (rolled.has(group)) continue;
          rolled.add(group);
        }
        const roll = rng.die(6);
        if (roll >= a.recharge) {
          spent.delete(aid);
          if (group) for (const o of c.actions) if (o.effects?.includes(group)) spent.delete(o.id);
          log(`${c.name}'s ${a.name} recharges (rolled ${roll}).`);
          emit({ type: 'recharge', creatureId: c.id, actionId: a.id, ready: true });
        }
      }
    }
    for (const [id, sl] of [...slowed]) if (sl.by === c.id) slowed.delete(id);
    for (const [id, sl] of [...sapped]) if (sl.by === c.id) sapped.delete(id);
    // HOUSE RULE (Downed, not dead): a downed hero rolls its death save instead of taking its turn (a natural 20 gets it up, to act).
    let rose = false;
    if (c.downed && isAlive(c)) {
      rose = deathSave(c);
      if (!rose) {
        turn.movementLeft = 0;
        return false;
      }
    }
    turn.movementLeft = speedOf(c);
    if (commanded.delete(c.id)) {
      // Command (Grovel): the creature falls prone and its turn ends.
      if (!hasCondition(c, 'prone')) {
        c.conditions.push(makeCondition('prone', null));
        emit({ type: 'conditionAdded', creatureId: c.id, condition: 'prone' });
      }
      log(`${c.name} grovels and loses the turn.`);
      turn.movementLeft = 0;
      return false;
    }
    // Confusion: a d10 at the start of the turn. 1 wanders in a random direction, 2-6 does nothing, 7-8 strikes a random creature in
    // reach (friend or foe) with its first melee attack, 9-10 acts normally. (HOUSE RULE: the strike is the creature's first melee action.)
    if (isAlive(c) && !isIncapacitated(c) && hasCondition(c, 'confused')) {
      const roll = rng.die(10);
      if (roll >= 9) {
        log(`${c.name} is confused but shakes it off this turn.`);
      } else {
        turn.movementLeft = 0;
        if (roll === 1) {
          const dirs = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => ({ dx, dy }))).filter((d) => d.dx !== 0 || d.dy !== 0);
          const d = dirs[rng.int(0, dirs.length - 1)] as { dx: number; dy: number };
          log(`${c.name} is confused and stumbles off.`);
          forcedMove(c, undefined, d.dx, d.dy, Math.max(1, Math.floor(speedOf(c) / 2)));
        } else if (roll <= 6) {
          log(`${c.name} is confused and does nothing.`);
        } else {
          const melee = c.actions.filter((x) => !x.multiattack && x.targeting.kind === 'creature' && x.targeting.melee && !x.targeting.friendly && (x.attack || x.damage?.length) && actionCost(c, x) === 'action');
          const strike = c.actions.find((x) => x.multiattack && findAction(c, x.multiattack[0] as string)?.targeting.kind === 'creature') ?? melee[0];
          const def = strike?.multiattack ? findAction(c, strike.multiattack[0] as string) : strike;
          const near = def ? all.filter((o) => o !== c && isAlive(o) && inReach(c, { ...def, targeting: { ...def.targeting } }, o)) : [];
          if (strike && def?.targeting.kind === 'creature' && def.targeting.melee && near.length > 0) {
            const victim = near[rng.int(0, near.length - 1)] as Creature;
            log(`${c.name} is confused and lashes out at ${victim.name}.`);
            turn.actionUsed = true;
            doAction(c, strike, victim.id, undefined);
          } else log(`${c.name} is confused and does nothing.`);
        }
        return false;
      }
    }
    // HOUSE RULE: a prone creature stands automatically at the cost of half its speed.
    const prone = c.conditions.find((x) => x.condition === 'prone');
    // (A hero that has just woken on a natural 20 is still prone this turn.)
    if (prone && !isIncapacitated(c) && !rose) {
      removeCondition(c, prone);
      // HOUSE RULE: standing up from Prone on ice costs all the remaining movement.
      turn.movementLeft = nav.hazardAt(c.pos) === 'ice' ? 0 : Math.max(0, turn.movementLeft - Math.floor(c.speed / 2));
    }
    if (isIncapacitated(c)) {
      log(`${c.name} is incapacitated and loses the turn.`);
      return false;
    }
    return true;
  }

  /**
   * One creature meets one monster aura (either trigger): skipped past its radius or when already immune, otherwise the log line,
   * the feature event, the save (none when the aura has no save: the effect simply happens), then damage and condition.
   */
  function applyMonsterAura(owner: Creature, aura: MonsterAura, c: Creature, line: string): void {
    const key = `${owner.id}|${aura.id}|${c.id}`;
    if (auraImmune.has(key) || chebyshev(owner.pos, c.pos) > aura.radius) return;
    // A creature that cannot suffer the condition and takes no damage is not affected, so it saves nothing and spends no immunity.
    if (!aura.damage?.length && aura.applies && immuneTo(c, aura.applies.condition, owner)) return;
    log(line);
    feature(owner, `aura_${aura.id}`, aura.name, { targetId: c.id });
    const ok = aura.save ? rollSave(c, aura.save.ability, aura.save.dc, aura.applies?.condition, aura.magical ? { magical: true } : {}) : false;
    if (ok && aura.immuneOnSuccess) auraImmune.add(key);
    if (!ok || aura.halfOnSave) {
      for (const p of aura.damage ?? []) {
        const amount = rollDice(rng, p.dice).total;
        dealDamage(c, ok ? Math.floor(amount / 2) : amount, p.type, owner.id, false);
      }
    }
    if (!ok && aura.applies) addCondition(c, aura.applies, owner);
  }

  function endOfTurn(c: Creature): void {
    const way = c.resources['_suggested'];
    if (way && way.name === 'exit' && chebyshev(c.pos, { x: way.current, y: way.max }) <= 1) leaveDungeon(c);
    if (!isAlive(c)) return;
    // Enemies ending their turn inside a Conjure Woodland Beings or Conjure Animals ring save.
    for (const [ownerId, e] of [...emanations]) {
      const owner = byId.get(ownerId);
      if (!owner || !isAlive(c) || owner === c || e.kind === 'elemental') continue;
      if (ringCovers(centreOf(owner, e), e, c.pos)) emanationStrike(owner, e, c, 'ends its turn in');
    }
    blinkAdv.delete(c.id);
    shift.delete(c.id);
    const st = studied.get(c.id);
    if (st && --st.turnEnds <= 0) studied.delete(c.id);
    const vl = veil.get(c.id);
    if (vl && --vl.turnEnds <= 0) {
      veil.delete(c.id);
      for (const f of vl.added) delete c.resources['_' + f];
      if (!hasFlag(c, 'unseen')) feature(c, 'unseenEnd', 'Visible again', {});
    }
    for (const [targetId, mark] of [...unbalanced]) {
      if (mark.byId === c.id && --mark.turnEnds <= 0) unbalanced.delete(targetId);
    }
    for (const [targetId, mark] of [...guardedHit]) {
      if (mark.byId === c.id && --mark.turnEnds <= 0) guardedHit.delete(targetId);
    }
    const cp = c.resources['_concentration'];
    if (cp && conc.has(c.id)) {
      cp.current -= 1;
      if (cp.current <= 0) endConcentration(c, 'duration over');
    }
    for (const [id, g] of [...guided]) if (g.by === c.id && --g.turnEnds <= 0) guided.delete(id);
    const vx = vexed.get(c.id);
    if (vx && --vx.turnEnds <= 0) vexed.delete(c.id);
    for (const cond of c.conditions.filter((x) => x.condition === 'disengaged')) removeCondition(c, cond);
    for (const cond of [...c.conditions]) {
      if (!cond.saveEnds || !isAlive(c)) continue;
      const from = cond.sourceId !== undefined ? byId.get(cond.sourceId) : undefined;
      if (rollSave(c, cond.saveEnds.ability, cond.saveEnds.dc, cond.condition, from ? { vs: from } : {})) removeCondition(c, cond);
      else if (cond.thenOnFail) {
        // Second failure of a two-stage effect (Petrifying Gaze): the condition becomes the worse one, with no further save.
        const next = cond.thenOnFail.condition;
        removeCondition(c, cond);
        // HOUSE RULE: stone ends the fight for the hero at any health, so what saves it from 0 hit points answers this too: the caster's rescue, else Last Stand.
        const saver = next === 'petrified' && c.faction === 'player' ? [RESCUE_POOL, 'lastStand'].find((k) => (c.resources[k]?.current ?? 0) > 0) : undefined;
        if (saver) {
          const pool = c.resources[saver] as { current: number; name: string };
          pool.current -= 1;
          feature(c, saver, pool.name);
          log(`${pool.name}! ${c.name} shakes off the stone.`);
          continue;
        }
        if (!immuneTo(c, next, cond.sourceId !== undefined ? byId.get(cond.sourceId) : undefined)) {
          c.conditions.push(makeCondition(next, null, cond.sourceId));
          emit({ type: 'conditionAdded', creatureId: c.id, condition: next });
          if (INCAPACITATING.includes(next)) endConcentration(c, 'incapacitated');
        }
      }
    }
    // Sleep stage 1 ends with the target's next turn; a second failed save puts it to sleep (the HOUSE RULE repeat save then applies each turn).
    const sl = sleepers.get(c.id);
    if (sl && sl.stage === 1 && isAlive(c)) {
      const inc = c.conditions.find((x) => x.condition === 'incapacitated' && x.sourceId === sl.by);
      if (inc) removeCondition(c, inc);
      if (!rollSave(c, 'wis', sl.dc)) {
        // HOUSE RULE (solo balance): turn-denying effects allow repeated saves, so the sleeper saves again at the end of each of its turns.
        c.conditions.push(makeCondition('unconscious', null, sl.by, { ability: 'wis', dc: sl.dc }));
        emit({ type: 'conditionAdded', creatureId: c.id, condition: 'unconscious' });
        sleepers.set(c.id, { by: sl.by, dc: sl.dc, stage: 2 });
      }
    }
    // Durations tick at the end of the SOURCE's turn (or the holder's own turn if the source is gone).
    for (const holder of all) {
      for (const cond of [...holder.conditions]) {
        if (cond.rounds === null) continue;
        const src = cond.sourceId !== undefined ? byId.get(cond.sourceId) : undefined;
        const ticks = src !== undefined && isAlive(src) ? src.id === c.id : holder.id === c.id;
        if (!ticks) continue;
        cond.rounds -= 1;
        if (cond.rounds <= 0) removeCondition(holder, cond);
      }
    }
    const pit = pitted.get(c.id);
    if (pit && isAlive(c)) {
      pitted.delete(c.id);
      const out = climbOutCell(nav, (p) => occupiedBy(p, c.id) !== undefined, pit.at, pit.origin);
      if (out) {
        c.pos = { x: out.x, y: out.y };
        emit({ type: 'move', creatureId: c.id, path: [{ x: out.x, y: out.y }] });
      } else {
        c.hp = 0;
        c.dead = true;
        emit({ type: 'death', creatureId: c.id });
      }
    }
    // Monster auras that fire at the end of their owner's turn (Fire Aura, Heat Aura): every hostile creature in reach takes the effect.
    if (isAlive(c) && c.auras && !isIncapacitated(c)) {
      for (const aura of c.auras) {
        if (aura.trigger !== 'ownerTurnEnd') continue;
        for (const t of all) {
          if (isAlive(c) && isAlive(t) && areHostile(c, t)) applyMonsterAura(c, aura, t, `${t.name} is caught in ${c.name}'s ${aura.name}.`);
        }
      }
    }
    if (c.id === 'player') hideCheck(c);
    else if (c.faction === 'enemy') findCheck(c);
    syncHidden();
    emit({ type: 'turnEnd', creatureId: c.id });
    // Legendary creatures act straight after an enemy's turn (one legendary action a round each).
    for (const o of all) if (o !== c && o.legendary && isAlive(o) && areHostile(o, c)) legendaryAct(o);
  }

  /**
   * Legendary actions. HOUSE RULE (see MonsterLegendary): one a round instead of the SRD's three. Straight after the turn
   * of an enemy of a legendary creature, that creature may take one of its legendary options if it has not yet done so
   * since its own last turn and is able to act. It takes the option worth most right now: expected damage over the
   * creatures it would catch, plus a share for a condition they do not have yet. An option whose action has no target in
   * reach, or is spent (Recharge), is passed over; if none can be used the action is kept for the next enemy turn.
   * Emits `actionUsed`, a `feature` 'legendaryAction' labelled with the option's name, then the action's own events.
   */
  function legendaryAct(c: Creature): boolean {
    const leg = c.legendary;
    // HOUSE RULE (lair): in its own lair a dragon takes `extra` more legendary actions a round, weighs a condition higher, and aims at the hero.
    const inLair = LAIR_TUNING.enabled && lair !== undefined && c.resources['_lair'] !== undefined;
    const perRound = 1 + (inLair ? LAIR_TUNING.legendary.extra : 0);
    if (!leg || !isAlive(c) || isIncapacitated(c) || (legendaryUsed.get(c.id) ?? 0) >= perRound) return false;
    const conditionValue = inLair ? LAIR_TUNING.legendary.conditionValue : LEGENDARY.conditionValue;
    type Plan = { name: string; a: ActionDef; value: number; target?: Creature; cells?: GridPos[]; origin?: GridPos };
    let best: Plan | undefined;
    const worth = (a: ActionDef, targets: Creature[]): number => {
      const dmg = (a.damage ?? []).reduce((n, p) => n + averageDice(p.dice), 0);
      let v = 0;
      for (const t of targets) {
        v += dmg;
        const conds = [a.applies, ...(a.alsoApplies ?? [])].filter((x): x is NonNullable<ActionDef['applies']> => !!x);
        for (const k of conds) if (!t.conditionImmunities.includes(k.condition) && !hasCondition(t, k.condition)) v += conditionValue;
      }
      return v;
    };
    for (const opt of leg.options) {
      const a = leg.actions?.find((x) => x.id === opt.use) ?? c.actions.find((x) => x.id === opt.use);
      if (!a || a.multiattack) continue;
      if (a.recharge !== undefined && spentRecharge.get(c.id)?.has(a.id)) continue;
      if (a.uses && (c.resources[a.uses.resource]?.current ?? 0) < a.uses.amount) continue;
      const t = a.targeting;
      let plan: Plan | undefined;
      if (t.kind === 'creature') {
        const tgt = targetsFor(c, a).map((id) => byId.get(id) as Creature).sort((x, y) => (inLair ? Number(y.id === 'player') - Number(x.id === 'player') : 0) || x.hp / x.maxHp - y.hp / y.maxHp)[0];
        if (tgt) plan = { name: opt.name, a, value: worth(a, [tgt]), target: tgt };
      } else if (t.kind === 'point') {
        // An area: centred on the creature itself, or on the enemy that puts most enemies (and fewest friends) inside it.
        const foes = all.filter((o) => isAlive(o) && areHostile(c, o));
        // A cone or line from the dragon itself is aimed at a foe.
        const aimedAtFoe = t.range === 0 && t.area.shape !== 'sphere';
        const origins = aimedAtFoe ? foes.map((o) => o.pos) : t.range === 0 ? [c.pos] : foes.filter((o) => chebyshev(c.pos, o.pos) <= t.range).map((o) => o.pos);
        for (const origin of origins) {
          const cells = computeAreaCells(nav, c.pos, origin, t.range, t.area);
          const inside = (o: Creature): boolean => cells.some((p) => p.x === o.pos.x && p.y === o.pos.y);
          const caught = foes.filter(inside);
          const friends = all.filter((o) => o !== c && isAlive(o) && areAllies(c, o) && inside(o)).length;
          if (caught.length === 0 || friends >= caught.length) continue;
          const value = worth(a, caught);
          if (!plan || value > plan.value) plan = { name: opt.name, a, value, cells, origin: t.range === 0 && !aimedAtFoe ? c.pos : origin };
        }
      }
      if (plan && plan.value > 0 && (!best || plan.value > best.value)) best = plan;
    }
    if (!best) return false;
    legendaryUsed.set(c.id, (legendaryUsed.get(c.id) ?? 0) + 1);
    const ev: GameEvent = { type: 'actionUsed', creatureId: c.id, actionId: best.a.id, name: `Legendary action: ${best.name}` };
    if (best.target) ev.targetId = best.target.id;
    if (best.origin) ev.point = best.origin;
    emit(ev);
    feature(c, 'legendaryAction', best.name, best.target ? { targetId: best.target.id } : {});
    log(`${c.name} takes a legendary action: ${best.name}.`);
    if (best.a.uses) (c.resources[best.a.uses.resource] as { current: number }).current -= best.a.uses.amount;
    if (best.a.recharge !== undefined) {
      let set = spentRecharge.get(c.id);
      if (!set) spentRecharge.set(c.id, (set = new Set()));
      set.add(best.a.id);
    }
    if (best.target) resolveOn(c, best.a, best.target);
    else if (best.cells) resolveArea(c, best.a, best.cells, best.origin);
    return true;
  }

  /** Move the index to the next living creature, emitting roundStart on wrap. */
  function nextLiving(): Creature | undefined {
    for (let step = 0; step < order.length + 1; step++) {
      idx += 1;
      if (idx >= order.length) {
        lairTurnIfDue(order.length);
        if (over) return undefined;
        idx = 0;
        round += 1;
        emit({ type: 'roundStart', round });
        hazardRound();
      }
      lairTurnIfDue(idx);
      if (over) return undefined;
      const cand = byId.get(order[idx] as string) as Creature;
      if (isAlive(cand)) return cand;
    }
    return undefined;
  }

  /** End the active creature's turn and start the next creature that can act. */
  function advance(): void {
    let skipped = 0;
    for (;;) {
      const cur = active();
      if (isAlive(cur)) endOfTurn(cur);
      else emit({ type: 'turnEnd', creatureId: cur.id });
      if (checkOver()) return;
      if (ambushTurn) {
        // The free turn is over: the unseen opener is spent, Initiative order begins with round 1.
        ambushTurn = false;
        revealOpener(cur);
        round = 1;
        emit({ type: 'roundStart', round });
        hazardRound();
        idx = -1;
      }
      const next = nextLiving();
      // An eruption at the start of the round (or the lair) may have ended the fight.
      if ((hz || lairSlot !== undefined) && checkOver()) return;
      if (!next) return;
      if (startTurn(next) || skipped >= MAX_SKIPPED_TURNS) return;
      skipped += 1;
    }
  }

  // --------------------------------------------------------------- commands

  /**
   * Cost of one step for a creature. HOUSE RULE: a flier (the Sphinx and the Pseudodragon, hidden flag `_flying`)
   * ignores difficult terrain (shallow water costs 1). It still cannot cross a chasm or a wall: the grid says so.
   */
  function stepFor(c: Creature, from: GridPos, to: GridPos): number {
    const sc = nav.stepCost(from, to);
    // Monsters never step on a trap; companions never on one they can see.
    if (options.traps) {
      const tr = liveTrapAt(options.traps, to);
      if (tr && avoidsTrap(c, tr)) return Number.POSITIVE_INFINITY;
    }
    // Narrow flight (a timed effect): a step over a chasm or lava costs one cell; the move may not end there (see validateMove).
    if (!Number.isFinite(sc) && hasFlag(c, 'hover') && chebyshev(from, to) === 1 && nav.inBounds(to) && (isDeadly(nav.hazardAt(to)) || (isDeadly(nav.hazardAt(from)) && nav.isWalkable(to)))) return 1;
    // Freedom of Movement: difficult terrain (rubble, undergrowth, webs, shallow water) costs nothing extra.
    if (sc === 2 && hasFlag(c, 'freedom')) return 1;
    // Hopling Light Feet: difficult terrain from rubble and undergrowth costs nothing extra (shallow water still does).
    if (sc === 2 && hasFlag(c, 'lightFeet') && nav.hazardAt(to) !== 'water') return 1;
    return sc === 2 && (hasFlag(c, 'flying') || hasFlag(c, 'hover')) ? 1 : sc;
  }

  /** Whether a live trap on this cell keeps this creature out of it (hero: never, the player chooses; hero in combat: a spotted one is not offered). */
  function trapBlocks(c: Creature, p: GridPos): boolean {
    const t = liveTrapAt(options.traps, p);
    return t !== undefined && (avoidsTrap(c, t) || (c.id === 'player' && t.spotted));
  }

  function validateMove(c: Creature, path: GridPos[]): void {
    if (path.length === 0) throw new Error('Move path is empty');
    if (isIncapacitated(c)) throw new Error(`${c.name} cannot move while incapacitated`);
    let cur = c.pos;
    let cost = 0;
    for (const p of path) {
      if (chebyshev(cur, p) !== 1) throw new Error('Move path is not contiguous');
      const sc = stepFor(c, cur, p);
      if (!Number.isFinite(sc)) throw new Error(`Cannot step from (${cur.x},${cur.y}) to (${p.x},${p.y})`);
      const there = occupiedBy(p, c.id);
      if (there && (p !== path[path.length - 1] ? !stepsThrough(c, there) : true)) throw new Error(`Cell (${p.x},${p.y}) is occupied`);
      cost += sc;
      cur = p;
    }
    if (hasFlag(c, 'hover') && isDeadly(nav.hazardAt(cur))) throw new Error('A flier cannot end its move over a pit or lava');
    if (cost > turn.movementLeft + 1e-9) throw new Error(`Not enough movement: need ${cost}, have ${turn.movementLeft}`);
  }

  /** The melee attack used for opportunity attacks: the single melee attack with the best average damage. */
  function opportunityAction(h: Creature): ActionDef | undefined {
    let best: ActionDef | undefined;
    let bestAvg = -1;
    for (const a of h.actions) {
      if (hasFlag(h, 'suggested') || !a.attack || a.targeting.kind !== 'creature' || !a.targeting.melee || a.cost === 'reaction' || isSpellAction(a) || a.effects?.includes('offhand') || a.effects?.includes('buttStrike') || a.effects?.includes('heavyFollow')) continue;
      const avg = (a.damage ?? []).reduce((s, p) => s + averageDice(p.dice), 0);
      if (avg > bestAvg) {
        best = a;
        bestAvg = avg;
      }
    }
    return best;
  }

  /**
   * Steady Focus (feat): an opportunity attack may be one of the hero's attack cantrips instead of the weapon attack. HOUSE RULE
   * (automatic): whichever has the higher expected damage (hit chance times average damage) against this target.
   */
  function opportunityChoice(h: Creature, oa: ActionDef, target: Creature): ActionDef {
    if (!hasFlag(h, 'steadyFocus')) return oa;
    const worth = (a: ActionDef): number => (chanceOf(a, h, target) ?? 0) * (a.damage ?? []).reduce((t, p) => t + averageDice(p.dice), 0);
    const d = chebyshev(h.pos, target.pos);
    let best = oa;
    let bestWorth = worth(oa);
    for (const a of h.actions) {
      if (!a.attack || !isSpellAction(a) || a.slot || a.uses || a.multiattack || a.targeting.kind !== 'creature' || !a.damage?.length || a.cost !== 'action') continue;
      if (a.targeting.friendly || d > (a.targeting.melee ? a.targeting.range : (a.targeting.longRange ?? a.targeting.range))) continue;
      if (d > 1 && !nav.hasLineOfSight(h.pos, target.pos)) continue;
      const w = worth(a);
      if (w > bestWorth) {
        best = a;
        bestWorth = w;
      }
    }
    return best;
  }

  function doMove(c: Creature, path: GridPos[]): void {
    let segment: GridPos[] = [];
    const flush = (): void => {
      if (segment.length) emit({ type: 'move', creatureId: c.id, path: segment });
      segment = [];
    };
    for (const next of path) {
      // Tactical Shift / Remarkable Athlete: up to half speed of this turn's movement provokes nothing.
      const free = shift.get(c.id) ?? 0;
      const stepCost = stepFor(c, c.pos, next);
      const noProvoke = free >= stepCost;
      if (noProvoke) shift.set(c.id, free - stepCost);
      let stopped = false;
      {
        for (const h of all) {
          if (!isAlive(c)) break;
          if (!isAlive(h) || !areHostile(c, h) || noReaction(h) || isIncapacitated(h) || noOpportunity.has(h.id) || fleetAttacked.get(c.id)?.has(h.id)) continue;
          // A free step provokes nothing; Disengage stops opportunity attacks, except those of a Warden (feat).
          if (noProvoke || (hasCondition(c, 'disengaged') && !hasFlag(h, 'warden'))) continue;
          if (c.id === 'player' && lost.has(h.id)) continue;
          const oa = opportunityAction(h);
          if (!oa || oa.targeting.kind !== 'creature') continue;
          const reach = oa.targeting.range;
          if (chebyshev(c.pos, h.pos) > reach || chebyshev(next, h.pos) <= reach) continue;
          // HOUSE RULE (flight): a mover out of the reach of a grounded melee foe (aloft, or the foe aloft) provokes nothing from it.
          if (meleeBlocked(h, c, reach)) continue;
          flush();
          reactionUsed.add(h.id);
          const act = opportunityChoice(h, oa, c);
          const label = `Opportunity Attack (${act.name})`;
          emit({ type: 'actionUsed', creatureId: h.id, actionId: act.id, name: label, targetId: c.id });
          resolveOn(h, act, c, true, label);
          // Warden: an opportunity attack that hits holds the creature where it stands, at speed 0 for the rest of its turn.
          if (hasFlag(h, 'warden') && (lastAttackOutcome === 'hit' || lastAttackOutcome === 'crit') && isAlive(c)) {
            held.add(c.id);
            if (c.id === turn.creatureId) turn.movementLeft = 0;
            feature(h, 'wardenHold', 'Held in place', { targetId: c.id });
            log(`${c.name} is stopped in its tracks.`);
            stopped = true;
            break;
          }
        }
      }
      if (stopped || !isAlive(c) || c.downed) break;
      // Long Reach (feat): a creature that ENTERS the reach of a hero with the feat (and a reach weapon in hand) draws a Reaction attack.
      const entering: { h: Creature; oa: ActionDef }[] = [];
      for (const h of all) {
        if (!hasFlag(h, 'longReach') || !isAlive(h) || !areHostile(c, h) || noReaction(h) || isIncapacitated(h) || noOpportunity.has(h.id)) continue;
        const oa = opportunityAction(h);
        if (!oa || oa.targeting.kind !== 'creature' || !oa.effects?.includes('reachMain')) continue;
        if (meleeBlocked(h, c, oa.targeting.range)) continue;
        if (chebyshev(c.pos, h.pos) > oa.targeting.range && chebyshev(next, h.pos) <= oa.targeting.range) entering.push({ h, oa });
      }
      const sc = stepFor(c, c.pos, next);
      const from = c.pos;
      c.pos = { x: next.x, y: next.y };
      if (isAloft(c) && lowCeilingHere(c.pos)) land(c, 'ceiling');
      turn.movementLeft -= sc;
      segment.push({ x: next.x, y: next.y });
      for (const { h, oa } of entering) {
        if (!isAlive(c)) break;
        if (!isAlive(h) || noReaction(h) || isIncapacitated(h)) continue;
        flush();
        reactionUsed.add(h.id);
        const label = `Reach Attack (${oa.name})`;
        emit({ type: 'actionUsed', creatureId: h.id, actionId: oa.id, name: label, targetId: c.id });
        resolveOn(h, oa, c, true, label);
      }
      if (!isAlive(c) || c.downed) break;
      if (emanations.size > 0) {
        flush();
        emanationsOnStep(c, from, next);
        if (!isAlive(c)) break;
      }
      if (groundFx.length > 0) {
        flush();
        groundHit(c, next);
        if (!isAlive(c) || c.downed) break;
      }
      if (lairGround.length > 0) {
        flush();
        lairGroundHit(c, next);
        if (!isAlive(c) || c.downed) break;
      }
      if (hz && hz.slimeAt(next)) {
        flush();
        slimeHit(c, next);
        if (!isAlive(c) || c.downed) break;
      }
      const trap = liveTrapAt(options.traps, next);
      if (trap) {
        flush();
        // The trap stops the move, however it turned out.
        triggerTrap(c, trap, { x: next.x - from.x, y: next.y - from.y });
        break;
      }
    }
    flush();
    // Floor hazards: a creature that ends its move on a cracked tile or thin ice (a trap's pit or an opportunity attack may have stopped it first).
    if (hz && isAlive(c) && !c.downed) settleOnFragile(c, false, undefined, path.length > 1 ? path[path.length - 2] : undefined);
    if (c.faction === 'enemy') findCheck(c);
  }

  function addSelfCondition(c: Creature, cond: Condition): void {
    c.conditions.push(makeCondition(cond, null, c.id));
    emit({ type: 'conditionAdded', creatureId: c.id, condition: cond });
  }

  function doAction(c: Creature, a: ActionDef, targetId: string | undefined, point: GridPos | undefined): void {
    const prev = actor;
    actor = c;
    try {
      doActionInner(c, a, targetId, point);
    } finally {
      actor = prev;
    }
    if (pendingShades.length > 0) flushShades();
  }

  function doActionInner(c: Creature, a: ActionDef, targetId: string | undefined, point: GridPos | undefined): void {
    // A Disengage or Dash that costs only a bonus action is named for what allows it, so the player can see why the
    // creature still attacks this turn (goblins' and tigers' Nimble Escape, an assassin's Cunning Action).
    const asBonus = (a.id === 'disengage' || a.id === 'dash') && actionCost(c, a) === 'bonus' && a.name === (a.id === 'dash' ? 'Dash' : 'Disengage');
    const shown = asBonus ? (c.traits.includes('nimbleEscape') ? `Nimble Escape (${a.name})` : `${a.name} (bonus action)`) : a.name;
    const ev: GameEvent = { type: 'actionUsed', creatureId: c.id, actionId: a.id, name: shown };
    if (targetId !== undefined) ev.targetId = targetId;
    if (point !== undefined) ev.point = point;
    emit(ev);
    // Casting a spell gives an unseen hero away (an attack roll does so in rollAttack, after taking the advantage).
    if (opener.has(c.id) && isSpellAction(a) && !a.attack) revealOpener(c);
    // Vanish: a hostile spell or effect that is not an attack roll also gives the hero away.
    if (c.id === 'player' && !a.attack && !a.multiattack && (a.save || a.damage?.length) && !(a.targeting.kind === 'creature' && a.targeting.friendly) && a.targeting.kind !== 'self') revealHero(c);
    if (a.effects?.includes('takeOff')) return takeOff(c);
    if (a.effects?.includes('land')) {
      flightMoved.add(turnKey());
      return land(c, 'chosen');
    }
    const cost = actionCost(c, a);
    if (cost === 'action') {
      const weight = poolWeight(c, a);
      if (weight > 0) {
        const battle = battleMagicWeight(c, a) > 0;
        if (atk.open && atk.left > 0) atk.left -= weight;
        else {
          // A new Attack action: this attack plus the extra ones (a Battle Magic spell takes the place of one or two).
          turn.actionUsed = true;
          atk.open = true;
          // Haste: one more weapon attack in the turn.
          atk.left = (ambushTurn && AMBUSH.oneAttack && c.id === 'player' ? 1 : attackBudget(c)) - weight - (forgoOne.delete(c.id) ? 1 : 0);
          atk.loadingUsed = false;
          atk.battle = false;
        }
        if (battle) atk.battle = true;
        if (a.effects?.includes('loading')) atk.loadingUsed = true;
        if (a.id.startsWith('throw_')) {
          const itemId = a.id.slice('throw_'.length);
          thrownThisTurn.set(itemId, (thrownThisTurn.get(itemId) ?? 0) + 1);
        }
      } else {
        turn.actionUsed = true;
        atk.open = false;
        atk.left = 0;
      }
      // HOUSE RULE (Ambush): a ranged weapon Attack action that is finished during the ambush turn refreshes once ("they still have to
      // close the distance"): the action marker comes back for a second volley.
      if (ambushTurn && AMBUSH.secondVolley && !ambushVolley && c.id === 'player' && isWeaponAttack(a) && isRangedAttack(a) && !(atk.open && atk.left > 0)) {
        ambushVolley = true;
        turn.actionUsed = false;
        atk.open = false;
        atk.left = 0;
        atk.loadingUsed = false;
        feature(c, 'secondVolley', 'Second volley', {});
      }
    }
    if (cost === 'bonus') turn.bonusUsed = true;
    if (a.uses && !precasting) (c.resources[a.uses.resource] as { current: number }).current -= a.uses.amount;
    let spellLevel = a.slot?.level ?? 0;
    if (a.slot && precasting) {
      // Prepared out of combat: the slot is already spent; the level it was cast at scales the spell.
      if (prepaidLevel !== null && prepaidLevel > a.slot.level && a.upcast) a = upcastAction(a, prepaidLevel - a.slot.level);
    } else if (a.slot) {
      // The lowest slot that fits (a higher one only when the lower ones are spent).
      const level = lowestSlot(c.resources, a.slot.level);
      if (level !== null) {
        spendSlot(c.resources, level);
        spellLevel = level;
        // Only when no slot of the spell's own level was left: the higher slot scales the spell.
        if (level > a.slot.level && a.upcast) a = upcastAction(a, level - a.slot.level);
      }
    }
    if (!precasting && spellLevel > 0 && isSpellAction(a) && tryCounterspell(c, spellLevel)) return;
    if (a.recharge !== undefined) {
      let set = spentRecharge.get(c.id);
      if (!set) spentRecharge.set(c.id, (set = new Set()));
      set.add(a.id);
      const group = a.effects?.find((e) => e.startsWith('rechargeGroup:'));
      if (group) for (const o of c.actions) if (o.effects?.includes(group)) set.add(o.id);
      emit({ type: 'recharge', creatureId: c.id, actionId: a.id, ready: false });
    }
    const fx = a.effects ?? [];
    if (fx.includes('brand')) {
      const t = byId.get(targetId as string);
      if (t && isAlive(t)) castBrand(c, t);
      return;
    }
    const summonId = fxVal(a, 'summon');
    if (summonId !== undefined) {
      castSummon(c, a, summonId);
      return;
    }
    if (fx.includes('lightAttack')) lightMain.add(c.id);
    if (fx.includes('reachMain')) reachMain.add(c.id);
    if (fx.includes('heavyFollow')) heavyBonus.delete(c.id);
    if (fx.includes('offhand')) offhandDone.add(c.id);
    if (fx.includes('dash')) turn.movementLeft += speedOf(c);
    // Whiskerfolk Pounce: extra cells of movement this turn.
    const pounce = fxVal(a, 'pounce');
    if (pounce !== undefined) {
      turn.movementLeft += parseInt(pounce, 10);
      feature(c, 'pounce', 'Pounce', {});
      log(`${c.name} pounces!`);
    }
    // Orc Adrenaline Rush: the Dash also grants temporary hit points (they do not stack with existing ones).
    const adrenaline = fxVal(a, 'adrenaline');
    if (adrenaline !== undefined) {
      c.tempHp = Math.max(c.tempHp, parseInt(adrenaline, 10));
      feature(c, 'adrenalineRush', 'Adrenaline Rush', { amount: c.tempHp });
    }
    if (fx.includes('aggressive')) {
      turn.movementLeft += speedOf(c);
      log(`${c.name} charges!`);
    }
    if (fx.includes('actionSurge')) {
      turn.actionUsed = false;
      surgeUsed.add(turnKey());
      log(`${c.name} surges into action!`);
    }
    // Tactical Shift: Second Wind also lets the hero move up to half speed without provoking opportunity attacks.
    if (fx.includes('secondWind') && hasFlag(c, 'tacticalShift')) {
      shift.set(c.id, Math.floor(speedOf(c) / 2));
      feature(c, 'tacticalShift', 'Tactical Shift', { amount: Math.floor(speedOf(c) / 2) });
    }
    // Wizard Knight, Surge Step: teleport to an open space in sight, once, between Action Surge and the extra action.
    if (fx.includes('surgeStep') && point) {
      surgeStepUsed.add(turnKey());
      c.pos = { x: point.x, y: point.y };
      emit({ type: 'move', creatureId: c.id, path: [{ x: point.x, y: point.y }] });
      feature(c, 'surgeStep', 'Surge Step', {});
      log(`${c.name} steps through the surge.`);
      return;
    }
    // Misty Step: teleport to an open space in sight (bonus action).
    if (fx.includes('teleport') && point) {
      c.pos = { x: point.x, y: point.y };
      emit({ type: 'move', creatureId: c.id, path: [{ x: point.x, y: point.y }] });
      if (c.faction === 'enemy') feature(c, 'mistyStep', 'Misty Step', {});
      log(`${c.name} steps through the mist.`);
      return;
    }
    // Blink Dog Teleport. HOUSE RULE: the attack straight after it counts as made from hiding (advantage, so Sneak Attack applies).
    if (fx.includes('blink') && point) {
      c.pos = { x: point.x, y: point.y };
      emit({ type: 'move', creatureId: c.id, path: [{ x: point.x, y: point.y }] });
      blinkAdv.add(c.id);
      log(`${c.name} blinks across the room.`);
      return;
    }
    // Nature's Veil (Ranger 14): Invisible until the end of the hero's next turn (advantage on its attacks, disadvantage on attacks against it).
    if (fx.includes('natureVeil') && isRevealed(c)) {
      log(`${c.name} cannot vanish: the dust clings to them.`);
      return;
    }
    if (fx.includes('natureVeil')) {
      const added = ['unseen', 'attackAdv', 'blur'].filter((f) => !hasFlag(c, f));
      for (const f of added) c.resources['_' + f] = flagPool(f);
      veil.set(c.id, { turnEnds: c.id === turn.creatureId ? 2 : 1, added });
      feature(c, 'unseen', 'Invisible', {});
      log(`${c.name} fades from sight.`);
    }
    if (fx.includes('layOnHands')) return layOnHands(c, a, targetId);
    if (fx.includes('rouse')) {
      const t = byId.get(targetId as string);
      if (t) rouse(c, t);
      return;
    }
    if (fx.includes('pullOut')) {
      const t = byId.get(targetId as string);
      if (t && icy.has(t.id)) {
        log(`${c.name} hauls ${t.name} out of the freezing water.`);
        for (const cond of t.conditions.filter((x) => x.condition === 'restrained' && x.sourceId === 'thin_ice')) removeCondition(t, cond);
        climbIce(t);
      }
      return;
    }
    // Dust of Appearance: thrown at a point within 20 ft; every creature in the 10-ft cloud is revealed for the given rounds.
    const dustRounds = fxVal(a, 'dustReveal');
    if (dustRounds !== undefined) {
      const origin = point ?? c.pos;
      const cells = computeAreaCells(nav, c.pos, origin, 4, { shape: 'sphere', size: 2 });
      log(`${c.name} throws a pinch of dust.`);
      for (const o of all) if (isAlive(o) && cells.some((q) => q.x === o.pos.x && q.y === o.pos.y)) revealCreature(o, parseInt(dustRounds, 10));
      return;
    }
    const sacred = fxVal(a, 'sacredWeapon');
    if (sacred !== undefined) {
      c.resources['_sacredWeapon'] = { name: 'Sacred Weapon', current: parseInt(sacred, 10), max: 0, refresh: 'longRest' };
      feature(c, 'sacredWeapon', 'Sacred Weapon', { amount: parseInt(sacred, 10) });
      log(`${c.name}'s weapon blazes with holy light (+${sacred} to attack rolls).`);
      return;
    }
    const abjure = fxVal(a, 'abjureFoes');
    if (abjure !== undefined && a.save) {
      const dc = a.save.dc;
      const foes = all.filter((o) => isAlive(o) && areHostile(c, o) && chebyshev(c.pos, o.pos) <= 12).sort((x, y) => chebyshev(c.pos, x.pos) - chebyshev(c.pos, y.pos)).slice(0, parseInt(abjure, 10));
      log(`${c.name} abjures the foes.`);
      for (const t of foes) {
        if (immuneTo(t, 'frightened') || rollSave(t, 'wis', dc, 'frightened', { magical: true })) continue;
        // Frightened, and (the closest the engine has to "one thing per turn") Slowed, for a minute.
        addCondition(t, { condition: 'frightened', rounds: 10 }, c);
        addCondition(t, { condition: 'slowed', rounds: 10 }, c);
      }
      return;
    }
    // HOUSE RULE (Turn the Unholy, Devotion Paladin): undead and fiends within 30 ft make a Wisdom save or are Frightened for a minute.
    if (fx.includes('turnUnholy') && a.save) {
      const dc = a.save.dc;
      const foes = all.filter((o) => isAlive(o) && areHostile(c, o) && chebyshev(c.pos, o.pos) <= 6 && TURNABLE.includes(MONSTERS.find((m) => m.id === o.defId)?.type ?? ''));
      log(`${c.name} holds up a holy symbol.`);
      for (const t of foes) {
        if (immuneTo(t, 'frightened') || rollSave(t, 'wis', dc, 'frightened', { magical: true })) continue;
        addCondition(t, { condition: 'frightened', rounds: 10 }, c);
        log(`${t.name} is turned.`);
      }
      return;
    }
    // Turn Undead (Cleric, SRD 5.2; fiends too, as for the Paladin's Turn the Unholy): a Wisdom save or Frightened for a minute; Sear Undead
    // (level 5) adds radiant damage to those that fail.
    if (fx.includes('turnUndead') && a.save) {
      const dc = a.save.dc;
      const sear = fxVal(a, 'sear');
      const foes = all.filter((o) => isAlive(o) && areHostile(c, o) && chebyshev(c.pos, o.pos) <= 6 && TURNABLE.includes(MONSTERS.find((m) => m.id === o.defId)?.type ?? ''));
      log(`${c.name} holds up a holy symbol.`);
      for (const t of foes) {
        if (immuneTo(t, 'frightened') || rollSave(t, 'wis', dc, 'frightened', { magical: true })) continue;
        addCondition(t, { condition: 'frightened', rounds: 10 }, c);
        log(`${t.name} is turned.`);
        if (sear !== undefined) dealDamage(t, rollDice(rng, `${sear}d8`).total, 'radiant', c.id, false);
      }
      return;
    }
    const nim = fxVal(a, 'holyNimbus');
    if (nim !== undefined) {
      nimbus.set(c.id, parseInt(nim, 10));
      feature(c, 'holyNimbus', 'Holy Nimbus', { amount: parseInt(nim, 10) });
      log(`${c.name} is wreathed in holy light.`);
      return;
    }
    if (fx.includes('rage')) {
      const pool = c.resources['_rageDmg'];
      if (pool) pool.current = 1;
      feature(c, 'rage', 'Rage', {});
      log(`${c.name} flies into a rage.`);
      return;
    }
    const markFx = fx.find((e) => e.startsWith('monsterMark:'));
    if (markFx) {
      const t = byId.get(targetId as string);
      if (!t) return;
      const old = marks.get(c.id);
      markDice.set(c.id, markFx.slice('monsterMark:'.length));
      marks.set(c.id, { targetId: t.id, dead: false });
      emit({ type: 'mark', creatureId: c.id, targetId: t.id, state: old ? 'move' : 'set', ...(old ? { fromId: old.targetId } : {}) });
      log(`${c.name} marks ${t.name} as its quarry.`);
      return;
    }
    if (fx.includes('inspire')) {
      const t = byId.get(targetId as string);
      if (!t) return;
      inspired.set(t.id, '1d6');
      feature(c, 'bardicInspiration', 'Bardic Inspiration', { targetId: t.id });
      log(`${c.name} inspires ${t.name}.`);
      return;
    }
    if (fx.includes('reckless')) {
      recklessOn.add(c.id);
      feature(c, 'recklessAttack', 'Reckless Attack', {});
      log(`${c.name} attacks recklessly.`);
      return;
    }
    if (fx.includes('commandersStrike')) {
      const ally = byId.get(targetId as string);
      // The attack given up: one left of the open Attack action, or one of the next Attack action (see forgoOne).
      if (atk.open && atk.left > 0) atk.left -= 1;
      else forgoOne.add(c.id);
      if (ally) commandStrike(c, ally);
      return;
    }
    if (fx.includes('disengage')) addSelfCondition(c, 'disengaged');
    if (fx.includes('dodge')) addSelfCondition(c, 'dodging');
    if (fx.includes('toppleFocus')) return toppleFocus(c);
    if (fx.includes('ringGong')) return ringGong(c);
    if (fx.includes('escapeFight')) return escapeFight(c, 'door');
    if (fx.includes('breakFree')) {
      const d20 = rng.die(20);
      const bonus = abilityMod(c.abilities.str);
      // A Falling Net sets its own DC (the SRD's Athletics check).
      const dc = c.conditions.find((x) => x.condition === 'restrained' && x.rounds === null && x.escapeDc !== undefined)?.escapeDc ?? BREAK_FREE_DC;
      const success = d20 + bonus >= dc;
      emit({ type: 'saveRoll', creatureId: c.id, ability: 'str', d20, bonus, total: d20 + bonus, dc, success });
      if (success) {
        for (const cond of c.conditions.filter((x) => x.condition === 'restrained' && x.rounds === null)) removeCondition(c, cond);
        // Out of the freezing water: onto the nearest solid cell.
        if (icy.has(c.id)) climbIce(c);
      }
    }
    const t = a.multiattack ? ({ kind: 'creature', melee: true, range: 1 } as const) : a.targeting;
    if (t.kind === 'self') {
      const timedUse = a.effects?.find((e) => e.startsWith('timedUse:'));
      if (timedUse) return applyTimedUse(c, timedUse.slice('timedUse:'.length));
      if (applyBuffSpell(c, a, c)) return;
      if (a.heal) heal(c, a.heal);
      if (a.applies) applyConditions(c, a, c);
      return;
    }
    if (t.kind === 'point' && fx.includes('volley')) {
      // Volley: one ranged weapon attack against every hostile creature in the area.
      const shot = findAction(c, 'longbow');
      const cells = computeAreaCells(nav, c.pos, point ?? c.pos, t.range, t.area);
      log(`${c.name} looses a volley.`);
      for (const o of all.filter((x) => isAlive(x) && areHostile(c, x) && cells.some((q) => sameCell(q, x.pos)) && nav.hasLineOfSight(c.pos, x.pos))) {
        if (shot && isAlive(c) && isAlive(o)) resolveOn(c, shot, o);
      }
      return;
    }
    if (t.kind === 'point') {
      const origin = t.range === 0 && t.area.shape === 'sphere' ? c.pos : (point ?? c.pos);
      resolveArea(c, a, computeAreaCells(nav, c.pos, origin, t.range, t.area), t.range === 0 ? c.pos : origin);
      return;
    }
    const primary = byId.get(targetId as string) as Creature;
    const runSub = (ids: string[]): void => {
      for (const [i, sid] of ids.entries()) {
        const sub = findAction(c, sid);
        if (!sub || !isAlive(c)) continue;
        let tgt: Creature | undefined = primary;
        // Twinned Spell: the last attack goes to a second target when there is one in reach.
        if (a.effects?.includes('spreadLast') && i === ids.length - 1) {
          const other = targetsFor(c, sub).map((id) => byId.get(id) as Creature).filter((o) => o !== primary && isAlive(o)).sort((x, y) => x.hp - y.hp)[0];
          if (other) tgt = other;
        } else if (!isAlive(primary) || !inReach(c, sub, primary)) {
          tgt = targetsFor(c, sub)
            .map((id) => byId.get(id) as Creature)
            .sort((x, y) => chebyshev(c.pos, x.pos) - chebyshev(c.pos, y.pos))[0];
        }
        if (tgt) resolveOn(c, sub, tgt);
      }
    };
    if (a.multiattack) {
      // Slowed: only the first attack of the Multiattack (the first listed action the creature has).
      const seq = hasCondition(c, 'slowed') ? a.multiattack.filter((id) => findAction(c, id)).slice(0, 1) : a.multiattack;
      // Commander's Strike: the attack given up is the last of the sequence.
      runSub(forgoOne.delete(c.id) && seq.length > 1 ? seq.slice(0, -1) : seq);
      return;
    }
    // HOUSE RULE: the SRD lets a shove replace one attack of the Attack action; for a monster with Multiattack it replaces
    // the FIRST attack of the sequence, and the rest of the sequence follows (so a brute can shove and still strike).
    if (isShove(a) && c.resources['_attacks'] === undefined) {
      resolveOn(c, a, primary);
      const seq = c.actions.find((x) => x.multiattack !== undefined && x.multiattack.length > 1);
      if (seq && seq.multiattack) runSub(seq.multiattack.slice(1));
      return;
    }
    resolveOn(c, a, primary);
  }

  /**
   * HOUSE RULE (runed armor, src/data/runedArmor.ts): the armor's stored spell switches on by itself as the fight starts, for this fight only,
   * with no action and no concentration. It spends one charge; with none left, nothing happens.
   */
  function runArmorRune(hero: Creature): void {
    const marker = hero.resources['_armorRune'];
    if (!marker) return;
    const [buffId, poolKey] = marker.name.split(':');
    const pool = poolKey ? hero.resources[poolKey] : undefined;
    const def = buffId ? getBuff(buffId) : undefined;
    if (!pool || pool.current <= 0 || !def) return;
    pool.current -= 1;
    const passives = buffId === 'protection_from_energy' ? [{ type: 'resistance' as const, damageType: pickEnergyType(hero) }] : def.passives;
    applyLive(hero, passives);
    const detail = buffId === 'protection_from_energy' ? (passives[0] as { damageType?: string } | undefined)?.damageType : undefined;
    feature(hero, `buff:${def.id}`, def.name, { targetId: hero.id, ...(detail ? { detail } : {}) });
    log(`Runed armor: ${def.name}`);
  }

  /** HOUSE RULE (Prepared Hunter): cast the prepared spells for free, one step at a time (see CombatBeginOptions.precast). */
  function runPrecast(hero: Creature, plan: NonNullable<CombatBeginOptions['precast']>): void {
    const saved = { ...turn };
    const names: string[] = [];
    precasting = true;
    try {
      for (let i = 0; i < 8; i++) {
        turn.creatureId = hero.id;
        turn.actionUsed = false;
        turn.bonusUsed = false;
        atk.open = false;
        atk.left = 0;
        const step = plan(api, nav);
        if (!step) break;
        const a = findAction(hero, step.actionId);
        if (!a || !useCheck(hero, a.id).ok) continue;
        const t = a.targeting;
        if (t.kind === 'creature' && (step.targetId === undefined || !targetsFor(hero, a).includes(step.targetId))) continue;
        if (t.kind === 'point' && (!pointLegal(hero, a, step.point) || ((a.effects?.includes('conjureAnimals') || a.effects?.includes('conjureElemental')) && step.point && (!nav.isWalkable(step.point) || occupiedBy(step.point, hero.id))))) continue;
        prepaidLevel = step.slotLevel ?? null;
        doAction(hero, a, step.targetId, step.point);
        names.push(a.name);
      }
      if (names.length > 0) log(`Prepared: ${names.join(', ')}.`);
    } finally {
      precasting = false;
      prepaidLevel = null;
      Object.assign(turn, saved);
      atk.open = false;
      atk.left = 0;
    }
  }

  /** Hit probability (attacks) or failed-save probability (saves) of an action; null if neither. */
  function chanceOf(a: ActionDef, c: Creature, tgt: Creature): number | null {
    if (a.multiattack) {
      const first = a.multiattack.map((id) => findAction(c, id)).find((x) => x !== undefined);
      return first ? chanceOf(first, c, tgt) : null;
    }
    if (isShove(a)) return shoveSave(c, tgt).failChance;
    if (a.effects?.includes('commandersStrike')) return commandPick(c, tgt)?.chance ?? null;
    if (a.attack) {
      const s = attackSetup(c, tgt, a);
      const outs = modOutcomes(c);
      const p = outs.reduce((t, k) => t + d20Probability(s.mode, singleHitProbability(s.bonus + k, tgt.ac + s.cover, s.critMin)), 0) / outs.length;
      return canInspire(c) ? p + (1 - p) * p : p;
    }
    if (a.save) {
      if (autoFailsSave(tgt, a.save.ability)) return 1;
      const mode = saveMode(tgt, a.save.ability, a.applies?.condition);
      const outs = modOutcomes(tgt);
      const cover = a.save.ability === 'dex' ? coverBonusFor(nav, all, c.pos, tgt.pos) : 0;
      return 1 - outs.reduce((t, k) => t + d20Probability(mode, singleSaveProbability(saveBonus(tgt, a.save!.ability) + cover + k, a.save!.dc)), 0) / outs.length;
    }
    return null;
  }

  // -------------------------------------------------------------------- api

  const api: CombatApi = {
    get round() {
      return round;
    },
    get order() {
      return order;
    },
    get activeId() {
      return turn.creatureId;
    },
    get turn() {
      return turn;
    },
    get isOver() {
      return over;
    },
    get winner() {
      return winner;
    },

    get surprised() {
      return surprised;
    },

    get ambushTurn() {
      return ambushTurn;
    },

    begin(options: CombatBeginOptions = {}): GameEvent[] {
      if (began) throw new Error('Combat has already begun');
      began = true;
      events = [];
      // A Polymorph potion drunk before the fight: the hero enters it in the form (its hit points are already held as temporary hit points).
      for (const c of all) {
        const form = c.resources['_polymorph'];
        if (form && c.tempHp > 0) {
          const mind = c.resources['_formMind'] !== undefined;
          const back = takeForm(c, form.name, false, mind);
          // A Shapechange carried over from an earlier fight is held by concentration again (HOUSE RULE, like a summon spell).
          if (back && mind) beginConcentration(c, undefined, getBuff(formSpecOf(form.name)?.id ?? '')?.name ?? formDef(form.name)?.name ?? 'Shapechange', back, 600);
        }
      }
      // Stealth and surprise, decided before the fight (src/rules/stealth.ts): a Surprised creature has Disadvantage on Initiative.
      setupObjects();
      for (const text of options.notes ?? []) log(text);
      const shocked = new Set(options.surprised ?? []);
      for (const c of all) if (shocked.has(c.id) && isAlive(c)) surprised.push(c.id);
      const ambusher = options.ambushBy ? byId.get(options.ambushBy) : undefined;
      if (ambusher && isAlive(ambusher)) feature(ambusher, 'ambush', 'Ambush!', { targetId: 'player' });
      for (const id of surprised) feature(byId.get(id) as Creature, 'surprised', 'Surprised!', {});
      const hero = byId.get('player');
      // The hero's spirits from earlier fights (summon spells last up to an hour = 3 fights) stand beside it, held by its concentration again.
      if (options.carried && hero && isAlive(hero)) placeCarried(hero, options.carried);
      // HOUSE RULE (Prepared Hunter): spells cast before the fight take effect first, before Initiative (and before an Ambush turn).
      if (options.precast && hero && isAlive(hero)) runPrecast(hero, options.precast);
      if (hero && isAlive(hero)) runArmorRune(hero);
      // HOUSE RULE: the hero's protective potions that are still running also work on the companion.
      if (hero && isAlive(hero) && hero.sharedPassives) shareWithCompanion(hero, hero.sharedPassives);
      if (options.heroUnseen && hero && isAlive(hero)) {
        opener.add(hero.id);
        if (SURPRISE.loseFirstTurn) for (const id of surprised) if (byId.get(id)?.faction === 'enemy') lostTurn.add(id);
        // Already invisible (Greater Invisibility): no second veil.
        if (!hasFlag(hero, 'unseen')) feature(hero, 'unseen', 'Unseen', {});
      }
      // SRD: identical monsters may share one Initiative count. A crowd (GROUP_INITIATIVE_MIN or more of a kind) rolls once, so it acts together.
      const crowd = new Map<string, number>();
      for (const c of all) if (c.faction === 'enemy' && c.defId) crowd.set(c.defId, (crowd.get(c.defId) ?? 0) + 1);
      const shared = new Map<string, { d20: number; first: number }>();
      // Objects take no turns: they are not in the initiative.
      const rolled = all.filter((c) => c.faction !== 'object').map((c, i) => {
        const key = c.faction === 'enemy' && c.defId && (crowd.get(c.defId) ?? 0) >= GROUP_INITIATIVE_MIN ? c.defId : undefined;
        const prior = key ? shared.get(key) : undefined;
        let d20: number;
        if (prior) d20 = prior.d20;
        else {
          const adv = hasFlag(c, 'initAdv');
          const dis = surprised.includes(c.id);
          d20 = rollD20(adv === dis ? 'normal' : adv ? 'advantage' : 'disadvantage', c).d20;
          if (key) shared.set(key, { d20, first: i });
        }
        // Alert: add the proficiency bonus to initiative.
        return { c, i, g: key ? (shared.get(key) as { first: number }).first : i, total: d20 + abilityMod(c.abilities.dex) + (hasFlag(c, 'alert') ? c.proficiencyBonus : 0) };
      });
      rolled.sort(
        (a, b) =>
          b.total - a.total ||
          Number(b.c.id === 'player') - Number(a.c.id === 'player') ||
          b.c.abilities.dex - a.c.abilities.dex ||
          a.g - b.g ||
          a.i - b.i,
      );
      // HOUSE RULE (parley lost): the foes get a free surprise round: every enemy acts before the hero's side in the first round.
      if (options.foesFirst) rolled.sort((a, b) => Number(b.c.faction === 'enemy') - Number(a.c.faction === 'enemy'));
      for (const r of rolled) order.push(r.c.id);
      // The boss's lair acts on count 20, losing ties: after every creature that rolled 20 or more.
      // (A boss met away from its boss room, such as a vampire at its coffin, brings no lair with it.)
      if (objSpec !== undefined || all.some((c) => lairDefOf(c) !== undefined && (lairRoomKeys.size === 0 || inLairRoom(c.pos)))) lairSlot = rolled.filter((r) => r.total >= 20).length;
      emit({ type: 'combatStart', order: [...order] });
      log(`Initiative: ${rolled.map((r) => `${r.c.name} ${r.total}`).join(', ')}.`);
      // Boss kit: the boss's trick is named as the fight opens (the kit's own text: src/rules/bossKits.ts).
      for (const c of all) {
        const k = kitOf(c);
        if (k && isAlive(c)) feature(c, 'bossKit', k.name, {});
      }
      if (checkOver()) return events;
      objectiveOpen();
      // HOUSE RULE (Ambush): the hero alone takes a free turn first ("round 0"); the companion does not. The monsters are caught
      // flat-footed: their reactions are spent until their own first turn (startTurn refreshes them), so no opportunity attacks.
      if (options.ambush && hero && isAlive(hero)) {
        ambushTurn = true;
        log('You strike from hiding.');
        for (const c of all) if (isAlive(c) && c.faction === 'enemy') reactionUsed.add(c.id);
        idx = order.indexOf(hero.id);
        round = 0;
        hazardRound();
        if (startTurn(hero)) return events;
        // (the hero cannot act, e.g. stunned: the ambush turn passes and round 1 begins)
        advance();
        return events;
      }
      round = 1;
      emit({ type: 'roundStart', round });
      hazardRound();
      idx = -1;
      let skipped = 0;
      for (;;) {
        idx += 1;
        if (idx >= order.length) {
          lairTurnIfDue(order.length);
          if (over) break;
          idx = 0;
          round += 1;
          emit({ type: 'roundStart', round });
          hazardRound();
          if ((hz || lairSlot !== undefined) && checkOver()) break;
        }
        lairTurnIfDue(idx);
        if (over) break;
        const cand = byId.get(order[idx] as string) as Creature;
        if (!isAlive(cand)) continue;
        if (startTurn(cand) || skipped >= MAX_SKIPPED_TURNS) break;
        endOfTurn(cand);
        skipped += 1;
        if (checkOver()) break;
      }
      return events;
    },

    creature: (id) => byId.get(id),
    creatures: () => all,
    objects: () => all.filter((c) => c.faction === 'object'),
    hatchLeft: (id) => hatchLeft.get(id),
    anchorBoonOf: (id) => {
      const c = byId.get(id);
      if (!c) return { regen: 0, resistAll: false, standing: 0 };
      const b = anchorBoonOf(c);
      return { ...b, standing: b.regen > 0 || b.resistAll ? standingAnchors(c.defId) : 0 };
    },
    lostTrack: () => [...lost].filter(([id]) => isAlive(byId.get(id) as Creature)).map(([id, cell]) => ({ id, cell })),
    heroHidden: () => heroHiddenShown,
    get heroStealth() {
      return options.heroStealth;
    },

    opportunityThreats(path: GridPos[]): string[] {
      if (!began || over) return [];
      const c = active();
      if (hasCondition(c, 'disengaged')) return [];
      // The same checks as doMove, walked without moving anything.
      let free = shift.get(c.id) ?? 0;
      let at = c.pos;
      const out: string[] = [];
      for (const next of path) {
        const stepCost = stepFor(c, at, next);
        const noProvoke = free >= stepCost;
        if (noProvoke) free -= stepCost;
        else {
          for (const h of all) {
            if (out.includes(h.id) || !isAlive(h) || !areHostile(c, h) || noReaction(h) || isIncapacitated(h) || noOpportunity.has(h.id) || fleetAttacked.get(c.id)?.has(h.id)) continue;
            if (c.id === 'player' && lost.has(h.id)) continue;
            const oa = opportunityAction(h);
            if (!oa || oa.targeting.kind !== 'creature') continue;
            const reach = oa.targeting.range;
            if (chebyshev(at, h.pos) <= reach && chebyshev(next, h.pos) > reach) out.push(h.id);
          }
        }
        at = next;
      }
      return out;
    },
    get lairAt() {
      return lairBoss() ? lairSlot : undefined;
    },
    get lairNext() {
      return lairPending?.action.warn;
    },
    get objective() {
      return objectiveView();
    },
    safeReach: false,
    unsafeCell(p: GridPos): boolean {
      if ((!hz && lairSlot === undefined) || !began || over) return false;
      return unsafeToEnd(active(), p);
    },
    reachable(): ReachableCell[] {
      if (!began || over) return [];
      const c = active();
      if (isIncapacitated(c)) return [];
      const cells = nav
        .reachable(c.pos, turn.movementLeft, {
          blocked: (p) => (occupiedBy(p, c.id) !== undefined && !stepsThrough(c, occupiedBy(p, c.id))) || trapBlocks(c, p),
        })
        .filter((r) => !(r.pos.x === c.pos.x && r.pos.y === c.pos.y) && !occupiedBy(r.pos, c.id));
      return api.safeReach && (hz || lairSlot !== undefined) ? cells.filter((r) => !unsafeToEnd(c, r.pos)) : cells;
    },

    availableActions(): ActionDef[] {
      if (!began || over) return [];
      const c = active();
      const out = [...c.actions];
      if (canBreakFree(c) && !out.some((a) => a.id === BREAK_FREE_ID)) out.push(breakFreeAction());
      if (canTopple(c)) out.push(toppleAction());
      if (isAloft(c)) out.push(landAction());
      else if (canFly(c) && FLIGHT.enabled) out.push(takeOffAction());
      if (canRing(c)) out.push(ringAction());
      // A friend next to someone in the freezing water of broken ice can pull it out.
      if (icy.size > 0 && all.some((o) => o !== c && icy.has(o.id) && isAlive(o) && areAllies(o, c) && chebyshev(o.pos, c.pos) <= 1)) out.push(pullOutAction());
      // Shove (SRD Unarmed Strike): generated for everyone; each takes the place of one attack.
      for (const s of [shoveFor(c, shovePushAction()), shoveFor(c, shoveTripAction())]) if (!out.some((a) => a.id === s.id)) out.push(s);
      // A Push-mastery weapon (or Tactical Master) says so when its next blow would knock a creature into a hazard.
      return out.map((a) => {
        if (!a.attack || !a.effects?.some((e) => e === 'mastery:push' || e.startsWith('tmOwn:'))) return a;
        for (const id of targetsFor(c, a)) {
          const pv = pushPreview(api, a.id, id);
          if (pv && pv.hazard !== 'ice' && pv.hazard !== 'water') {
            const t = byId.get(id) as Creature;
            return { ...a, description: `${a.description} Push: the blow would knock ${t.name} into the ${pv.hazard === 'fall' ? 'pit' : pv.hazard}${pv.damage ? ` for ${pv.damage}` : ''}.` };
          }
        }
        return a;
      });
    },

    canUse(actionId) {
      if (!began && !precasting) return { ok: false, reason: 'Combat has not begun' };
      return useCheck(active(), actionId);
    },

    validTargets(actionId, withObjects = false) {
      if (!began && !precasting) return [];
      const c = active();
      const a = findAction(c, actionId);
      if (!a) return [];
      const ids = targetsFor(c, a);
      // The bot and the AIs never see objects here (they have their own policy: src/rules/objectPolicy.ts); the interface asks for them.
      return withObjects ? ids : ids.filter((id) => byId.get(id)?.faction !== 'object');
    },

    hitChance(actionId, targetId) {
      if (!began) return null;
      const c = active();
      const a = findAction(c, actionId);
      const t = byId.get(targetId);
      if (!a || !t) return null;
      return chanceOf(a, c, t);
    },

    runePreview(actionId, targetId) {
      if (!began) return null;
      const c = active();
      const a = findAction(c, actionId);
      const t = byId.get(targetId);
      const rune = a ? parseRuneFx(a.effects) : undefined;
      if (!a || !t || !rune || !isAlive(t)) return null;
      const spell = getSpell(rune.spellId);
      const cast = runeAction(rune, true);
      if (!spell || !cast) return null;
      const pool = rune.pool === '-' ? undefined : c.resources[rune.pool];
      if (runeUsed.has(`${c.id}|${rune.pool === '-' ? a.id : rune.pool}`)) return { text: `${spell.name} already fired this fight`, cells: [] };
      if (pool && pool.current <= 0) return { text: `${spell.name} held: no charges`, cells: [] };
      const area = cast.targeting.kind === 'point' ? cast.targeting : undefined;
      const cells = area ? computeAreaCells(nav, c.pos, t.pos, area.range || 1, area.area) : [];
      if (area && runeBlastCatchesAlly(c, cells, area.range === 0)) return { text: `${spell.name} held: ally in the blast`, cells };
      return { text: `${spell.name} will fire`, cells };
    },

    areaCells(actionId, point) {
      if (!began && !precasting) return [];
      const c = active();
      const a = findAction(c, actionId);
      if (!a || a.targeting.kind !== 'point') return [];
      return computeAreaCells(nav, c.pos, point, a.targeting.range, a.targeting.area);
    },

    execute(command: Command): GameEvent[] {
      if (!began) throw new Error('Combat has not begun');
      if (over) throw new Error('Combat is over');
      const c = active();
      // Validate completely before touching any state.
      if (command.type === 'move') {
        validateMove(c, command.path);
      } else if (command.type === 'action') {
        const a = findAction(c, command.actionId);
        const check = useCheck(c, command.actionId);
        if (!a || !check.ok) throw new Error(`Cannot use ${command.actionId}: ${check.reason ?? 'unknown'}`);
        const t = a.multiattack ? ({ kind: 'creature' } as const) : a.targeting;
        if (t.kind === 'creature') {
          if (command.targetId === undefined || !targetsFor(c, a).includes(command.targetId)) {
            throw new Error(`Invalid target for ${a.name}`);
          }
        } else if (t.kind === 'point') {
          if (!pointLegal(c, a, command.point)) throw new Error(`Invalid target point for ${a.name}`);
          const dest = command.point as GridPos;
          if ((a.effects?.includes('conjureAnimals') || a.effects?.includes('conjureElemental')) && (!nav.isWalkable(dest) || occupiedBy(dest, c.id))) throw new Error(`Invalid target point for ${a.name}`);
          if ((a.effects?.includes('blink') || a.effects?.includes('surgeStep') || a.effects?.includes('teleport')) && (!nav.isWalkable(dest) || occupiedBy(dest, c.id))) throw new Error(`Invalid target point for ${a.name}`);
        }
      } else if (command.type !== 'endTurn') {
        throw new Error('Unknown command');
      }
      events = [];
      if (command.type === 'endTurn') {
        advance();
        return events;
      }
      if (command.type === 'move') {
        doMove(c, command.path);
      } else doAction(c, findAction(c, command.actionId) as ActionDef, command.targetId, command.point);
      settleAloft();
      if (!checkOver() && (!isAlive(c) || (c.downed && c.id === turn.creatureId))) advance();
      return events;
    },
  };
  depthReaders.set(api, depth);
  navReaders.set(api, nav);
  attackReaders.set(api, () => {
    if (!began || over) return 0;
    const c = active();
    const pool = c.resources['_attacks'];
    const haste = hasFlag(c, 'hasteAttack') ? 1 : 0;
    if (!pool && !haste) return turn.actionUsed ? 0 : 1;
    if (atk.open && atk.left > 0) return atk.left;
    return turn.actionUsed ? 0 : attackBudget(c);
  });
  return api;
}
